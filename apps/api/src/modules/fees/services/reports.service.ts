import {
  FEES_FLAGS,
  FEES_PERMISSIONS,
  PAYMENT_MODE_LABEL,
  REPORT_MAX_DAYS,
  splitInProportion,
  todayIst,
  type CollectionBucket,
  type CollectionReport,
  DASHBOARD_DUE_SOON_DAYS,
  type FeeDashboard,
  type DefaultersQuerySchema,
  type DefaultersReport,
  type PaymentMode,
} from '@usms/shared';
import type { z } from 'zod';
import type { PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { listYearClasses } from '../../academics/index.js';
import { listAcademicYears } from '../../core-settings/index.js';
import { primaryGuardians, studentsInYear, yearRoll } from '../../students/index.js';
import { concessionRepo } from '../repo/concession.repo.js';
import { finesRepo } from '../repo/fines.repo.js';
import { reportsRepo, type ReportPayment } from '../repo/reports.repo.js';
import { remindersRepo } from '../repo/reminders.repo.js';
import { dashboardRepo } from '../repo/dashboard.repo.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { dueOutstanding, fineOutstanding, fineRule, wouldBeFine } from './settle.js';

type DefaultersQuery = z.output<typeof DefaultersQuerySchema>;

const istStart = (day: string) => new Date(`${day}T00:00:00+05:30`);
const daysBetween = (a: string, b: string) =>
  Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000,
  );
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Sums receipts (+) and cancellations (−) into labelled buckets. */
class Buckets {
  private m = new Map<string, Omit<CollectionBucket, 'netPaise'>>();
  add(key: string, label: string, paise: number, kind: 'receipt' | 'cancelled', count = 1) {
    const b = this.m.get(key) ?? { key, label, count: 0, paise: 0, cancelledPaise: 0 };
    if (kind === 'receipt') {
      b.count += count;
      b.paise += paise;
    } else b.cancelledPaise += paise;
    this.m.set(key, b);
  }
  list(sort: 'key' | 'net' = 'net'): CollectionBucket[] {
    const rows = [...this.m.values()].map((b) => ({ ...b, netPaise: b.paise - b.cancelledPaise }));
    return sort === 'key'
      ? rows.sort((a, b) => a.key.localeCompare(b.key))
      : rows.sort((a, b) => b.netPaise - a.netPaise || a.label.localeCompare(b.label));
  }
}

/**
 * What a receipt paid, by fee head (fees.md §13, slice 9): each installment allocation split
 * over its heads in proportion to their amounts; late fines and money not used yet (advance)
 * apart. Always sums to the receipt amount.
 */
function byHead(p: ReportPayment) {
  const out: Array<{ key: string; label: string; paise: number }> = [];
  let used = 0;
  // Net per due first: money released from a reduced due (slice 13) comes off what it paid.
  const perDue = new Map<
    string,
    { paise: number; lines: NonNullable<(typeof p.allocations)[number]['due']>['lines'] }
  >();
  for (const a of p.allocations) {
    used += a.amountPaise;
    if (a.fineId || !a.due || !a.dueId) {
      out.push({ key: 'fine', label: 'Late fines', paise: a.amountPaise });
      continue;
    }
    const x = perDue.get(a.dueId) ?? { paise: 0, lines: a.due.lines };
    x.paise += a.amountPaise;
    perDue.set(a.dueId, x);
  }
  for (const { paise: amount, lines } of perDue.values()) {
    if (!amount) continue;
    // A one-off charge has no head lines.
    if (!lines.length) {
      out.push({ key: 'charge', label: 'One-off charges', paise: amount });
      continue;
    }
    splitInProportion(
      amount,
      lines.map((l) => l.totalPaise),
    ).forEach((paise, i) => {
      if (paise) out.push({ key: `head:${lines[i]!.headId}`, label: lines[i]!.headName, paise });
    });
  }
  if (p.amountPaise > used)
    out.push({ key: 'advance', label: 'Advance (not used yet)', paise: p.amountPaise - used });
  return out;
}

