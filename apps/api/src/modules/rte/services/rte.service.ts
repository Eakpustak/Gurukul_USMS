import {
  RTE_PERMISSIONS as P,
  todayIst,
  type RteApplySchema,
  type RteCreateSchema,
  type RteEndSchema,
  type RteList,
  type RteListQuerySchema,
  type RteSkipReason,
  type RteStudent,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import {
  getAcademicYear,
  listAcademicYears,
  resolveAcademicYear,
} from '../../core-settings/index.js';
import { feeHeadNames, requestRteConcession, rteConcessions } from '../../fees/index.js';
import { studentsInYear } from '../../students/index.js';
import { rteRepo } from '../repo/rte.repo.js';

type Row = NonNullable<Awaited<ReturnType<typeof rteRepo.find>>>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

/** The RTE register (rte.md): RTE students and their RTE concession per year. */
export function rteService(ctx: PlatformContext) {
  const db = ctx.db;
  const feesOn = () => ctx.registry.isEnabled('fees');
  const changed = () => ctx.sse.broadcast('rte.changed', {});

  async function yearOf(id?: string) {
    if (id) {
      const y = await getAcademicYear(db, id);
      if (!y) throw errors.notFound('Academic year');
      return y;
    }
    const y = await resolveAcademicYear(db);
    if (!y) throw errors.conflict('Set up the current academic year first.');
    return y;
  }

  async function headIds() {
    return (await rteRepo.settings(db))?.headIds ?? [];
  }

  async function shape(rows: Row[], yearId: string | null): Promise<RteStudent[]> {
    const ids = rows.map((r) => r.studentId);
    const students = yearId ? await studentsInYear(db, ids, yearId) : new Map();
    const conc = feesOn() && yearId ? await rteConcessions(ctx, yearId, ids) : null;
    const names = await rteRepo.names(
      db,
      rows.map((r) => r.createdBy),
    );
    // Students with no enrolment that year still show (name from their record elsewhere).
    const missing = ids.filter((id) => !students.has(id));
    const anyYear = new Map<string, { name: string; admissionNo: string }>();
    if (missing.length)
      for (const y of await listAcademicYears(db))
        for (const [id, s] of await studentsInYear(db, missing, y.id))
          if (!anyYear.has(id)) anyYear.set(id, s);
    return rows.map((r) => {
      const s = students.get(r.studentId) ?? anyYear.get(r.studentId);
      const placed = students.get(r.studentId)?.placement;
      return {
        id: r.id,
        studentId: r.studentId,
        name: s?.name ?? 'Student',
        admissionNo: s?.admissionNo ?? '—',
        classLabel: placed ? `${placed.classLabel} ${placed.sectionName}` : null,
        allottedOn: ymd(r.allottedOn),
        allotmentRef: r.allotmentRef,
        note: r.note,
        endedOn: r.endedOn ? ymd(r.endedOn) : null,
        endReason: r.endReason,
        concession: conc ? (conc.get(r.studentId)?.status ?? 'none') : feesOn() ? 'none' : 'off',
        createdBy: r.createdBy ? (names.get(r.createdBy) ?? null) : null,
      };
    });
  }

  async function concessionFor(studentId: string, yearId: string, meta: AuditRequestMeta) {
    if (!feesOn()) return { ok: false as const, reason: 'off' as const };
    const heads = await headIds();
    if (!heads.length) return { ok: false as const, reason: 'no_settings' as const };
    return requestRteConcession(ctx, { studentId, yearId, headIds: heads }, meta);
  }

  return {
    async list(principal: Principal, q: z.output<typeof RteListQuerySchema>): Promise<RteList> {
      // A school without an academic year still sees its register (no class or concession).
      const year = q.yearId ? await yearOf(q.yearId) : await resolveAcademicYear(db);
      const [current, ended] = await rteRepo.counts(db);
      const rows = await rteRepo.list(db, Boolean(q.ended));
      const data = (await shape(rows, year?.id ?? null)).sort(
        (a, b) =>
          (a.classLabel ?? '~').localeCompare(b.classLabel ?? '~', 'en', { numeric: true }) ||
          a.name.localeCompare(b.name),
      );
      return {
        year: year ? { id: year.id, label: year.label } : null,
        years: await listAcademicYears(db),
        data,
        settings: { headIds: await headIds() },
        heads: feesOn() ? await feeHeadNames(ctx) : [],
        feesOn: feesOn(),
        counts: { current, ended },
        canManage: principal.permissions.has(P.manage),
        canSettings: principal.permissions.has(P.settings),
      };
    },

    /**
     * Mark a student as RTE and ask for the RTE concession (rte.md §13 (1)): this year's, or the
     * given year's (an admission into a later year, rte.md §13 (3)).
     */
    async create(body: z.output<typeof RteCreateSchema>, meta: AuditRequestMeta, yearId?: string) {
      if (body.allottedOn > todayIst()) throw invalid('allottedOn', 'Can’t be in the future');
      const year = await yearOf(yearId);
      const s = (await studentsInYear(db, [body.studentId], year.id)).get(body.studentId);
      if (!s) throw errors.notFound('Student');
      if (s.status !== 'active') throw errors.conflict(`${s.name} isn’t on the school’s roll.`);
      const row = await db.$transaction(async (tx) => {
        if (await rteRepo.openFor(tx, body.studentId))
          throw errors.conflict(`${s.name} is already on the RTE register.`);
        const created = await rteRepo
          .create(tx, {
            studentId: body.studentId,
            allottedOn: asDate(body.allottedOn),
            allotmentRef: body.allotmentRef ?? null,
            note: body.note ?? null,
            createdBy: meta.actorId,
          })
          .catch((e: { code?: string }) => {
            if (e.code === 'P2002')
              throw errors.conflict(`${s.name} is already on the RTE register.`);
            throw e;
          });
        await ctx.audit.record(tx, meta, {
          action: 'rte.student.create',
          entity: 'rte_student',
          entityId: created.id,
          after: {
            studentId: body.studentId,
            allottedOn: body.allottedOn,
            allotmentRef: body.allotmentRef ?? null,
          },
        });
        return created;
      });
      const concession = await concessionFor(body.studentId, year.id, meta);
      changed();
      return { student: (await shape([row], year.id))[0]!, concession };
    },

    /** End RTE (the record stays; a concession already given stays: rte.md §13 (6)). */
    async end(id: string, body: z.output<typeof RteEndSchema>, meta: AuditRequestMeta) {
      const before = await rteRepo.find(db, id);
      if (!before) throw errors.notFound('RTE record');
      if (before.endedOn) throw errors.conflict('This RTE record has already ended.');
      if (body.endedOn < ymd(before.allottedOn))
        throw invalid('endedOn', 'Can’t be before the seat was allotted');
      if (body.endedOn > todayIst()) throw invalid('endedOn', 'Can’t be in the future');
      await db.$transaction(async (tx) => {
        if (!(await rteRepo.end(tx, id, asDate(body.endedOn), body.reason, meta.actorId)))
          throw errors.conflict('This RTE record has already ended.');
        await ctx.audit.record(tx, meta, {
          action: 'rte.student.end',
          entity: 'rte_student',
          entityId: id,
          before: { endedOn: null },
          after: { endedOn: body.endedOn, reason: body.reason },
        });
      });
      changed();
      const year = await yearOf();
      return (await shape([(await rteRepo.find(db, id))!], year.id))[0]!;
    },

    /** Ask for the RTE concession for every current RTE student still without one that year. */
    async apply(body: z.output<typeof RteApplySchema>, meta: AuditRequestMeta) {
      if (!feesOn()) throw errors.conflict('Fees aren’t kept in the app.');
      const heads = await headIds();
      if (!heads.length) throw errors.conflict('Choose the fee heads RTE covers first.');
      const year = await yearOf(body.yearId);
      const open = (await rteRepo.open(db)).map((r) => r.studentId);
      const have = await rteConcessions(ctx, year.id, open);
      const names = await studentsInYear(db, open, year.id);
      let requested = 0;
      const skipped: Array<{ studentId: string; name: string; reason: RteSkipReason }> = [];
      for (const studentId of open) {
        const name = names.get(studentId)?.name ?? 'Student';
        if (have.has(studentId)) continue;
        const r = await requestRteConcession(
          ctx,
          { studentId, yearId: year.id, headIds: heads },
          meta,
        );
        if (r.ok) requested++;
        else skipped.push({ studentId, name, reason: r.reason });
      }
      changed();
      return { requested, skipped };
    },

    async putSettings(ids: string[], meta: AuditRequestMeta) {
      const known = new Set((await feeHeadNames(ctx)).map((h) => h.id));
      ids.forEach((id, n) => {
        if (!known.has(id)) throw invalid(`headIds.${n}`, 'Not one of the school’s fee heads');
      });
      const unique = [...new Set(ids)];
      await db.$transaction(async (tx) => {
        const before = await rteRepo.settings(tx);
        await rteRepo.putSettings(tx, unique, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'rte.settings.update',
          entity: 'rte_settings',
          entityId: null,
          before: { headIds: before?.headIds ?? [] },
          after: { headIds: unique },
        });
      });
      changed();
      return { headIds: unique };
    },
  };
}
