import {
  FEE_DUE_EARLY_DAYS,
  FEE_INSTALLMENTS_MAX,
  FEE_PERIODS_PER_YEAR,
  FEES_PERMISSIONS,
  installmentDues,
  yearlyPaise,
  type FeeFrequency,
  type FeeHeadPlanPutSchema,
  type FeeInstallment,
  type FeeInstallmentInputSchema,
  type FeeInstallmentPatchSchema,
  type FeeInstallmentQuickSchema,
  type FeePlan,
  type FeePlanEvery,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { listYearClasses } from '../../academics/index.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import { feesRepo } from '../repo/fees.repo.js';
import { duesRepo } from '../repo/dues.repo.js';
import { planRepo, type InstallmentRow } from '../repo/plan.repo.js';
import { toHead } from './fees.service.js';

type InstallmentBody = z.output<typeof FeeInstallmentInputSchema>;
type InstallmentPatch = z.output<typeof FeeInstallmentPatchSchema>;
type QuickBody = z.output<typeof FeeInstallmentQuickSchema>;
type HeadPlanBody = z.output<typeof FeeHeadPlanPutSchema>;
type Year = NonNullable<Awaited<ReturnType<typeof getAcademicYear>>>;
type Links = Array<{ installmentId: string; periods: number }>;

const P = FEES_PERMISSIONS;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (isoDate: string, n: number) => {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const show = (isoDate: string) => dayFmt.format(new Date(`${isoDate}T00:00:00Z`));

const sortedLinks = (links: Links) =>
  [...links]
    .map((l) => ({ installmentId: l.installmentId, periods: l.periods }))
    .sort((a, b) => a.installmentId.localeCompare(b.installmentId));

const installmentAudit = (i: InstallmentRow) => ({
  name: i.name,
  dueOn: iso(i.dueOn),
  yearId: i.academicYearId,
});

const toInstallment = (
  i: InstallmentRow,
  raised?: { count: number; paise: number },
): FeeInstallment => ({
  id: i.id,
  name: i.name,
  dueOn: iso(i.dueOn),
  headCount: i.heads.length,
  raisedCount: raised?.count ?? 0,
  raisedPaise: raised?.paise ?? 0,
  updatedAt: i.updatedAt.toISOString(),
});

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' });
const MON = new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' });
const MONTHS_IN: Record<FeePlanEvery, number> = { month: 1, quarter: 3, half_year: 6, year: 12 };

/**
 * The installments quick setup makes: one per month / quarter / half-year from the month the
 * year starts, or one for the whole year. Each falls due on `dueDay` of its first month, never
 * after the year ends.
 */
function quickInstallments(year: Year, every: FeePlanEvery, dueDay: number) {
  const [sy, sm] = year.startDate.split('-').map(Number) as [number, number];
  const [ey, em] = year.endDate.split('-').map(Number) as [number, number];
  const months = (ey - sy) * 12 + (em - sm) + 1;
  const step = MONTHS_IN[every];
  const count = every === 'year' ? 1 : Math.ceil(months / step);
  return Array.from({ length: count }, (_, n) => {
    const first = new Date(Date.UTC(sy, sm - 1 + n * step, 1));
    const last = new Date(Date.UTC(sy, sm - 1 + Math.min((n + 1) * step, months) - 1, 1));
    const due = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), dueDay));
    const dueOn = iso(due) > year.endDate ? year.endDate : iso(due);
    const range = `${MON.format(first)}–${MON.format(last)}`;
    const name =
      every === 'month'
        ? `${MONTH.format(first)} ${first.getUTCFullYear()}`
        : every === 'quarter'
          ? `Q${n + 1} (${range})`
          : every === 'half_year'
            ? `Half ${n + 1} (${range})`
            : `Whole year (${range})`;
    return { name, dueOn };
  });
}

/**
 * Installment plans (fees slice 2). Each academic year has installments (name + due date); each
 * head says how many of its charges fall in which installment, adding up to its charges per
 * year. What a class owes per installment = amount per charge × charges, so nothing is divided.
 */
