import {
  FEE_PERIODS_PER_YEAR,
  FEES_PERMISSIONS,
  concessionOffPaise,
  dueLinesFor,
  formatPaise,
  todayIst,
  type FineWaiverSchema,
  type ConcessionMode,
  type FeeFrequency,
  type FeeLedgerKind,
  type FeeRaisePreview,
  type FeeRaiseResult,
  type DueKind,
  type FeeStudentDues,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import { studentsInYear, yearRoll } from '../../students/index.js';
import { hostelStayMonths } from '../../hostel/index.js';
import { transportRideMonths, transportYearMonths } from '../../transport/index.js';
import { concessionRepo } from '../repo/concession.repo.js';
import { duesRepo } from '../repo/dues.repo.js';
import { feesRepo } from '../repo/fees.repo.js';
import { paymentsRepo } from '../repo/payments.repo.js';
import { planRepo } from '../repo/plan.repo.js';
import {
  dueOutstanding,
  dueTotal,
  fineExempt,
  fineOutstanding,
  fineRule,
  settle,
  wouldBeFine,
} from './settle.js';
import { finesRepo } from '../repo/fines.repo.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import type { z } from 'zod';
import { concessionService } from './concession.service.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
type DueFine = FeeStudentDues['dues'][number]['fine'];
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

/**
 * Dues (fees slice 4). The accountant raises one installment's dues: every student enrolled in
 * the year who owes it gets fixed lines (amount and concession per charge × charges) and a
 * ledger entry. Raised dues never change; raising again only adds students not yet raised
 * (new admissions). Rules: fees.md §13.
 */
type MonthlySource = 'transport' | 'hostel';
const MONTHLY_SOURCES: MonthlySource[] = ['transport', 'hostel'];

export function duesService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});
  const concessions = concessionService(ctx);

  async function installmentOrFail(id: string) {
    const i = await planRepo.findInstallment(ctx.db, id);
    if (!i) throw errors.notFound('Installment');
    return i;
  }

  /** Who would be charged what for an installment now, and who is skipped. */
  async function preview(installmentId: string): Promise<FeeRaisePreview> {
    return (await build(installmentId)).preview;
  }

  /** The preview, plus the transport months each due would charge (recorded on raising). */
  async function build(installmentId: string): Promise<{
    preview: FeeRaisePreview;
    months: Map<string, Array<{ month: string; farePaise: number; source: MonthlySource }>>;
  }> {
    const inst = await installmentOrFail(installmentId);
    const year = (await getAcademicYear(ctx.db, inst.academicYearId))!;
    const installments = await planRepo.listOfYear(ctx.db, year.id);
    const plan = installments.flatMap((i) =>
      i.heads.map((h) => ({ headId: h.headId, installmentId: i.id, periods: h.periods })),
    );
    const headRows = await feesRepo.listHeads(ctx.db);
    const heads = headRows.map((h) => ({
      id: h.id,
      name: h.name,
      frequency: h.frequency as FeeFrequency,
    }));
    const roll = await yearRoll(ctx.db, year.id);
    const structures = await feesRepo.structuresOf(ctx.db, [
      ...new Set(roll.map((s) => s.classId)),
    ]);
    const itemsOf = new Map(structures.map((s) => [s.classId, s.items]));

    // Per-student monthly heads: Transport (transport.md §13 (10)–(14)) and Hostel (hostel.md
    // §13 (2)), each the school's one head of that source while its module is on.
    const monthly = MONTHLY_SOURCES.flatMap((source) => {
      const head = ctx.registry.isEnabled(source)
        ? headRows.find((h) => h.source === source && h.active)
        : undefined;
      return head ? [{ source, head }] : [];
    });

    // Every head a class charges this year must be fully placed before anything is raised.
    const charged = new Set(structures.flatMap((s) => s.items.map((i) => i.headId)));
    for (const m of monthly) charged.add(m.head.id);
    const blockedBy = heads
      .filter((h) => charged.has(h.id))
      .filter(
        (h) =>
          plan.filter((l) => l.headId === h.id).reduce((n, l) => n + l.periods, 0) !==
          FEE_PERIODS_PER_YEAR[h.frequency],
      )
      .map((h) => ({ headId: h.id, name: h.name }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const raised = await duesRepo.raisedFor(ctx.db, inst.id);
    const raisedSet = new Set(raised.map((r) => r.studentId));
    const rules = await concessions.settings();
    const approved = await concessionRepo.approvedInYear(ctx.db, year.id);
    const concessionsOf = new Map<
      string,
      Array<{ mode: ConcessionMode; value: number; headIds: string[] }>
    >();
    for (const c of approved) {
      const list = concessionsOf.get(c.studentId) ?? [];
      list.push({
        mode: c.mode as ConcessionMode,
        value: c.value,
        headIds: c.heads.map((h) => h.headId),
      });
      concessionsOf.set(c.studentId, list);
    }

    // A monthly head's n-th charge is the year's n-th month; installments take them in order.
    // Months of earlier installments not charged yet are caught up here.
    const sources = [];
    for (const { source, head } of monthly) {
      const all = transportYearMonths(year.startDate);
      let at = 0;
      let before = true;
      const nowMonths: string[] = [];
      const earlierMonths: string[] = [];
      for (const i of installments) {
        const n = i.heads.find((h) => h.headId === head.id)?.periods ?? 0;
        const slice = all.slice(at, at + n);
        at += n;
        if (i.id === inst.id) {
          nowMonths.push(...slice);
          before = false;
        } else if (before) earlierMonths.push(...slice);
      }
      const ids = roll.map((s) => s.studentId);
      const rides: Map<string, Array<{ month: string; farePaise: number | null }>> = source ===
      'transport'
        ? await transportRideMonths(ctx.db, year, ids)
        : new Map(
            [...(await hostelStayMonths(ctx.db, year, ids))].map(([k, v]) => [
              k,
              v.map((m) => ({ month: m.month, farePaise: m.feePaise })),
            ]),
          );
      const done = await duesRepo.transportCharged(ctx.db, year.id, source);
      sources.push({ source, head, nowMonths, earlierMonths, rides, done });
    }
    const months = new Map<
      string,
      Array<{ month: string; farePaise: number; source: MonthlySource }>
    >();

    const toRaise: FeeRaisePreview['toRaise'] = [];
    const skipped: FeeRaisePreview['skipped'] = [];
    for (const s of roll) {
      const who = {
        studentId: s.studentId,
        name: s.name,
        admissionNo: s.admissionNo,
        classLabel: s.classLabel,
      };
      if (raisedSet.has(s.studentId)) {
        skipped.push({ ...who, reason: 'raised' });
        continue;
      }
      const r = dueLinesFor({
        installmentId: inst.id,
        installments: installments.map((i) => ({ id: i.id, dueOn: iso(i.dueOn) })),
        year,
        student: s,
        items: itemsOf.get(s.classId) ?? [],
        heads,
        plan,
        concessions: concessionsOf.get(s.studentId) ?? [],
        stacking: rules.concessionStacking,
      });
      if ('skip' in r && r.skip !== 'nothing_due') {
        skipped.push({ ...who, reason: r.skip });
        continue;
      }
      const lines = 'skip' in r ? [] : [...r.lines];
      let missing: 'no_transport_fare' | 'no_hostel_fee' | null = null;
      const taken: Array<{ month: string; farePaise: number; source: MonthlySource }> = [];
      for (const src of sources) {
        const ridden = src.rides.get(s.studentId) ?? [];
        const charged = src.done.get(s.studentId) ?? new Set<string>();
        // A leaver isn't charged for months after leaving (transport.md §13 (9)).
        const pick = (ms: string[]) =>
          ridden.filter(
            (m) =>
              ms.includes(m.month) &&
              !charged.has(m.month) &&
              (!s.leftOn || `${m.month}-01` <= s.leftOn),
          );
        const now = pick(src.nowMonths);
        const earlier = pick(src.earlierMonths);
        if ([...now, ...earlier].some((m) => m.farePaise === null)) {
          missing = src.source === 'transport' ? 'no_transport_fare' : 'no_hostel_fee';
          break;
        }
        const conc = (concessionsOf.get(s.studentId) ?? []).filter((c) =>
          c.headIds.includes(src.head.id),
        );
        const group = (ms: typeof now, name: string) => {
          const byFare = new Map<number, number>();
          for (const m of ms) byFare.set(m.farePaise!, (byFare.get(m.farePaise!) ?? 0) + 1);
          for (const [fare, periods] of byFare) {
            const off = concessionOffPaise(fare, conc, rules.concessionStacking);
            lines.push({
              headId: src.head.id,
              name,
              periods,
              amountPaise: fare,
              offPaise: off,
              totalPaise: (fare - off) * periods,
            });
          }
        };
        group(now, src.head.name);
        group(earlier, `${src.head.name} (earlier months)`);
        for (const m of [...earlier, ...now])
          taken.push({ month: m.month, farePaise: m.farePaise!, source: src.source });
      }
      if (missing) {
        skipped.push({ ...who, reason: missing });
        continue;
      }
      if (taken.length) months.set(s.studentId, taken);
      if (!lines.length) {
        skipped.push({ ...who, reason: 'nothing_due' });
        continue;
      }
      lines.sort((a, b) => a.name.localeCompare(b.name) || a.amountPaise - b.amountPaise);
      toRaise.push({ ...who, lines, totalPaise: lines.reduce((t, l) => t + l.totalPaise, 0) });
    }

    const preview: FeeRaisePreview = {
      installment: {
        id: inst.id,
        name: inst.name,
        dueOn: iso(inst.dueOn),
        yearId: year.id,
      },
      toRaise,
      skipped,
      totalPaise: toRaise.reduce((t, d) => t + d.totalPaise, 0),
      raisedCount: raised.length,
      raisedPaise: raised.reduce((t, r) => t + r.totalPaise, 0),
      blockedBy,
    };
    return { preview, months };
  }

  return {
    preview,

    /** Raise the installment for everyone who owes it and isn't raised yet. */
    async raise(installmentId: string, meta: AuditRequestMeta): Promise<FeeRaiseResult> {
      const { preview: p, months } = await build(installmentId);
      if (p.blockedBy.length)
        throw errors.conflict(
          `Place every charge first: ${p.blockedBy.map((h) => h.name).join(', ')} ${p.blockedBy.length === 1 ? "doesn't" : "don't"} add up in the installment plan.`,
        );
      if (!p.toRaise.length) return { raised: 0, totalPaise: 0, skipped: p.skipped.length };
      const description = `${p.installment.name} dues (due ${dayFmt.format(new Date(`${p.installment.dueOn}T00:00:00Z`))})`;
      await ctx.db
        .$transaction(
          async (tx) => {
            await duesRepo.raise(tx, {
              installmentId,
              yearId: p.installment.yearId,
              name: p.installment.name,
              dueOn: new Date(`${p.installment.dueOn}T00:00:00Z`),
              description,
              actorId: meta.actorId,
              dues: p.toRaise.map((d) => ({
                studentId: d.studentId,
                classLabel: d.classLabel,
                totalPaise: d.totalPaise,
                lines: d.lines,
                months: months.get(d.studentId),
              })),
            });
            // Students holding advance credit: use it against what was just raised.
            const withCredit = await paymentsRepo.studentsWithPaid(
              tx,
              p.installment.yearId,
              p.toRaise.map((d) => d.studentId),
            );
            for (const studentId of withCredit) {
              await paymentsRepo.lockStudent(tx, studentId);
              await settle(ctx, tx, studentId, p.installment.yearId, meta.actorId);
            }
            await ctx.audit.record(tx, meta, {
              action: 'fees.dues.raise',
              entity: 'fee_installment',
              entityId: installmentId,
              after: {
                installment: p.installment.name,
                yearId: p.installment.yearId,
                students: p.toRaise.length,
                totalPaise: p.totalPaise,
              },
            });
          },
          { timeout: 60_000 },
        )
        .catch((e: unknown) => {
          if (isUniqueViolation(e))
            throw errors.conflict(
              'Someone raised these dues at the same time. Reload to see what was raised.',
            );
          throw e;
        });
      changed();
      return { raised: p.toRaise.length, totalPaise: p.totalPaise, skipped: p.skipped.length };
    },

    /** A student's raised dues and ledger for a year (default: current). */
    async studentDues(who: Principal, studentId: string, yearId?: string): Promise<FeeStudentDues> {
      const years = await listAcademicYears(ctx.db);
      const pick = yearId ? years.find((y) => y.id === yearId) : years.find((y) => y.isCurrent);
      if (!pick) throw errors.notFound('Academic year');
      const s = (await studentsInYear(ctx.db, [studentId], pick.id)).get(studentId);
      if (!s) throw errors.notFound('Student');
      const dues = await duesRepo.duesOf(ctx.db, studentId, pick.id);
      const paidOf = new Map(
        (await paymentsRepo.duesWithPaid(ctx.db, studentId, pick.id)).map((d) => [
          d.id,
          d.allocations.reduce((t, a) => t + a.amountPaise, 0),
        ]),
      );
      const credit = (await paymentsRepo.paidWithAllocated(ctx.db, studentId, pick.id)).reduce(
        (t, p) => t + p.amountPaise - p.allocations.reduce((n, a) => n + a.amountPaise, 0),
        0,
      );
      // Late fines: charged ones, and running ones on what is still owed (as of today).
      const rule = await fineRule(ctx, ctx.db);
      const exempt = rule ? await fineExempt(ctx.db, rule, studentId, pick.id) : true;
      const today = todayIst();
      const fineOf = new Map(
        (await finesRepo.duesOf(ctx.db, studentId, pick.id)).map((d): [string, DueFine] => {
          const waivedPaise = d.waivers.reduce((t, w) => t + (w.amountPaise ?? 0), 0);
          const waivedAll = d.waivers.some((w) => w.waivesAll);
          const f = d.fines[0];
          if (f)
            return [
              d.id,
              {
                status: 'charged' as const,
                paise: f.amountPaise,
                daysLate: f.daysLate,
                outstandingPaise: fineOutstanding(d),
                waivedPaise,
                waivedAll,
              },
            ];
          const running =
            rule && !exempt && dueOutstanding(d) > 0 ? wouldBeFine(d, rule, today) : null;
          return [
            d.id,
            running
              ? {
                  status: 'running' as const,
                  paise: running.net,
                  daysLate: running.daysLate,
                  outstandingPaise: 0,
                  waivedPaise: running.waived,
                  waivedAll: running.all,
                }
              : {
                  status: 'none' as const,
                  paise: 0,
                  daysLate: 0,
                  outstandingPaise: 0,
                  waivedPaise,
                  waivedAll,
                },
          ];
        }),
      );
      const entries = await duesRepo.ledgerOf(ctx.db, studentId, pick.id);
      const names = await concessionRepo.names(
        ctx.db,
        dues.map((d) => d.raisedBy),
      );
      let balance = 0;
      const ledger = entries.map((e) => {
        balance += e.amountPaise;
        return {
          id: e.id,
          at: e.at.toISOString(),
          kind: e.kind as FeeLedgerKind,
          description: e.description,
          amountPaise: e.amountPaise,
          balancePaise: balance,
        };
      });
      return {
        student: { id: s.studentId, name: s.name, admissionNo: s.admissionNo },
        year: { id: pick.id, label: pick.label },
        years,
        dues: dues.map((d) => ({
          id: d.id,
          kind: d.kind as DueKind,
          installment: {
            id: d.installmentId,
            name: d.name,
            dueOn: iso(d.dueOn),
          },
          classLabel: d.classLabel,
          lines: d.lines.map((l) => ({
            headId: l.headId,
            name: l.headName,
            periods: l.periods,
            amountPaise: l.amountPaise,
            offPaise: l.offPaise,
            totalPaise: l.totalPaise,
          })),
          totalPaise: d.totalPaise,
          reducedPaise: d.reducedPaise,
          paidPaise: paidOf.get(d.id) ?? 0,
          outstandingPaise: dueTotal(d) - (paidOf.get(d.id) ?? 0),
          fine: fineOf.get(d.id)!,
          raisedAt: d.raisedAt.toISOString(),
          raisedBy: d.raisedBy ? (names.get(d.raisedBy) ?? null) : null,
        })),
        ledger,
        balancePaise: balance,
        creditPaise: credit,
        pendingPaise: await paymentsRepo.pendingPaise(ctx.db, studentId, pick.id),
        owedTodayPaise: dues.reduce((t, d) => {
          const f = fineOf.get(d.id)!;
          return (
            t +
            dueTotal(d) -
            (paidOf.get(d.id) ?? 0) +
            (f.status === 'charged' ? f.outstandingPaise : f.status === 'running' ? f.paise : 0)
          );
        }, 0),
        canWaiveFine: scopeFor(who, FEES_PERMISSIONS.fineWaive) !== null,
      };
    },

    /**
     * Waive all or part of a student's late fine on one installment (principal, reason
     * required). Charged fine: up to what is still owed on it, taken off on the ledger. Not
     * charged yet: kept and taken off when it is charged ("all" = never charged).
     */
    async waiveFine(
      who: Principal,
      studentId: string,
      dueId: string,
      body: z.output<typeof FineWaiverSchema>,
      meta: AuditRequestMeta,
    ): Promise<FeeStudentDues> {
      const due = await finesRepo.findDue(ctx.db, dueId);
      if (!due || due.studentId !== studentId) throw errors.notFound('Dues');
      const yearId = due.academicYearId;
      await ctx.db.$transaction(async (tx) => {
        await paymentsRepo.lockStudent(tx, studentId);
        const d = (await finesRepo.duesOf(tx, studentId, yearId)).find((x) => x.id === dueId)!;
        const f = d.fines[0];
        let amount: number | null;
        if (f) {
          const left = fineOutstanding(d);
          if (left <= 0) throw errors.conflict('Nothing is owed on this fine.');
          amount = body.all ? left : body.amountPaise!;
          if (amount > left)
            throw new AppError(
              'VALIDATION_ERROR',
              400,
              `Only ${formatPaise(left)} is owed on this fine.`,
              {
                errors: [{ path: 'amountPaise', message: `Up to ${formatPaise(left)}` }],
              },
            );
        } else {
          if (dueOutstanding(d) <= 0)
            throw errors.conflict('This installment is paid and had no late fine.');
          amount = body.all ? null : body.amountPaise!;
        }
        const w = await finesRepo.addWaiver(tx, {
          dueId,
          fineId: f?.id ?? null,
          amountPaise: amount,
          waivesAll: body.all,
          reason: body.reason,
          createdBy: meta.actorId,
        });
        if (f && amount)
          await paymentsRepo.addLedger(tx, {
            studentId,
            yearId,
            kind: 'waiver',
            amountPaise: -amount,
            description: `Late fine waived · ${due.name}: ${body.reason}`,
            refType: 'fee_fine_waiver',
            refId: w.id,
            createdBy: meta.actorId,
          });
        await ctx.audit.record(tx, meta, {
          action: 'fees.fine.waive',
          entity: 'fee_due',
          entityId: dueId,
          after: {
            studentId,
            installment: due.name,
            charged: Boolean(f),
            amountPaise: amount,
            all: body.all,
            reason: body.reason,
          },
        });
      });
      changed();
      return this.studentDues(who, studentId, yearId);
    },
  };
}
