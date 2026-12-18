import {
  CONCESSION_STATUSES,
  FEE_PERIODS_PER_YEAR,
  FEE_SETTINGS_DEFAULT,
  FEES_PERMISSIONS,
  concessionOffPaise,
  formatPaise,
  formatPercentBp,
  studentHeadsAfterConcessions,
  type ConcessionMode,
  type ConcessionStacking,
  type ConcessionStatus,
  type FeeConcession,
  type FeeConcessionCancelSchema,
  type FeeConcessionDecisionSchema,
  type FeeConcessionInputSchema,
  type FeeConcessionList,
  type FeeConcessionQuerySchema,
  type FeeFrequency,
  type FeeSettings,
  type FeeSettingsPutSchema,
  type FeeStudent,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import { markReadByKey, notify } from '../../core-notifications/index.js';
import { usersWithPermission } from '../../core-rbac/index.js';
import { studentsInYear, type StudentInYear } from '../../students/index.js';
import { hostelStayMonths } from '../../hostel/index.js';
import { transportRideMonths } from '../../transport/index.js';
import { concessionRepo, type ConcessionRow } from '../repo/concession.repo.js';
import { feesRepo } from '../repo/fees.repo.js';

type Input = z.output<typeof FeeConcessionInputSchema>;
type Decision = z.output<typeof FeeConcessionDecisionSchema>;
type Cancel = z.output<typeof FeeConcessionCancelSchema>;
type Query = z.output<typeof FeeConcessionQuerySchema>;
type FeeSettingsPut = z.output<typeof FeeSettingsPutSchema>;
type Db = PlatformContext['db'];
type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

const P = FEES_PERMISSIONS;
const LIST_LIMIT = 500;
const PAGE = '/fees/concessions';

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

/** Approvers' notification for a pending concession: cleared for everyone once it's settled. */
const reviewKey = (id: string) => `fees.concession:${id}`;

const valueText = (mode: string, value: number) =>
  mode === 'percent' ? formatPercentBp(value) : `${formatPaise(value)} a charge`;

const audit = (c: ConcessionRow) => ({
  studentId: c.studentId,
  yearId: c.academicYearId,
  kind: c.kind,
  mode: c.mode,
  value: c.value,
  headIds: c.heads.map((h) => h.headId).sort(),
  reason: c.reason,
  status: c.status,
});

/**
 * Concessions (fees slice 3). One student, one academic year, % or ₹ off each charge of the
 * heads chosen (fees.md §13). With the school's approval rule on, a concession waits for
 * someone else with `fees:concession:approve`; otherwise it applies at once. Audited either
 * way. Concessions are never edited or deleted: cancel and add a new one.
 */
export function concessionService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});

  async function settings(): Promise<FeeSettings> {
    const s = await concessionRepo.settings(ctx.db);
    return s
      ? {
          concessionApproval: s.concessionApproval,
          concessionStacking: s.concessionStacking as ConcessionStacking,
          lateFine: (s.lateFine as FeeSettings['lateFine'] | null) ?? null,
          reminders: (s.reminders as FeeSettings['reminders'] | null) ?? null,
        }
      : { ...FEE_SETTINGS_DEFAULT };
  }

  async function yearOrFail(id?: string) {
    if (id) {
      const y = await getAcademicYear(ctx.db, id);
      if (!y) throw errors.notFound('Academic year');
      return y;
    }
    const current = (await listAcademicYears(ctx.db)).find((y) => y.isCurrent);
    if (!current) throw errors.notFound('Academic year');
    return (await getAcademicYear(ctx.db, current.id))!;
  }

  /** Class items per class id, and each head's charges per year. */
  async function classFees(classIds: string[]) {
    const structures = await feesRepo.structuresOf(ctx.db, [...new Set(classIds)]);
    const heads = await feesRepo.listHeads(ctx.db);
    return {
      items: new Map(structures.map((s) => [s.classId, s.items])),
      periods: new Map(heads.map((h) => [h.id, FEE_PERIODS_PER_YEAR[h.frequency as FeeFrequency]])),
      heads,
    };
  }

  async function shape(rows: ConcessionRow[], yearId: string): Promise<FeeConcession[]> {
    if (!rows.length) return [];
    const students = await studentsInYear(
      ctx.db,
      rows.map((r) => r.studentId),
      yearId,
    );
    const placed = [...students.values()].flatMap((s) =>
      s.placement ? [s.placement.classId] : [],
    );
    const fees = await classFees(placed);
    const names = await concessionRepo.names(
      ctx.db,
      rows.flatMap((r) => [r.requestedBy, r.decidedBy, r.cancelledBy]),
    );
    return rows.map((r) => {
      const s = students.get(r.studentId);
      const items = s?.placement ? (fees.items.get(s.placement.classId) ?? []) : [];
      const named = new Set(r.heads.map((h) => h.headId));
      const yearlyOffPaise = items
        .filter((i) => named.has(i.headId))
        .reduce(
          (sum, i) =>
            sum +
            concessionOffPaise(
              i.amountPaise,
              [{ mode: r.mode as ConcessionMode, value: r.value }],
              'stack',
            ) *
              (fees.periods.get(i.headId) ?? 0),
          0,
        );
      return {
        id: r.id,
        student: {
          id: r.studentId,
          name: s?.name ?? 'Unknown student',
          admissionNo: s?.admissionNo ?? '',
          classLabel: s?.placement ? `${s.placement.classLabel} ${s.placement.sectionName}` : null,
        },
        yearId: r.academicYearId,
        kind: r.kind as FeeConcession['kind'],
        mode: r.mode as ConcessionMode,
        value: r.value,
        heads: r.heads
          .map((h) => ({ id: h.headId, name: h.head.name }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        reason: r.reason,
        status: r.status as ConcessionStatus,
        yearlyOffPaise,
        requestedBy: r.requestedBy ? (names.get(r.requestedBy) ?? null) : null,
        requestedById: r.requestedBy,
        requestedAt: r.createdAt.toISOString(),
        decidedBy: r.decidedBy ? (names.get(r.decidedBy) ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        cancelledBy: r.cancelledBy ? (names.get(r.cancelledBy) ?? null) : null,
        cancelledAt: r.cancelledAt?.toISOString() ?? null,
        cancelNote: r.cancelNote,
      };
    });
  }

  async function oneOrFail(id: string) {
    const r = await concessionRepo.find(ctx.db, id);
    if (!r) throw errors.notFound('Concession');
    return r;
  }

  async function shapeOne(id: string) {
    const r = await oneOrFail(id);
    return (await shape([r], r.academicYearId))[0]!;
  }

  const approvers = async (tx: Tx, except: string | null) =>
    (await usersWithPermission(tx, P.concessionApprove)).filter((u) => u !== except);

  async function clearReview(tx: Tx, id: string) {
    for (const u of await approvers(tx, null)) await markReadByKey(tx, u, reviewKey(id));
  }

  const studentLine = (s: StudentInYear) =>
    s.placement ? `${s.name} (${s.placement.classLabel} ${s.placement.sectionName})` : s.name;

  return {
    settings,

    /** The late fine rule is kept when the body leaves it out. */
    async putSettings(put: FeeSettingsPut, meta: AuditRequestMeta): Promise<FeeSettings> {
      const before = await settings();
      const body: FeeSettings = {
        concessionApproval: put.concessionApproval,
        concessionStacking: put.concessionStacking,
        lateFine: put.lateFine === undefined ? before.lateFine : put.lateFine,
        reminders: put.reminders === undefined ? before.reminders : put.reminders,
      };
      if (JSON.stringify(before) === JSON.stringify(body)) return before;
      await ctx.db.$transaction(async (tx) => {
        await concessionRepo.putSettings(tx, tenant.requireSchoolId(), {
          ...body,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'fees.settings.update',
          entity: 'fee_settings',
          entityId: tenant.requireSchoolId(),
          before,
          after: body,
        });
      });
      changed();
      return body;
    },

    async list(who: Principal, q: Query): Promise<FeeConcessionList> {
      const years = await listAcademicYears(ctx.db);
      const pick = q.yearId ? years.find((y) => y.id === q.yearId) : years.find((y) => y.isCurrent);
      if (q.yearId && !pick) throw errors.notFound('Academic year');
      const canWrite = scopeFor(who, P.concessionWrite) !== null;
      const canApprove = scopeFor(who, P.concessionApprove) !== null;
      const zero = Object.fromEntries(CONCESSION_STATUSES.map((s) => [s, 0])) as Record<
        ConcessionStatus,
        number
      >;
      if (!pick)
        return {
          year: null,
          years,
          settings: await settings(),
          data: [],
          counts: zero,
          canWrite,
          canApprove,
        };
      const where = { yearId: pick.id, status: q.status, studentId: q.studentId };
      const rows = await concessionRepo.list(ctx.db, where, LIST_LIMIT);
      const counts = await concessionRepo.counts(ctx.db, pick.id, q.studentId);
      return {
        year: { id: pick.id, label: pick.label },
        years,
        settings: await settings(),
        data: await shape(rows, pick.id),
        counts: Object.fromEntries(
          CONCESSION_STATUSES.map((s) => [s, counts.get(s) ?? 0]),
        ) as Record<ConcessionStatus, number>,
        canWrite,
        canApprove,
      };
    },

    /**
     * Add a concession. The student must be in a class that year, and the class must charge
     * every head named. With approval on it waits (approvers are told); otherwise it applies.
     */
    async create(body: Input, meta: AuditRequestMeta): Promise<FeeConcession> {
      const year = await yearOrFail(body.yearId);
      const s = (await studentsInYear(ctx.db, [body.studentId], year.id)).get(body.studentId);
      if (!s) throw errors.notFound('Student');
      if (s.status !== 'active')
        throw invalid('studentId', `${s.name} isn't on the school's roll now.`);
      if (!s.placement) throw invalid('studentId', `${s.name} isn't in a class in ${year.label}.`);
      const fees = await classFees([s.placement.classId]);
      const charged = new Set((fees.items.get(s.placement.classId) ?? []).map((i) => i.headId));
      // The transport head is charged per rider, not by class (transport.md §13 (12)).
      // So is the hostel head, per boarder (hostel.md §13 (2)).
      for (const source of ['transport', 'hostel'] as const)
        if (ctx.registry.isEnabled(source))
          for (const h of fees.heads) if (h.source === source && h.active) charged.add(h.id);
      body.headIds.forEach((id, n) => {
        if (!charged.has(id))
          throw invalid(
            `headIds.${n}`,
            `${s.placement!.classLabel} isn't charged this head in ${year.label}.`,
          );
      });

      const rules = await settings();
      const now = new Date();
      const row = await ctx.db.$transaction(async (tx) => {
        const created = await concessionRepo.create(tx, {
          ...body,
          yearId: year.id,
          status: rules.concessionApproval ? 'pending' : 'approved',
          requestedBy: meta.actorId,
          decidedBy: rules.concessionApproval ? null : meta.actorId,
          decidedAt: rules.concessionApproval ? null : now,
        });
        await ctx.audit.record(tx, meta, {
          action: 'fees.concession.create',
          entity: 'fee_concession',
          entityId: created.id,
          after: audit(created),
        });
        if (rules.concessionApproval)
          await notify(tx, {
            userIds: await approvers(tx, meta.actorId),
            type: 'fees.concession.pending',
            title: `Concession to approve: ${studentLine(s)}, ${valueText(body.mode, body.value)}`,
            body: body.reason,
            link: PAGE,
            dedupeKey: reviewKey(created.id),
          });
        return created;
      });
      changed();
      return (await shape([row], year.id))[0]!;
    },

    /** Approve or decline a pending concession. Whoever asked can't decide their own. */
    async decide(
      who: Principal,
      id: string,
      body: Decision,
      meta: AuditRequestMeta,
    ): Promise<FeeConcession> {
      const before = await oneOrFail(id);
      if (before.status !== 'pending')
        throw errors.conflict('This concession has already been decided or cancelled.');
      if (before.requestedBy && before.requestedBy === who.userId)
        throw errors.conflict('Someone else must approve a concession you added.');
      const status = body.decision === 'approve' ? 'approved' : 'rejected';
      const s = (await studentsInYear(ctx.db, [before.studentId], before.academicYearId)).get(
        before.studentId,
      );
      await ctx.db.$transaction(async (tx) => {
        const moved = await concessionRepo.transition(tx, id, ['pending'], {
          status,
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote: body.note ?? null,
        });
        if (!moved) throw errors.conflict('This concession has already been decided or cancelled.');
        await ctx.audit.record(tx, meta, {
          action: `fees.concession.${body.decision}`,
          entity: 'fee_concession',
          entityId: id,
          before: audit(before),
          after: { ...audit(before), status, note: body.note ?? null },
        });
        await clearReview(tx, id);
        if (before.requestedBy && before.requestedBy !== meta.actorId)
          await notify(tx, {
            userIds: [before.requestedBy],
            type: `fees.concession.${status}`,
            title: `Concession ${status === 'approved' ? 'approved' : 'not approved'}: ${s ? studentLine(s) : 'student'}, ${valueText(before.mode, before.value)}`,
            body: body.note ?? null,
            link: PAGE,
            dedupeKey: `fees.concession.decided:${id}`,
          });
      });
      changed();
      return shapeOne(id);
    },

    /** Cancel a pending or approved concession (it stays on record as cancelled). */
    async cancel(id: string, body: Cancel, meta: AuditRequestMeta): Promise<FeeConcession> {
      const before = await oneOrFail(id);
      if (before.status !== 'pending' && before.status !== 'approved')
        throw errors.conflict('Only a pending or approved concession can be cancelled.');
      await ctx.db.$transaction(async (tx) => {
        const moved = await concessionRepo.transition(tx, id, ['pending', 'approved'], {
          status: 'cancelled',
          cancelledBy: meta.actorId,
          cancelledAt: new Date(),
          cancelNote: body.note ?? null,
        });
        if (!moved) throw errors.conflict('This concession changed meanwhile. Reload and retry.');
        await ctx.audit.record(tx, meta, {
          action: 'fees.concession.cancel',
          entity: 'fee_concession',
          entityId: id,
          before: audit(before),
          after: { ...audit(before), status: 'cancelled', note: body.note ?? null },
        });
        if (before.status === 'pending') await clearReview(tx, id);
      });
      changed();
      return shapeOne(id);
    },

    /** One student's fees for a year after approved concessions, with every concession. */
    async studentFees(studentId: string, yearId?: string): Promise<FeeStudent> {
      const year = await yearOrFail(yearId);
      const s = (await studentsInYear(ctx.db, [studentId], year.id)).get(studentId);
      if (!s) throw errors.notFound('Student');
      const rules = await settings();
      const fees = await classFees(s.placement ? [s.placement.classId] : []);
      const items = [...(s.placement ? (fees.items.get(s.placement.classId) ?? []) : [])];
      // A rider's transport head and a boarder's hostel head: the latest monthly amount, for the
      // months they ride or stay (transport.md §13 (12), hostel.md §13 (2)).
      const monthsOf = new Map<string, number>();
      const full = await getAcademicYear(ctx.db, year.id);
      for (const source of ['transport', 'hostel'] as const) {
        const head = ctx.registry.isEnabled(source)
          ? fees.heads.find((h) => h.source === source && h.active)
          : undefined;
        if (!head || !full) continue;
        const months =
          source === 'transport'
            ? ((await transportRideMonths(ctx.db, full, [studentId])).get(studentId) ?? [])
            : ((await hostelStayMonths(ctx.db, full, [studentId])).get(studentId) ?? []).map(
                (m) => ({ month: m.month, farePaise: m.feePaise }),
              );
        const fares = months.flatMap((m) => (m.farePaise === null ? [] : [m.farePaise]));
        if (fares.length) {
          monthsOf.set(head.id, months.length);
          items.push({ headId: head.id, amountPaise: fares[fares.length - 1]! });
        }
      }
      const rows = await concessionRepo.list(ctx.db, { yearId: year.id, studentId }, LIST_LIMIT);
      const applied = rows
        .filter((r) => r.status === 'approved')
        .map((r) => ({
          mode: r.mode as ConcessionMode,
          value: r.value,
          headIds: r.heads.map((h) => h.headId),
        }));
      const after = studentHeadsAfterConcessions(items, applied, rules.concessionStacking);
      const byId = new Map(fees.heads.map((h) => [h.id, h]));
      const heads = after
        .map((h) => {
          const head = byId.get(h.headId)!;
          const frequency = head.frequency as FeeFrequency;
          return {
            ...h,
            name: head.name,
            frequency,
            periodsPerYear: monthsOf.get(head.id) ?? FEE_PERIODS_PER_YEAR[frequency],
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      const sum = (f: (h: (typeof heads)[number]) => number) =>
        heads.reduce((t, h) => t + f(h) * h.periodsPerYear, 0);
      return {
        student: { id: s.studentId, name: s.name, admissionNo: s.admissionNo },
        year: { id: year.id, label: year.label },
        class: s.placement
          ? {
              id: s.placement.classId,
              label: s.placement.classLabel,
              sectionName: s.placement.sectionName,
            }
          : null,
        stacking: rules.concessionStacking,
        heads,
        grossYearlyPaise: sum((h) => h.amountPaise),
        offYearlyPaise: sum((h) => h.offPaise),
        netYearlyPaise: sum((h) => h.netPaise),
        concessions: await shape(rows, year.id),
      };
    },

    /** Each student's waiting or approved RTE concession that year (rte module). */
    async rteStatus(yearId: string, studentIds: string[]) {
      const rows = studentIds.length
        ? await concessionRepo.rteInYear(ctx.db, yearId, studentIds)
        : [];
      // Approved wins over waiting when both exist.
      const out = new Map<string, { id: string; status: 'pending' | 'approved' }>();
      for (const r of rows)
        if (!out.has(r.studentId) || r.status === 'approved')
          out.set(r.studentId, { id: r.id, status: r.status as 'pending' | 'approved' });
      return out;
    },

    /**
     * Ask for an RTE concession (rte.md §13 (1)): 100 % off each charge of the covered heads the
     * student's class is charged that year, under the school's approval rule. Skips (with a
     * reason) instead of failing, so a whole register can be applied at once.
     */
    async requestRte(
      studentId: string,
      yearId: string,
      headIds: string[],
      meta: AuditRequestMeta,
    ): Promise<
      | { ok: true; status: 'pending' | 'approved' }
      | { ok: false; reason: 'not_on_roll' | 'no_class' | 'no_heads' | 'already' }
    > {
      const year = await yearOrFail(yearId);
      const s = (await studentsInYear(ctx.db, [studentId], year.id)).get(studentId);
      if (!s || s.status !== 'active') return { ok: false, reason: 'not_on_roll' };
      if (!s.placement) return { ok: false, reason: 'no_class' };
      if ((await concessionRepo.rteInYear(ctx.db, year.id, [studentId])).length)
        return { ok: false, reason: 'already' };
      const fees = await classFees([s.placement.classId]);
      const charged = new Set((fees.items.get(s.placement.classId) ?? []).map((i) => i.headId));
      const heads = headIds.filter((h) => charged.has(h));
      if (!heads.length) return { ok: false, reason: 'no_heads' };
      const c = await this.create(
        {
          studentId,
          yearId: year.id,
          kind: 'rte',
          mode: 'percent',
          value: 10_000,
          headIds: heads,
          reason: 'RTE seat (free education under the RTE Act)',
        },
        meta,
      );
      return { ok: true, status: c.status as 'pending' | 'approved' };
    },
  };
}