export function planService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});

  async function yearOrFail(id: string) {
    const y = await getAcademicYear(ctx.db, id);
    if (!y) throw errors.notFound('Academic year');
    return y;
  }

  async function installmentOrFail(id: string) {
    const i = await planRepo.findInstallment(ctx.db, id);
    if (!i) throw errors.notFound('Installment');
    return i;
  }

  /** Due dates sit in the year, or up to ~3 months before it starts (advance collection). */
  function dueInYear(year: Year, dueOn: string) {
    const from = addDays(year.startDate, -FEE_DUE_EARLY_DAYS);
    if (dueOn < from || dueOn > year.endDate)
      throw invalid(
        'dueOn',
        `Pick a date from ${show(from)} to ${show(year.endDate)} (${year.label}, or up to 3 months before it starts).`,
      );
  }

  async function nameFree(yearId: string, name: string, exceptId?: string) {
    if (await planRepo.findByName(ctx.db, yearId, name, exceptId))
      throw invalid('name', 'This year already has an installment with this name.');
  }

  const duplicateName = (e: unknown) => {
    if (isUniqueViolation(e))
      throw invalid('name', 'This year already has an installment with this name.');
    throw e;
  };

  async function plan(who: Principal, yearId?: string): Promise<FeePlan> {
    const years = await listAcademicYears(ctx.db);
    const pick = yearId ? years.find((y) => y.id === yearId) : years.find((y) => y.isCurrent);
    if (yearId && !pick) throw errors.notFound('Academic year');
    const canManage = scopeFor(who, P.structureWrite) !== null;
    const headRows = await feesRepo.listHeads(ctx.db);
    const all = headRows.map((h) => toHead(h, h._count.items));
    const year = pick ? await getAcademicYear(ctx.db, pick.id) : null;
    if (!year)
      return {
        year: null,
        years,
        installments: [],
        heads: all
          .filter((h) => h.active)
          .map((h) => ({
            ...h,
            periodsPerYear: FEE_PERIODS_PER_YEAR[h.frequency],
            plan: [],
            plannedPeriods: 0,
          })),
        classes: [],
        canManage,
      };

    const installments = await planRepo.listOfYear(ctx.db, year.id);
    const ids = installments.map((i) => i.id);
    const raised = await duesRepo.raisedByInstallment(ctx.db, ids);
    const links = installments.flatMap((i) =>
      i.heads.map((h) => ({ headId: h.headId, installmentId: i.id, periods: h.periods })),
    );
    const classes = await listYearClasses(ctx.db, year.id);
    const structures = await feesRepo.structuresOf(
      ctx.db,
      classes.map((c) => c.id),
    );
    const byClass = new Map(structures.map((s) => [s.classId, s]));
    const used = new Set([
      ...structures.flatMap((s) => s.items.map((i) => i.headId)),
      ...links.map((l) => l.headId),
    ]);
    const freq = all.map((h) => ({ id: h.id, frequency: h.frequency as FeeFrequency }));

    return {
      year: { id: year.id, label: year.label, startDate: year.startDate, endDate: year.endDate },
      years,
      installments: installments.map((i) => toInstallment(i, raised.get(i.id))),
      heads: all
        .filter((h) => h.active || used.has(h.id))
        .map((h) => {
          const mine = links
            .filter((l) => l.headId === h.id)
            .map((l) => ({ installmentId: l.installmentId, periods: l.periods }));
          return {
            ...h,
            periodsPerYear: FEE_PERIODS_PER_YEAR[h.frequency],
            plan: mine,
            plannedPeriods: mine.reduce((s, l) => s + l.periods, 0),
          };
        }),
      classes: classes.map((c) => {
        const items = byClass.get(c.id)?.items ?? [];
        return {
          classId: c.id,
          label: c.label,
          ...installmentDues(items, freq, links, ids),
          yearlyPaise: yearlyPaise(items, freq),
        };
      }),
      canManage,
    };
  }

  return {
    plan,

    async createInstallment(body: InstallmentBody, meta: AuditRequestMeta) {
      const year = await yearOrFail(body.yearId);
      dueInYear(year, body.dueOn);
      await nameFree(year.id, body.name);
      if ((await planRepo.countOfYear(ctx.db, year.id)) >= FEE_INSTALLMENTS_MAX)
        throw errors.conflict(`A year can have up to ${FEE_INSTALLMENTS_MAX} installments.`);
      const row = await ctx.db
        .$transaction(async (tx) => {
          const created = await planRepo.create(tx, { ...body, createdBy: meta.actorId });
          await ctx.audit.record(tx, meta, {
            action: 'fees.installment.create',
            entity: 'fee_installment',
            entityId: created.id,
            after: installmentAudit(created),
          });
          return created;
        })
        .catch(duplicateName);
      changed();
      return toInstallment(row);
    },

    /** One installment per month / quarter / half-year, or one for the year. Empty years only. */
    async quickSetup(who: Principal, body: QuickBody, meta: AuditRequestMeta) {
      const year = await yearOrFail(body.yearId);
      if (await planRepo.countOfYear(ctx.db, year.id))
        throw errors.conflict(
          `${year.label} already has installments. Add or change them one by one.`,
        );
      const list = quickInstallments(year, body.every, body.dueDay);
      if (list.length > FEE_INSTALLMENTS_MAX)
        throw errors.conflict(`A year can have up to ${FEE_INSTALLMENTS_MAX} installments.`);
      await ctx.db
        .$transaction(async (tx) => {
          for (const i of list) {
            const created = await planRepo.create(tx, {
              yearId: year.id,
              ...i,
              createdBy: meta.actorId,
            });
            await ctx.audit.record(tx, meta, {
              action: 'fees.installment.create',
              entity: 'fee_installment',
              entityId: created.id,
              after: installmentAudit(created),
            });
          }
        })
        .catch(duplicateName);
      changed();
      return plan(who, year.id);
    },

    async updateInstallment(id: string, patch: InstallmentPatch, meta: AuditRequestMeta) {
      const before = await installmentOrFail(id);
      const year = await yearOrFail(before.academicYearId);
      if (patch.dueOn !== undefined) dueInYear(year, patch.dueOn);
      if (patch.name !== undefined) await nameFree(year.id, patch.name, id);
      const row = await ctx.db
        .$transaction(async (tx) => {
          const after = await planRepo.update(tx, id, { ...patch, updatedBy: meta.actorId });
          // Raised dues show the installment's current name and due date.
          if (patch.name !== undefined || patch.dueOn !== undefined)
            await duesRepo.syncInstallment(tx, id, { name: after.name, dueOn: after.dueOn });
          await ctx.audit.record(tx, meta, {
            action: 'fees.installment.update',
            entity: 'fee_installment',
            entityId: id,
            before: installmentAudit(before),
            after: installmentAudit(after),
          });
          return after;
        })
        .catch(duplicateName);
      changed();
      const raised = await duesRepo.raisedByInstallment(ctx.db, [id]);
      return toInstallment(row, raised.get(id));
    },

    /** Removes the installment and the charges planned in it (those heads then need re-planning). */
    async removeInstallment(id: string, meta: AuditRequestMeta) {
      const before = await installmentOrFail(id);
      const raised = await duesRepo.countForInstallment(ctx.db, id);
      if (raised)
        throw errors.conflict(
          `${before.name}'s dues have been raised for ${raised} student${raised === 1 ? '' : 's'}, so it can't be deleted.`,
        );
      await ctx.db.$transaction(async (tx) => {
        await planRepo.remove(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'fees.installment.delete',
          entity: 'fee_installment',
          entityId: id,
          before: {
            ...installmentAudit(before),
            heads: before.heads
              .map((h) => ({ headId: h.headId, periods: h.periods }))
              .sort((a, b) => a.headId.localeCompare(b.headId)),
          },
        });
      });
      changed();
      return { ok: true as const };
    },

    /**
     * Replace one head's plan for a year. Every installment must be the year's; the charges add
     * up to the head's charges per year, or the list is empty (head off the plan).
     */
    async putHeadPlan(who: Principal, headId: string, body: HeadPlanBody, meta: AuditRequestMeta) {
      const head = await feesRepo.findHead(ctx.db, headId);
      if (!head) throw errors.notFound('Fee head');
      const year = await yearOrFail(body.yearId);
      const installments = await planRepo.listOfYear(ctx.db, year.id);
      const ids = new Set(installments.map((i) => i.id));
      body.installments.forEach((l, n) => {
        if (!ids.has(l.installmentId))
          throw invalid(
            `installments.${n}.installmentId`,
            `This installment isn't in ${year.label}'s plan.`,
          );
      });
      const want = FEE_PERIODS_PER_YEAR[head.frequency as FeeFrequency];
      const got = body.installments.reduce((s, l) => s + l.periods, 0);
      if (body.installments.length && got !== want)
        throw invalid(
          'installments',
          `${head.name} is charged ${want === 1 ? 'once' : `${want} times`} a year; the installments add up to ${got}.`,
        );

      const before = sortedLinks(
        installments.flatMap((i) =>
          i.heads
            .filter((h) => h.headId === headId)
            .map((h) => ({ installmentId: i.id, periods: h.periods })),
        ),
      );
      const after = sortedLinks(body.installments);
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        await ctx.db.$transaction(async (tx) => {
          await planRepo.putHeadPlan(tx, headId, [...ids], after);
          await ctx.audit.record(tx, meta, {
            action: 'fees.plan.update',
            entity: 'fee_head',
            entityId: headId,
            before: { head: head.name, yearId: year.id, installments: before },
            after: { head: head.name, yearId: year.id, installments: after },
          });
        });
        changed();
      }
      return plan(who, year.id);
    },
  };
}
