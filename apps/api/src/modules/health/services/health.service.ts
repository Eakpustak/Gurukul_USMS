import {
  HEALTH_PERMISSIONS as P,
  HEALTH_PROFILE_FIELDS,
  todayIst,
  type HealthAlerts,
  type HealthProfile,
  type HealthProfileInputSchema,
  type HealthStudent,
  type Scope,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { listYearClasses } from '../../academics/index.js';
import { academicYearOn } from '../../core-settings/index.js';
import { placements, sectionRoster, type StudentPlacement } from '../../students/index.js';
import { healthRepo } from '../repo/health.repo.js';

const EMPTY: HealthProfile = {
  alert: null,
  emergency: null,
  allergies: null,
  conditions: null,
  medicines: null,
  diet: null,
  doctorName: null,
  doctorPhone: null,
  notes: null,
};

/**
 * Children's health profiles (health.md slice 1, §13 (1), (4)). The profile is sealed with
 * ctx.secrets; the nurse and principal see it whole (every view audited), the office and
 * teachers only the alert line and the emergency steps.
 */
export function healthService(ctx: PlatformContext) {
  const seal = (p: HealthProfile) => ctx.secrets.seal(JSON.stringify(p), tenant.requireSchoolId());
  const open = (sealed: string | null): HealthProfile => {
    if (!sealed) return { ...EMPTY };
    const raw = JSON.parse(ctx.secrets.open(sealed, tenant.requireSchoolId())) as Partial<
      Record<keyof HealthProfile, unknown>
    >;
    const out = { ...EMPTY };
    for (const k of HEALTH_PROFILE_FIELDS) out[k] = typeof raw[k] === 'string' ? raw[k] : null;
    return out;
  };

  /** Does a scope reach this child (their class now)? */
  const reaches = async (who: Principal, scope: Scope | null, place: StudentPlacement) => {
    if (scope === 'all') return true;
    if (scope !== 'own-class' || !place.sectionId || !place.yearId) return false;
    return (await ctx.scopes.ownSections(who.userId, place.yearId)).includes(place.sectionId);
  };

  const label = (p: StudentPlacement) =>
    p.classLabel ? `${p.classLabel} ${p.sectionName ?? ''}`.trim() : null;

  async function view(who: Principal, studentId: string, level: 'full' | 'alert') {
    const place = (await placements(ctx.db, [studentId])).get(studentId)!;
    const row = await healthRepo.find(ctx.db, studentId);
    const p = open(row?.sealed ?? null);
    const full = level === 'full';
    return {
      student: { id: place.studentId, name: place.name, classLabel: label(place) },
      level,
      alert: p.alert,
      emergency: p.emergency,
      profile: full && row?.sealed ? p : null,
      updatedAt: full && row ? row.updatedAt.toISOString() : null,
      updatedBy: full && row ? await healthRepo.userName(ctx.db, row.updatedBy) : null,
      canEdit: full && scopeFor(who, P.profileManage) !== null,
    } satisfies HealthStudent;
  }

  return {
    /** One child's profile: whole (audited) or alerts only. 404 when out of reach. */
    async get(who: Principal, studentId: string, meta: AuditRequestMeta): Promise<HealthStudent> {
      const place = (await placements(ctx.db, [studentId])).get(studentId);
      if (!place) throw errors.notFound('Student');
      if (await reaches(who, scopeFor(who, P.profileRead), place)) {
        const out = await view(who, studentId, 'full');
        // Sensitive access (SECURITY.md §90): who opened which child's whole record.
        await ctx.db.$transaction((tx) =>
          ctx.audit.record(tx, meta, {
            action: 'health.profile.view',
            entity: 'health_profile',
            entityId: studentId,
            after: { studentId, hasProfile: out.profile !== null },
          }),
        );
        return out;
      }
      if (await reaches(who, scopeFor(who, P.alertRead), place)) {
        return view(who, studentId, 'alert');
      }
      throw errors.notFound('Student');
    },

    /** Save the whole profile; blank fields are cleared. Audited with field names only. */
    async put(
      who: Principal,
      studentId: string,
      body: z.output<typeof HealthProfileInputSchema>,
      meta: AuditRequestMeta,
    ): Promise<HealthStudent> {
      const place = (await placements(ctx.db, [studentId])).get(studentId);
      if (!place || !(await reaches(who, scopeFor(who, P.profileManage), place)))
        throw errors.notFound('Student');
      if (!ctx.secrets.available)
        throw new AppError(
          'SERVICE_UNAVAILABLE',
          503,
          "Health records can't be saved yet: the server has no secrets key (SECRETS_KEY). Ask your administrator.",
        );
      const next: HealthProfile = { ...EMPTY };
      for (const k of HEALTH_PROFILE_FIELDS) next[k] = body[k] ?? null;
      const empty = HEALTH_PROFILE_FIELDS.every((k) => next[k] === null);
      await ctx.db.$transaction(async (tx) => {
        const before = await healthRepo.find(tx, studentId);
        const old = open(before?.sealed ?? null);
        const changed = HEALTH_PROFILE_FIELDS.filter((k) => old[k] !== next[k]);
        if (before && !changed.length) return;
        await healthRepo.upsert(
          tx,
          studentId,
          empty ? null : seal(next),
          Boolean(next.alert || next.emergency),
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'health.profile.save',
          entity: 'health_profile',
          entityId: studentId,
          // Never the content: only which fields changed (CLAUDE.md rule 6).
          after: { studentId, changed },
        });
      });
      return view(who, studentId, 'full');
    },

    /** A section's children with their alerts (current year), sections the viewer may pick. */
    async alerts(who: Principal, sectionId?: string): Promise<HealthAlerts> {
      const year = await academicYearOn(ctx.db, todayIst());
      const none: HealthAlerts = { sections: [], sectionId: null, students: [] };
      if (!year) {
        if (sectionId) throw errors.notFound('Section');
        return none;
      }
      const scope = scopeFor(who, P.alertRead);
      const own =
        scope === 'all' ? null : new Set(await ctx.scopes.ownSections(who.userId, year.id));
      const sections = (await listYearClasses(ctx.db, year.id)).flatMap((c) =>
        c.sections
          .filter((s) => !own || own.has(s.id))
          .map((s) => ({ id: s.id, label: `${c.label} ${s.name}` })),
      );
      const picked = sectionId ?? sections[0]?.id;
      if (sectionId && !sections.some((s) => s.id === sectionId)) throw errors.notFound('Section');
      if (!picked) return { ...none, sections };

      const roster = await sectionRoster(ctx.db, picked);
      const rows = await healthRepo.ofStudents(
        ctx.db,
        roster.map((r) => r.studentId),
      );
      const alerts = new Map(rows.map((r) => [r.studentId, open(r.sealed)]));
      const students = roster
        .map((r) => {
          const p = alerts.get(r.studentId);
          return {
            id: r.studentId,
            name: r.name,
            rollNo: r.rollNo,
            alert: p?.alert ?? null,
            emergency: p?.emergency ?? null,
          };
        })
        .sort(
          (a, b) =>
            Number(Boolean(b.alert || b.emergency)) - Number(Boolean(a.alert || a.emergency)) ||
            (a.rollNo ?? Infinity) - (b.rollNo ?? Infinity) ||
            a.name.localeCompare(b.name),
        );
      return { sections, sectionId: picked, students };
    },
  };
}
