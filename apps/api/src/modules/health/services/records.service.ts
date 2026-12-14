import {
  HEALTH_PERMISSIONS as P,
  type HealthCheckup,
  type HealthCheckupCreateSchema,
  type HealthDose,
  type HealthRemoveSchema,
  type HealthVaccination,
  type HealthVaccinationCreateSchema,
  type HealthVaccine,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { placements } from '../../students/index.js';
import { healthRepo } from '../repo/health.repo.js';
import { sealer } from './sealed.js';

type Row = Awaited<ReturnType<typeof healthRepo.recordsOf>>[number];
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Body mass index from cm and kg, 1 decimal. */
export const bmiOf = (cm: number | null, kg: number | null) =>
  cm && kg ? Math.round((kg / (cm / 100) ** 2) * 10) / 10 : null;

/** Vaccinations and yearly check-ups (health.md slice 5, §13 (9)–(13)). Sealed like the profile. */
export function recordsService(ctx: PlatformContext) {
  const sealed = sealer(ctx);

  const views = async (rows: Row[]) => {
    const names = await healthRepo.names(
      ctx.db,
      rows.map((r) => r.recordedBy),
    );
    const vaccinations: HealthVaccination[] = [];
    const checkups: HealthCheckup[] = [];
    for (const r of rows) {
      if (!r.sealed) continue;
      const x = sealed.raw(r.sealed);
      const recordedBy = r.recordedBy ? (names.get(r.recordedBy) ?? null) : null;
      if (r.kind === 'vaccination')
        vaccinations.push({
          id: r.id,
          givenOn: ymd(r.onDate),
          vaccine: (sealed.str(x.vaccine) ?? 'other') as HealthVaccine,
          otherName: sealed.str(x.otherName),
          dose: sealed.str(x.dose) as HealthDose | null,
          note: sealed.str(x.note),
          recordedBy,
        });
      else {
        const heightCm = num(x.heightCm);
        const weightKg = num(x.weightKg);
        checkups.push({
          id: r.id,
          checkedOn: ymd(r.onDate),
          heightCm,
          weightKg,
          bmi: bmiOf(heightCm, weightKg),
          visionLeft: sealed.str(x.visionLeft),
          visionRight: sealed.str(x.visionRight),
          teeth: sealed.str(x.teeth),
          hearing: sealed.str(x.hearing),
          note: sealed.str(x.note),
          recordedBy,
        });
      }
    }
    return { vaccinations, checkups };
  };

  /** Only for the nurse / principal on an active, known child with a live record. */
  async function writable(who: Principal, studentId: string) {
    if (scopeFor(who, P.profileManage) !== 'all') throw errors.forbidden(P.profileManage);
    const place = (await placements(ctx.db, [studentId])).get(studentId);
    if (!place) throw errors.notFound('Student');
    if ((await healthRepo.find(ctx.db, studentId))?.erasedAt)
      throw new AppError('CONFLICT', 409, 'This health record was erased.', { reason: 'erased' });
    sealed.needKey();
  }

  async function add(
    who: Principal,
    studentId: string,
    kind: 'vaccination' | 'checkup',
    onDate: string,
    content: Record<string, unknown>,
    meta: AuditRequestMeta,
  ) {
    await writable(who, studentId);
    await ctx.db.$transaction(async (tx) => {
      const r = await healthRepo.createRecord(tx, {
        studentId,
        kind,
        onDate: new Date(`${onDate}T00:00:00Z`),
        sealed: sealed.seal(content),
        recordedBy: meta.actorId,
      });
      await ctx.audit.record(tx, meta, {
        action: `health.${kind}.add`,
        entity: 'health_record',
        entityId: r.id,
        // Never the content (CLAUDE.md rule 6).
        after: { studentId, kind, onDate },
      });
    });
    return this_.of(studentId);
  }

  const this_ = {
    /** A child's live vaccinations and check-ups, newest first. */
    async of(studentId: string) {
      return views(await healthRepo.recordsOf(ctx.db, studentId));
    },

    addVaccination(
      who: Principal,
      studentId: string,
      body: z.output<typeof HealthVaccinationCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      return add(
        who,
        studentId,
        'vaccination',
        body.givenOn,
        {
          vaccine: body.vaccine,
          otherName: body.vaccine === 'other' ? (body.otherName ?? null) : null,
          dose: body.dose ?? null,
          note: body.note ?? null,
        },
        meta,
      );
    },

    addCheckup(
      who: Principal,
      studentId: string,
      body: z.output<typeof HealthCheckupCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      const { checkedOn, ...rest } = body;
      return add(
        who,
        studentId,
        'checkup',
        checkedOn,
        Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v ?? null])),
        meta,
      );
    },

    /** Removed entries are kept (with who and why) but no longer shown. */
    async remove(
      who: Principal,
      studentId: string,
      id: string,
      body: z.output<typeof HealthRemoveSchema>,
      meta: AuditRequestMeta,
    ) {
      await writable(who, studentId);
      const r = await healthRepo.record(ctx.db, id);
      if (!r || r.studentId !== studentId) throw errors.notFound('Entry');
      await ctx.db.$transaction(async (tx) => {
        if (!(await healthRepo.removeRecord(tx, id, meta.actorId, body.reason)))
          throw new AppError('CONFLICT', 409, 'This entry was already removed.', {
            reason: 'removed',
          });
        await ctx.audit.record(tx, meta, {
          action: `health.${r.kind}.remove`,
          entity: 'health_record',
          entityId: id,
          after: { studentId, kind: r.kind },
        });
      });
      return this_.of(studentId);
    },
  };
  return this_;
}