/** Collection reports and the defaulters list (fees slice 9). */
export function reportsService(ctx: PlatformContext) {
  return {
    /**
     * Collection between two IST days (inclusive): receipts count on the day they were issued,
     * cancellations come off on the day they were cancelled, so a past day never changes.
     */
    async collection(from: string, to: string): Promise<CollectionReport> {
      if (daysBetween(from, to) + 1 > REPORT_MAX_DAYS)
        throw new AppError('VALIDATION_ERROR', 400, `Up to ${REPORT_MAX_DAYS} days at a time.`, {
          errors: [{ path: 'to', message: `Up to ${REPORT_MAX_DAYS} days` }],
        });
      const start = istStart(from);
      const end = new Date(istStart(to).getTime() + 86_400_000);
      const counted = await reportsRepo.countedBetween(ctx.db, start, end);
      const cancelled = await reportsRepo.cancelledBetween(ctx.db, start, end);
      const all = [...counted, ...cancelled];

      const byYear = new Map<string, string[]>();
      for (const p of all)
        if (p.studentId)
          byYear.set(p.academicYearId, [...(byYear.get(p.academicYearId) ?? []), p.studentId]);
      const students = new Map<string, Awaited<ReturnType<typeof studentsInYear>>>();
      for (const [yearId, ids] of byYear)
        students.set(yearId, await studentsInYear(ctx.db, ids, yearId));
      const names = await concessionRepo.names(
        ctx.db,
        all.map((p) => p.collectedBy),
      );
      const who = (p: ReportPayment) =>
        p.studentId ? students.get(p.academicYearId)?.get(p.studentId) : undefined;
      // Admission form fees (admissions.md §13 (29)) have no student: their own class and head row.
      const isForm = (p: ReportPayment) => p.purpose === 'admission_form';
      const cls = (p: ReportPayment) => {
        const s = who(p)?.placement;
        return s ? `${s.classLabel} ${s.sectionName}` : null;
      };

      const day = new Buckets();
      const mode = new Buckets();
      const collector = new Buckets();
      const klass = new Buckets();
      const head = new Buckets();
      const entries: CollectionReport['entries'] = [];

      const record = (p: ReportPayment, kind: 'receipt' | 'cancelled', at: Date) => {
        const d = todayIst(at);
        const c = cls(p);
        // Online payments have no collector: they are listed as "Online".
        const collectorName = p.collectedBy
          ? (names.get(p.collectedBy) ?? 'Unknown')
          : p.mode === 'online'
            ? 'Online'
            : 'Unknown';
        day.add(d, d, p.amountPaise, kind);
        mode.add(p.mode, PAYMENT_MODE_LABEL[p.mode as PaymentMode], p.amountPaise, kind);
        collector.add(
          p.collectedBy ?? (p.mode === 'online' ? 'online' : 'unknown'),
          collectorName,
          p.amountPaise,
          kind,
        );
        if (isForm(p)) {
          klass.add('admission_form', 'Admission forms', p.amountPaise, kind);
          head.add('admission_form', 'Admission form fees', p.amountPaise, kind, 0);
        } else {
          klass.add(c ?? 'none', c ?? 'Not in a class', p.amountPaise, kind);
          for (const h of byHead(p)) head.add(h.key, h.label, h.paise, kind, 0);
        }
        const s = who(p);
        entries.push({
          at: at.toISOString(),
          day: d,
          kind,
          receiptNo: p.receiptNo!,
          student: isForm(p) ? (p.forText ?? 'Admission form') : (s?.name ?? 'Unknown student'),
          admissionNo: s?.admissionNo ?? '',
          classLabel: c,
          mode: p.mode as PaymentMode,
          collector: p.collectedBy ? (names.get(p.collectedBy) ?? null) : null,
          amountPaise: kind === 'receipt' ? p.amountPaise : -p.amountPaise,
        });
      };
      for (const p of counted) record(p, 'receipt', p.paidAt!);
      for (const p of cancelled) record(p, 'cancelled', p.cancelledAt!);
      entries.sort((a, b) => a.at.localeCompare(b.at));

      const paise = counted.reduce((t, p) => t + p.amountPaise, 0);
      const cancelledPaise = cancelled.reduce((t, p) => t + p.amountPaise, 0);
      return {
        from,
        to,
        totals: {
          count: counted.length,
          paise,
          cancelledCount: cancelled.length,
          cancelledPaise,
          netPaise: paise - cancelledPaise,
        },
        byDay: day.list('key'),
        byMode: mode.list(),
        byCollector: collector.list(),
        byClass: klass.list(),
        byHead: head.list(),
        entries,
      };
    },

    /**
     * Students owing on an installment that fell due more than `overdueDays` ago (default: the
     * late fine grace days, else 0), with the late fines owed or running on those installments.
     */
    async defaulters(who: Principal, q: DefaultersQuery): Promise<DefaultersReport> {
      const years = await listAcademicYears(ctx.db);
      const year = q.yearId ? years.find((y) => y.id === q.yearId) : years.find((y) => y.isCurrent);
      if (!year) throw errors.notFound('Academic year');
      const today = todayIst();
      const rule = await fineRule(ctx, ctx.db);
      const settings = await concessionRepo.settings(ctx.db);
      const graceDays =
        (settings?.lateFine as { graceDays?: number } | null | undefined)?.graceDays ?? 0;
      const overdueDays = q.overdueDays ?? graceDays;

      const roll = new Map((await yearRoll(ctx.db, year.id)).map((s) => [s.studentId, s]));
      const kinds = rule ? await finesRepo.approvedKindsOfYear(ctx.db, year.id) : new Map();
      const rows = new Map<string, DefaultersReport['data'][number]>();
      for (const d of await finesRepo.duesOfYear(ctx.db, year.id)) {
        const dueOn = ymd(d.dueOn);
        const late = daysBetween(dueOn, today);
        const owed = dueOutstanding(d);
        if (late <= overdueDays || owed <= 0) continue;
        const s = roll.get(d.studentId);
        if (!s || (q.classId && s.classId !== q.classId)) continue;
        const exempt = !rule || rule.exemptKinds.some((k) => kinds.get(d.studentId)?.has(k));
        const fine = d.fines.length
          ? fineOutstanding(d)
          : !exempt
            ? (wouldBeFine(d, rule!, today)?.net ?? 0)
            : 0;
        const row = rows.get(d.studentId) ?? {
          studentId: d.studentId,
          name: s.name,
          admissionNo: s.admissionNo,
          classLabel: s.classLabel,
          guardian: null,
          installments: [],
          overduePaise: 0,
          finePaise: 0,
          oldestDaysOverdue: 0,
          lastRemindedAt: null,
        };
        row.installments.push({
          name: d.name,
          dueOn,
          daysOverdue: late,
          outstandingPaise: owed,
        });
        row.overduePaise += owed;
        row.finePaise += fine;
        row.oldestDaysOverdue = Math.max(row.oldestDaysOverdue, late);
        rows.set(d.studentId, row);
      }
      const guardians = await primaryGuardians(ctx.db, [...rows.keys()]);
      const reminded = await remindersRepo.lastSent(ctx.db, [...rows.keys()]);
      const data = [...rows.values()]
        .map((r) => ({
          ...r,
          guardian: guardians.get(r.studentId) ?? null,
          lastRemindedAt: reminded.get(r.studentId)?.toISOString() ?? null,
        }))
        .sort(
          (a, b) =>
            b.overduePaise + b.finePaise - (a.overduePaise + a.finePaise) ||
            a.name.localeCompare(b.name),
        );
      return {
        year: { id: year.id, label: year.label },
        today,
        overdueDays,
        classes: (await listYearClasses(ctx.db, year.id)).map((c) => ({
          id: c.id,
          label: c.label,
        })),
        data,
        totals: {
          students: data.length,
          overduePaise: data.reduce((t, r) => t + r.overduePaise, 0),
          finePaise: data.reduce((t, r) => t + r.finePaise, 0),
        },
        parentViewOn: ctx.registry.flag(FEES_FLAGS.parentView),
        canRemind:
          ctx.registry.flag(FEES_FLAGS.parentView) &&
          scopeFor(who, FEES_PERMISSIONS.reminderSend) !== null,
      };
    },

    /**
     * The "Fees today" tile (slice 12): today's collection, overdue (by the defaulters list's
     * default), the next installment due soon, and what waits on the caller.
     */
    async dashboard(who: Principal): Promise<FeeDashboard> {
      const today = todayIst();
      const can = (p: string) => scopeFor(who, p) !== null;
      const year = (await listAcademicYears(ctx.db)).find((y) => y.isCurrent) ?? null;
      const day = await this.collection(today, today);
      const byMode = new Map<string, { count: number; paise: number }>();
      for (const e of day.entries)
        if (e.kind === 'receipt') {
          const m = byMode.get(e.mode) ?? { count: 0, paise: 0 };
          byMode.set(e.mode, { count: m.count + 1, paise: m.paise + e.amountPaise });
        }

      let overdue: FeeDashboard['overdue'] = { students: 0, paise: 0, overdueDays: 0 };
      let dueSoon: FeeDashboard['dueSoon'] = null;
      if (year) {
        const d = await this.defaulters(who, { yearId: year.id });
        overdue = {
          students: d.totals.students,
          paise: d.totals.overduePaise + d.totals.finePaise,
          overdueDays: d.overdueDays,
        };
        const until = new Date(`${today}T00:00:00Z`);
        until.setUTCDate(until.getUTCDate() + DASHBOARD_DUE_SOON_DAYS);
        const last = until.toISOString().slice(0, 10);
        const soon = new Map<string, NonNullable<FeeDashboard['dueSoon']>>();
        for (const due of await finesRepo.duesOfYear(ctx.db, year.id)) {
          const on = ymd(due.dueOn);
          const owed = dueOutstanding(due);
          if (on < today || on > last || owed <= 0) continue;
          const key = `${on}|${due.name}`;
          const x = soon.get(key) ?? {
            installment: due.name,
            dueOn: on,
            students: 0,
            outstandingPaise: 0,
          };
          soon.set(key, {
            ...x,
            students: x.students + 1,
            outstandingPaise: x.outstandingPaise + owed,
          });
        }
        dueSoon = [...soon.entries()].sort(([a], [b]) => a.localeCompare(b))[0]?.[1] ?? null;
      }

      const P = FEES_PERMISSIONS;
      return {
        today,
        year: year ? { id: year.id, label: year.label } : null,
        collected: {
          count: day.totals.count,
          netPaise: day.totals.netPaise,
          cancelledCount: day.totals.cancelledCount,
          byMode: [...byMode.entries()]
            .map(([mode, v]) => ({ mode: mode as PaymentMode, ...v }))
            .sort((a, b) => b.paise - a.paise),
        },
        overdue,
        dueSoon,
        attention: {
          chequesPending: can(P.paymentCollect) ? await dashboardRepo.chequesPending(ctx.db) : null,
          concessionsPending:
            can(P.concessionApprove) && year
              ? await dashboardRepo.concessionsPending(ctx.db, year.id)
              : null,
          adjustmentsPending: can(P.adjustmentApprove)
            ? await dashboardRepo.adjustmentsPending(ctx.db)
            : null,
          creditRefundsPending: can(P.adjustmentApprove)
            ? await dashboardRepo.creditRefunds(ctx.db, 'pending')
            : null,
          creditRefundsToPay: can(P.paymentCollect)
            ? await dashboardRepo.creditRefunds(ctx.db, 'approved')
            : null,
          cashDaysAwaiting: can(P.cashbookReopen)
            ? await dashboardRepo.cashDaysAwaiting(ctx.db)
            : null,
          refundsFailed: can(P.receiptCancel) ? await dashboardRepo.refundsFailed(ctx.db) : null,
          onlineToCheck: await dashboardRepo.onlineToCheck(ctx.db),
        },
      };
    },
  };
}
