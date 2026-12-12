import {
  RTE_PERMISSIONS as P,
  SCHOLARSHIP_MOVES,
  SCHOLARSHIP_STATUSES,
  SCHOLARSHIP_STATUS_LABEL,
  todayIst,
  type RteScheme,
  type RteSchemeCreateSchema,
  type RteSchemePatchSchema,
  type RteScholarship,
  type RteScholarshipCreateSchema,
  type RteScholarshipMoveSchema,
  type RteScholarshipPatchSchema,
  type RteScholarshipReceiveSchema,
  type RteScholarships,
  type RteScholarshipsQuerySchema,
  type ScholarshipGiver,
  type ScholarshipPaysTo,
  type ScholarshipStatus,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import {
  getAcademicYear,
  listAcademicYears,
  resolveAcademicYear,
} from '../../core-settings/index.js';
import { studentsInYear } from '../../students/index.js';
import { scholarshipsRepo } from '../repo/scholarships.repo.js';

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

type SchemeRow = NonNullable<Awaited<ReturnType<typeof scholarshipsRepo.scheme>>>;
type Row = NonNullable<Awaited<ReturnType<typeof scholarshipsRepo.find>>>;

const schemeView = (r: SchemeRow): RteScheme => ({
  id: r.id,
  name: r.name,
  giver: r.giver as ScholarshipGiver,
  amountPaise: r.amountPaise,
  applyBy: r.applyBy ? ymd(r.applyBy) : null,
  paysTo: r.paysTo as ScholarshipPaysTo,
  active: r.active,
});

/**
 * Scholarships the school follows up for its students (rte.md §13 (19)–(25)): schemes, and each
 * student's scholarship per year from Applied to Received. No effect on fees.
 */
export function scholarshipsService(ctx: PlatformContext) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('rte.changed', {});

  async function yearOf(id: string) {
    const y = await getAcademicYear(db, id);
    if (!y) throw errors.notFound('Academic year');
    return y;
  }

  async function shape(rows: Row[]): Promise<RteScholarship[]> {
    if (!rows.length) return [];
    const ids = [...new Set(rows.map((r) => r.studentId))];
    const byYear = new Map<string, Awaited<ReturnType<typeof studentsInYear>>>();
    for (const y of new Set(rows.map((r) => r.yearId)))
      byYear.set(y, await studentsInYear(db, ids, y));
    const rte = new Set((await scholarshipsRepo.openRte(db, ids)).map((r) => r.studentId));
    return rows.map((r) => {
      const s = byYear.get(r.yearId)?.get(r.studentId);
      return {
        id: r.id,
        schemeId: r.schemeId,
        schemeName: r.scheme.name,
        studentId: r.studentId,
        name: s?.name ?? 'Student',
        admissionNo: s?.admissionNo ?? '—',
        classLabel: s?.placement ? `${s.placement.classLabel} ${s.placement.sectionName}` : null,
        rte: rte.has(r.studentId),
        yearId: r.yearId,
        status: r.status as ScholarshipStatus,
        applicationNo: r.applicationNo,
        appliedOn: ymd(r.appliedOn),
        verifiedOn: r.verifiedOn ? ymd(r.verifiedOn) : null,
        sanctionedPaise: r.sanctionedPaise,
        sanctionedOn: r.sanctionedOn ? ymd(r.sanctionedOn) : null,
        receivedPaise: r.receivedPaise,
        receivedOn: r.receivedOn ? ymd(r.receivedOn) : null,
        receivedRef: r.receivedRef,
        paidTo: (r.paidTo as ScholarshipPaysTo | null) ?? null,
        reason: r.reason,
        note: r.note,
        updatedAt: r.updatedAt.toISOString(),
      };
    });
  }

  async function one(id: string) {
    const r = await scholarshipsRepo.find(db, id);
    if (!r) throw errors.notFound('Scholarship');
    return (await shape([r]))[0]!;
  }

  const duplicateName = (e: unknown) => {
    if ((e as { code?: string }).code === 'P2002')
      throw invalid('name', 'The school already has a scheme with this name');
    throw e;
  };

  return {
    async list(
      principal: Principal,
      q: z.output<typeof RteScholarshipsQuerySchema>,
    ): Promise<RteScholarships> {
      const year = q.yearId ? await yearOf(q.yearId) : await resolveAcademicYear(db);
      const schemes = (await scholarshipsRepo.schemes(db)).map(schemeView);
      const all = year
        ? await shape(
            await scholarshipsRepo.list(db, {
              yearId: year.id,
              ...(q.schemeId ? { schemeId: q.schemeId } : {}),
            }),
          )
        : [];
      const counts = Object.fromEntries(SCHOLARSHIP_STATUSES.map((s) => [s, 0])) as Record<
        ScholarshipStatus,
        number
      >;
      for (const r of all) counts[r.status]++;
      const needle = q.q?.toLowerCase();
      const data = all
        .filter((r) => !q.status || r.status === q.status)
        .filter(
          (r) =>
            !needle ||
            r.name.toLowerCase().includes(needle) ||
            r.admissionNo.toLowerCase().includes(needle) ||
            (r.applicationNo ?? '').toLowerCase().includes(needle),
        )
        .sort(
          (a, b) =>
            (a.classLabel ?? '~').localeCompare(b.classLabel ?? '~', 'en', { numeric: true }) ||
            a.name.localeCompare(b.name) ||
            a.schemeName.localeCompare(b.schemeName),
        );
      const live = all.filter((r) => r.status === 'sanctioned' || r.status === 'received');
      return {
        year: year ? { id: year.id, label: year.label } : null,
        years: await listAcademicYears(db),
        schemes,
        data,
        counts,
        totals: {
          sanctionedPaise: live.reduce((n, r) => n + (r.sanctionedPaise ?? 0), 0),
          receivedPaise: live.reduce((n, r) => n + (r.receivedPaise ?? 0), 0),
        },
        canManage: principal.permissions.has(P.scholarshipManage),
        canReceive: principal.permissions.has(P.scholarshipReceive),
      };
    },

    async createScheme(body: z.output<typeof RteSchemeCreateSchema>, meta: AuditRequestMeta) {
      const row = await db.$transaction(async (tx) => {
        const r = await scholarshipsRepo
          .createScheme(tx, {
            name: body.name,
            giver: body.giver,
            amountPaise: body.amountPaise ?? null,
            applyBy: body.applyBy ? asDate(body.applyBy) : null,
            paysTo: body.paysTo,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          })
          .catch(duplicateName);
        await ctx.audit.record(tx, meta, {
          action: 'rte.scheme.create',
          entity: 'rte_scheme',
          entityId: r.id,
          after: schemeView(r),
        });
        return r;
      });
      changed();
      return schemeView(row);
    },

    async updateScheme(
      id: string,
      body: z.output<typeof RteSchemePatchSchema>,
      meta: AuditRequestMeta,
    ) {
      const before = await scholarshipsRepo.scheme(db, id);
      if (!before) throw errors.notFound('Scheme');
      const row = await db.$transaction(async (tx) => {
        const r = await scholarshipsRepo
          .updateScheme(tx, id, {
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.giver !== undefined ? { giver: body.giver } : {}),
            ...(body.amountPaise !== undefined ? { amountPaise: body.amountPaise } : {}),
            ...(body.applyBy !== undefined
              ? { applyBy: body.applyBy ? asDate(body.applyBy) : null }
              : {}),
            ...(body.paysTo !== undefined ? { paysTo: body.paysTo } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
            updatedBy: meta.actorId,
          })
          .catch(duplicateName);
        await ctx.audit.record(tx, meta, {
          action: 'rte.scheme.update',
          entity: 'rte_scheme',
          entityId: id,
          before: schemeView(before),
          after: schemeView(r),
        });
        return r;
      });
      changed();
      return schemeView(row);
    },

    /** A student applied under a scheme for a year (20). One live record per scheme and year. */
    async create(body: z.output<typeof RteScholarshipCreateSchema>, meta: AuditRequestMeta) {
      if (body.appliedOn > todayIst()) throw invalid('appliedOn', 'Can’t be in the future');
      const year = await yearOf(body.yearId);
      const scheme = await scholarshipsRepo.scheme(db, body.schemeId);
      if (!scheme) throw invalid('schemeId', 'Not one of the school’s schemes');
      if (!scheme.active) throw invalid('schemeId', 'This scheme is switched off');
      const s = (await studentsInYear(db, [body.studentId], year.id)).get(body.studentId);
      if (!s?.placement) throw invalid('studentId', `Not in a class in ${year.label}`);
      const row = await db.$transaction(async (tx) => {
        const r = await scholarshipsRepo
          .create(tx, {
            schemeId: scheme.id,
            studentId: body.studentId,
            yearId: year.id,
            appliedOn: asDate(body.appliedOn),
            applicationNo: body.applicationNo ?? null,
            note: body.note ?? null,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          })
          .catch((e: { code?: string }) => {
            if (e.code === 'P2002')
              throw errors.conflict(`${s.name} already has ${scheme.name} for ${year.label}.`);
            throw e;
          });
        await ctx.audit.record(tx, meta, {
          action: 'rte.scholarship.create',
          entity: 'rte_scholarship',
          entityId: r.id,
          after: {
            schemeId: scheme.id,
            studentId: body.studentId,
            yearId: year.id,
            appliedOn: body.appliedOn,
            applicationNo: body.applicationNo ?? null,
          },
        });
        return r;
      });
      changed();
      return one(row.id);
    },

    async update(
      id: string,
      body: z.output<typeof RteScholarshipPatchSchema>,
      meta: AuditRequestMeta,
    ) {
      await db.$transaction(async (tx) => {
        const r = await scholarshipsRepo.lock(tx, id);
        if (!r) throw errors.notFound('Scholarship');
        await scholarshipsRepo.update(tx, id, {
          ...(body.applicationNo !== undefined ? { applicationNo: body.applicationNo } : {}),
          ...(body.note !== undefined ? { note: body.note } : {}),
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'rte.scholarship.update',
          entity: 'rte_scholarship',
          entityId: id,
          before: { applicationNo: r.applicationNo },
          after: { applicationNo: body.applicationNo ?? r.applicationNo },
        });
      });
      changed();
      return one(id);
    },

    /** Verified, Sanctioned (amount), Rejected or Withdrawn (reason) (21)–(23). */
    async move(
      id: string,
      body: z.output<typeof RteScholarshipMoveSchema>,
      meta: AuditRequestMeta,
    ) {
      const on = body.on ?? todayIst();
      if (on > todayIst()) throw invalid('on', 'Can’t be in the future');
      await db.$transaction(async (tx) => {
        const r = await scholarshipsRepo.lock(tx, id);
        if (!r) throw errors.notFound('Scholarship');
        const from = r.status as ScholarshipStatus;
        if (!SCHOLARSHIP_MOVES[from].includes(body.to))
          throw errors.conflict(
            `A scholarship that is ${SCHOLARSHIP_STATUS_LABEL[from]} can’t become ${SCHOLARSHIP_STATUS_LABEL[body.to]}.`,
          );
        if (on < ymd(r.appliedOn)) throw invalid('on', 'Can’t be before it was applied for');
        const data: Record<string, unknown> = { status: body.to, updatedBy: meta.actorId };
        if (body.to === 'verified') data.verifiedOn = asDate(on);
        if (body.to === 'sanctioned') {
          if (!body.amountPaise) throw invalid('amountPaise', 'Enter the amount sanctioned');
          data.sanctionedPaise = body.amountPaise;
          data.sanctionedOn = asDate(on);
        }
        if (body.to === 'rejected' || body.to === 'withdrawn') {
          if (!body.reason) throw invalid('reason', 'Say why');
          data.reason = body.reason;
        }
        await scholarshipsRepo.update(tx, id, data);
        await ctx.audit.record(tx, meta, {
          action: 'rte.scholarship.move',
          entity: 'rte_scholarship',
          entityId: id,
          before: { status: from },
          after: {
            status: body.to,
            on,
            ...(body.amountPaise && body.to === 'sanctioned'
              ? { amountPaise: body.amountPaise }
              : {}),
            ...(body.reason ? { reason: body.reason } : {}),
          },
        });
      });
      changed();
      return one(id);
    },

    /** The money came, to the parent or the school (24). Never a fee receipt (25). */
    async receive(
      id: string,
      body: z.output<typeof RteScholarshipReceiveSchema>,
      meta: AuditRequestMeta,
    ) {
      if (body.receivedOn > todayIst()) throw invalid('receivedOn', 'Can’t be in the future');
      await db.$transaction(async (tx) => {
        const r = await scholarshipsRepo.lock(tx, id);
        if (!r) throw errors.notFound('Scholarship');
        if (r.status !== 'sanctioned')
          throw errors.conflict('Only a sanctioned scholarship can be marked received.');
        if (body.receivedOn < ymd(r.sanctionedOn!))
          throw invalid('receivedOn', 'Can’t be before it was sanctioned');
        await scholarshipsRepo.update(tx, id, {
          status: 'received',
          receivedOn: asDate(body.receivedOn),
          receivedPaise: body.amountPaise,
          receivedRef: body.reference ?? null,
          paidTo: body.paidTo,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'rte.scholarship.receive',
          entity: 'rte_scholarship',
          entityId: id,
          before: { status: 'sanctioned', sanctionedPaise: r.sanctionedPaise },
          after: {
            status: 'received',
            receivedOn: body.receivedOn,
            amountPaise: body.amountPaise,
            paidTo: body.paidTo,
            reference: body.reference ?? null,
          },
        });
      });
      changed();
      return one(id);
    },
  };
}
