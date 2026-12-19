import {
  PAYROLL_PERMISSIONS as P,
  payForMonth,
  todayIst,
  type MyPayslips,
  type PayHeadKind,
  type PayRun,
  type PayRunItem,
  type PayRunLine,
  type PayRunLineUpdate,
  type PayRunPay as PayRunPayInput,
  type PayRunView,
  type PayRunsListSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { getSchoolContact, schoolLogo } from '../../core-settings/index.js';
import { notify } from '../../core-notifications/index.js';
import { unpaidLeaveHalves } from '../../leave/index.js';
import { staffOfUser, staffUserIds } from '../../staff/index.js';
import { renderPayslips, type Payslip } from '../pdf/payslip.js';
import { payrollRepo as repo } from '../repo/payroll.repo.js';
import type { payrollService } from './payroll.service.js';

type RunRow = NonNullable<Awaited<ReturnType<typeof repo.runById>>>;
type LineRow = RunRow['lines'][number];

const monthDate = (m: string) => new Date(`${m}-01T00:00:00Z`);
const monthOf = (d: Date) => d.toISOString().slice(0, 7);
const daysIn = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y!, mo!, 0)).getUTCDate();
};
const lastDay = (m: string) => `${m}-${String(daysIn(m)).padStart(2, '0')}`;
const label = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const conflict = (reason: string, message: string) =>
  new AppError('CONFLICT', 409, message, { reason });

function lineView(l: LineRow, last4: Map<string, string>, names: Map<string, string>): PayRunLine {
  return {
    id: l.id,
    staff: {
      id: l.staffId,
      name: l.staffName,
      designation: l.designation,
      employeeCode: l.employeeCode,
    },
    daysInMonth: l.daysInMonth,
    unpaidHalves: l.unpaidHalves,
    items: l.items as PayRunItem[],
    grossPaise: l.grossPaise,
    lwpPaise: l.lwpPaise,
    earnedPaise: l.earnedPaise,
    pfWagesPaise: l.pfWagesPaise,
    pfPaise: l.pfPaise,
    pfEmployerPaise: l.pfEmployerPaise,
    esiPaise: l.esiPaise,
    esiEmployerPaise: l.esiEmployerPaise,
    ptPaise: l.ptPaise,
    ptTyped: l.ptTyped,
    tdsPaise: l.tdsPaise,
    deductionsPaise: l.deductionsPaise,
    netPaise: l.netPaise,
    note: l.note,
    paid: l.paidMode
      ? {
          mode: l.paidMode as 'bank' | 'cash' | 'cheque',
          ref: l.paidRef,
          paidOn: l.paidOn!.toISOString().slice(0, 10),
          by: l.paidBy ? (names.get(l.paidBy) ?? null) : null,
        }
      : null,
    bankLast4: last4.get(l.staffId) ?? null,
  };
}

function totalsOf(lines: LineRow[]) {
  const sum = (f: (l: LineRow) => number) => lines.reduce((n, l) => n + f(l), 0);
  return {
    staff: lines.length,
    grossPaise: sum((l) => l.grossPaise),
    lwpPaise: sum((l) => l.lwpPaise),
    earnedPaise: sum((l) => l.earnedPaise),
    deductionsPaise: sum((l) => l.deductionsPaise),
    netPaise: sum((l) => l.netPaise),
    pfPaise: sum((l) => l.pfPaise),
    esiPaise: sum((l) => l.esiPaise),
    ptPaise: sum((l) => l.ptPaise),
    tdsPaise: sum((l) => l.tdsPaise),
    employerPaise: sum((l) => l.pfEmployerPaise + l.esiEmployerPaise),
  };
}

/**
 * The monthly run (payroll slice 3, payroll.md §13 (3)–(4), (11)–(15)): the accountant prepares a
 * month from salaries and leave without pay, types TDS (and PT where the month differs); the
 * principal approves and the month is locked; staff get payslips.
 */
export function runsService(ctx: PlatformContext, payroll: ReturnType<typeof payrollService>) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('payroll.changed', {});

  /** Every line worked out for a month; typed TDS / PT / notes kept by staff member. */
  async function workOut(
    month: string,
    keep: Map<string, { tdsPaise: number; ptPaise: number | null; note: string | null }>,
  ) {
    const { staff, cards, views, statutory } = await payroll.forMonth(month);
    const unpaid = ctx.registry.isEnabled('leave')
      ? await unpaidLeaveHalves(db, `${month}-01`, lastDay(month))
      : new Map<string, number>();
    const daysInMonth = daysIn(month);
    const lines = staff.flatMap((x) => {
      const s = views.get(x.id);
      if (!s) return [];
      const k = keep.get(x.id);
      const pay = payForMonth(
        {
          lines: s.lines.map((l) => ({
            headId: l.headId,
            name: l.name,
            kind: l.kind as PayHeadKind,
            valuePaise: l.valuePaise,
          })),
        },
        statutory,
        { pf: s.pf, esi: s.esi, pt: s.pt },
        {
          daysInMonth,
          unpaidHalves: unpaid.get(x.id) ?? 0,
          tdsPaise: k?.tdsPaise ?? 0,
          ptPaise: k?.ptPaise ?? null,
        },
      );
      return [
        {
          staffId: x.id,
          salaryId: s.id,
          staffName: x.name,
          designation: x.designation,
          employeeCode: cards.get(x.id)?.employeeCode ?? '',
          daysInMonth,
          unpaidHalves: Math.min(unpaid.get(x.id) ?? 0, daysInMonth * 2),
          items: pay.items,
          grossPaise: pay.grossPaise,
          lwpPaise: pay.lwpPaise,
          earnedPaise: pay.earnedPaise,
          pfWagesPaise: pay.pfWagesPaise,
          pfPaise: pay.pfPaise,
          pfEmployerPaise: pay.pfEmployerPaise,
          esiPaise: pay.esiPaise,
          esiEmployerPaise: pay.esiEmployerPaise,
          ptPaise: pay.ptPaise,
          ptTyped: pay.ptTyped,
          tdsPaise: pay.tdsPaise,
          deductionsPaise: pay.deductionsPaise,
          netPaise: pay.netPaise,
          note: k?.note ?? null,
        },
      ];
    });
    const noSalary = staff.filter((x) => !views.has(x.id)).map((x) => ({ id: x.id, name: x.name }));
    return { lines, noSalary, withSalary: new Set(lines.map((l) => l.staffId)), staff };
  }

  async function linesOf(r: RunRow) {
    const [accounts, names] = await Promise.all([
      repo.bankAccounts(
        db,
        r.lines.map((l) => l.staffId),
      ),
      repo.userNames(
        db,
        r.lines.flatMap((l) => (l.paidBy ? [l.paidBy] : [])),
      ),
    ]);
    const last4 = new Map(accounts.map((a) => [a.staffId, a.accountLast4]));
    return r.lines.map((l) => lineView(l, last4, names));
  }

  async function runView(r: RunRow): Promise<PayRun> {
    const month = monthOf(r.month);
    const { withSalary, noSalary, staff } = await workOut(month, new Map());
    const on = new Set(r.lines.map((l) => l.staffId));
    const names = await repo.userNames(
      db,
      [r.preparedBy, r.approvedBy].filter((x): x is string => !!x),
    );
    const who = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    return {
      id: r.id,
      month,
      status: r.status as PayRun['status'],
      totals: totalsOf(r.lines),
      preparedBy: who(r.preparedBy),
      preparedAt: r.preparedAt.toISOString(),
      approvedBy: who(r.approvedBy),
      approvedAt: r.approvedAt?.toISOString() ?? null,
      reopenReason: r.reopenReason,
      missing:
        r.status === 'draft'
          ? staff
              .filter((x) => withSalary.has(x.id) && !on.has(x.id))
              .map((x) => ({ id: x.id, name: x.name }))
          : [],
      noSalary,
    };
  }

  const draftOf = async (id: string) => {
    const r = await repo.runById(db, id);
    if (!r) throw errors.notFound('Payroll month');
    if (r.status !== 'draft')
      throw conflict('locked', 'This month is approved: the principal reopens it to change it.');
    return r;
  };

  async function slips(r: RunRow, lines: LineRow[]): Promise<Buffer> {
    const [school, logo] = await Promise.all([
      getSchoolContact(db, ctx.config.SCHOOL_NAME),
      schoolLogo(ctx),
    ]);
    const month = monthOf(r.month);
    return renderPayslips(
      lines.map((l): Payslip => ({
        school: { name: school.name, address: school.address, phone: school.phone },
        logo,
        monthLabel: label(month),
        staff: { name: l.staffName, designation: l.designation, employeeCode: l.employeeCode },
        daysInMonth: l.daysInMonth,
        unpaidHalves: l.unpaidHalves,
        items: l.items as PayRunItem[],
        grossPaise: l.grossPaise,
        lwpPaise: l.lwpPaise,
        earnedPaise: l.earnedPaise,
        pfPaise: l.pfPaise,
        esiPaise: l.esiPaise,
        ptPaise: l.ptPaise,
        tdsPaise: l.tdsPaise,
        deductionsPaise: l.deductionsPaise,
        netPaise: l.netPaise,
        pfEmployerPaise: l.pfEmployerPaise,
        esiEmployerPaise: l.esiEmployerPaise,
        approvedOn: r.approvedAt
          ? r.approvedAt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })
          : null,
      })),
    );
  }

  return {
    async list(): Promise<z.infer<typeof PayRunsListSchema>> {
      const rows = await repo.runs(db);
      return {
        data: rows.map((r) => ({
          id: r.id,
          month: monthOf(r.month),
          status: r.status as PayRun['status'],
          totals: totalsOf(r.lines),
          approvedAt: r.approvedAt?.toISOString() ?? null,
        })),
      };
    },

    async month(who: Principal, month: string): Promise<PayRunView> {
      const r = await repo.runOf(db, monthDate(month));
      return {
        month,
        run: r ? await runView(r) : null,
        lines: r ? await linesOf(r) : [],
        canPrepare: who.permissions.has(P.runPrepare),
        canApprove: who.permissions.has(P.runApprove),
        canPay: who.permissions.has(P.runPay),
      };
    },

    /** Starts a month, or works a draft out again (salaries, leave and settings as they are now). */
    async prepare(who: Principal, month: string, meta: AuditRequestMeta) {
      await db.$transaction(async (tx) => {
        await repo.lock(tx);
        let r = await repo.runOf(tx, monthDate(month));
        if (r && r.status !== 'draft')
          throw conflict(
            'locked',
            'This month is approved: the principal reopens it to change it.',
          );
        const keep = new Map(
          (r?.lines ?? []).map((l) => [
            l.staffId,
            { tdsPaise: l.tdsPaise, ptPaise: l.ptTyped ? l.ptPaise : null, note: l.note },
          ]),
        );
        const { lines } = await workOut(month, keep);
        if (!lines.length)
          throw conflict(
            'no_salaries',
            'Nobody has a salary for this month yet: set salaries first.',
          );
        if (!r)
          r = {
            ...(await repo.createRun(tx, { month: monthDate(month), preparedBy: meta.actorId })),
            lines: [],
          };
        else await repo.updateRun(tx, r.id, { preparedBy: meta.actorId, preparedAt: new Date() });
        await repo.replaceRunLines(tx, r.id, lines);
        await ctx.audit.record(tx, meta, {
          action: r.lines.length ? 'payroll.run.refresh' : 'payroll.run.prepare',
          entity: 'pay_run',
          entityId: r.id,
          before: r.lines.length
            ? { netPaise: totalsOf(r.lines).netPaise, staff: r.lines.length }
            : null,
          after: {
            month,
            staff: lines.length,
            netPaise: lines.reduce((n, l) => n + l.netPaise, 0),
          },
        });
      });
      changed();
      return this.month(who, month);
    },

    /** TDS, a month's own PT and a note for one person, while a draft. */
    async updateLine(who: Principal, lineId: string, b: PayRunLineUpdate, meta: AuditRequestMeta) {
      const l = await repo.runLine(db, lineId);
      if (!l) throw errors.notFound('Payroll line');
      await draftOf(l.runId);
      const items = l.items as PayRunItem[];
      const fixedDed = items
        .filter((i) => i.kind === 'deduction')
        .reduce((n, i) => n + i.paidPaise, 0);
      const ptPaise = b.ptPaise ?? (await this.slabPt(l));
      const deductionsPaise = fixedDed + l.pfPaise + l.esiPaise + ptPaise + b.tdsPaise;
      const netPaise = l.earnedPaise - deductionsPaise;
      if (netPaise < 0)
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'Deductions can’t be more than what is earned.',
          {
            errors: [{ path: 'tdsPaise', message: 'Deductions can’t be more than what is earned' }],
          },
        );
      await db.$transaction(async (tx) => {
        await repo.updateRunLine(tx, lineId, {
          tdsPaise: b.tdsPaise,
          ptPaise,
          ptTyped: b.ptPaise != null,
          note: b.note ?? null,
          deductionsPaise,
          netPaise,
        });
        await ctx.audit.record(tx, meta, {
          action: 'payroll.run.line.update',
          entity: 'pay_run_line',
          entityId: lineId,
          before: { tdsPaise: l.tdsPaise, ptPaise: l.ptPaise, netPaise: l.netPaise },
          after: { tdsPaise: b.tdsPaise, ptPaise, netPaise },
        });
      });
      changed();
      return this.month(who, monthOf(l.run.month));
    },

    /** PT from the slabs for a line's earned pay (when a typed PT is cleared). */
    async slabPt(l: LineRow) {
      const { statutory, views } = await payroll.forMonth(
        monthOf((await repo.runById(db, l.runId))!.month),
      );
      const s = views.get(l.staffId);
      if (!statutory.pt.on || (s && !s.pt)) return 0;
      const slab = [...statutory.pt.slabs]
        .sort((a, b) => b.fromPaise - a.fromPaise)
        .find((x) => l.earnedPaise >= x.fromPaise);
      return slab?.amountPaise ?? 0;
    },

    /** The principal approves: the month is locked and staff are told their payslip is ready. */
    async approve(who: Principal, id: string, meta: AuditRequestMeta) {
      const r = await draftOf(id);
      if (!r.lines.length) throw conflict('empty', 'There is nobody on this month.');
      const month = monthOf(r.month);
      await db.$transaction(async (tx) => {
        await repo.updateRun(tx, id, {
          status: 'approved',
          approvedBy: meta.actorId,
          approvedAt: new Date(),
        });
        const users = await staffUserIds(
          tx,
          r.lines.map((l) => l.staffId),
        );
        await notify(tx, {
          userIds: [...users.values()],
          type: 'payroll.payslip.ready',
          title: `Payslip for ${label(month)} is ready`,
          body: 'Open My payslips to see or download it.',
          link: '/payroll/my',
          data: { runId: id },
          dedupeKey: `payroll.payslip:${id}`,
        });
        await ctx.audit.record(tx, meta, {
          action: 'payroll.run.approve',
          entity: 'pay_run',
          entityId: id,
          after: { month, ...totalsOf(r.lines) },
        });
      });
      changed();
      return this.month(who, month);
    },

    /** The principal reopens an approved (not yet paid) month, with a reason. */
    async reopen(who: Principal, id: string, reason: string, meta: AuditRequestMeta) {
      const r = await repo.runById(db, id);
      if (!r) throw errors.notFound('Payroll month');
      if (r.status === 'approved' && r.lines.some((l) => l.paidMode))
        throw conflict('paid', 'Some of this month is paid already, so it can’t be reopened.');
      if (r.status !== 'approved')
        throw conflict(
          r.status === 'paid' ? 'paid' : 'not_approved',
          r.status === 'paid'
            ? 'This month is paid and can’t be reopened.'
            : 'This month is not approved.',
        );
      await db.$transaction(async (tx) => {
        await repo.updateRun(tx, id, {
          status: 'draft',
          approvedBy: null,
          approvedAt: null,
          reopenReason: reason,
        });
        await ctx.audit.record(tx, meta, {
          action: 'payroll.run.reopen',
          entity: 'pay_run',
          entityId: id,
          before: { status: 'approved' },
          after: { status: 'draft', reason },
        });
      });
      changed();
      return this.month(who, monthOf(r.month));
    },

    /** Payslips of a month (all, or one person), once approved. */
    async payslipsPdf(id: string, staffId?: string) {
      const r = await repo.runById(db, id);
      if (!r) throw errors.notFound('Payroll month');
      if (r.status === 'draft')
        throw conflict('not_approved', 'Payslips are ready once the principal approves the month.');
      const lines = staffId ? r.lines.filter((l) => l.staffId === staffId) : r.lines;
      if (!lines.length) throw errors.notFound('Payslip');
      const month = monthOf(r.month);
      return {
        pdf: await slips(r, lines),
        fileName: staffId ? `payslip-${month}-${lines[0]!.staffName}.pdf` : `payslips-${month}.pdf`,
      };
    },

    // ---------- own payslips ----------
    async mine(who: Principal): Promise<MyPayslips> {
      const me = await staffOfUser(db, who.userId);
      if (!me) return { staff: null, data: [] };
      const rows = await repo.myLines(db, me.id);
      return {
        staff: { id: me.id, name: me.name },
        data: rows.map((l) => ({
          runId: l.runId,
          month: monthOf(l.run.month),
          earnedPaise: l.earnedPaise,
          deductionsPaise: l.deductionsPaise,
          netPaise: l.netPaise,
        })),
      };
    },

    async myPdf(who: Principal, runId: string) {
      const me = await staffOfUser(db, who.userId);
      if (!me) throw errors.notFound('Payslip');
      const r = await repo.runById(db, runId);
      if (!r || r.status === 'draft') throw errors.notFound('Payslip');
      const lines = r.lines.filter((l) => l.staffId === me.id);
      if (!lines.length) throw errors.notFound('Payslip');
      return { pdf: await slips(r, lines), fileName: `payslip-${monthOf(r.month)}.pdf` };
    },

    // ---------- paying (slice 4) ----------

    /**
     * The bank transfer file of an approved month: unpaid people with bank details (§13 (17)).
     * Opens sealed account numbers, so every download is audited (without them).
     */
    async bankFile(id: string, meta: AuditRequestMeta) {
      const r = await repo.runById(db, id);
      if (!r) throw errors.notFound('Payroll month');
      if (r.status !== 'approved')
        throw conflict(
          r.status === 'draft' ? 'not_approved' : 'paid',
          r.status === 'draft'
            ? 'The bank file is ready once the principal approves the month.'
            : 'Everyone in this month is paid.',
        );
      const unpaid = r.lines.filter((l) => !l.paidMode && l.netPaise > 0);
      const accounts = new Map(
        (
          await repo.bankAccounts(
            db,
            unpaid.map((l) => l.staffId),
          )
        ).map((a) => [a.staffId, a]),
      );
      const rows = unpaid.flatMap((l) => {
        const a = accounts.get(l.staffId);
        return a ? [{ l, a }] : [];
      });
      if (!rows.length) throw conflict('no_accounts', 'Nobody unpaid here has bank details yet.');
      const month = monthOf(r.month);
      const cell = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
      const csv = [
        ['Beneficiary name', 'Account number', 'IFSC', 'Amount', 'Narration', 'Employee code'],
        ...rows.map(({ l, a }) => [
          a.holderName,
          ctx.secrets.open(a.accountSealed, tenant.requireSchoolId()),
          a.ifsc,
          (l.netPaise / 100).toFixed(2),
          `Salary ${label(month)}`,
          l.employeeCode,
        ]),
      ]
        .map((row) => row.map((x) => cell(String(x))).join(','))
        .join('\r\n');
      await db.$transaction((tx) =>
        ctx.audit.record(tx, meta, {
          action: 'payroll.run.bank_file',
          entity: 'pay_run',
          entityId: id,
          after: {
            month,
            people: rows.length,
            totalPaise: rows.reduce((n, x) => n + x.l.netPaise, 0),
          },
        }),
      );
      return { csv: `${csv}\r\n`, fileName: `salary-${month}-bank.csv` };
    },

    /** Marks people of an approved month paid; once everyone is, the month is Paid (§13 (18)). */
    async pay(who: Principal, id: string, b: PayRunPayInput, meta: AuditRequestMeta) {
      const r = await repo.runById(db, id);
      if (!r) throw errors.notFound('Payroll month');
      if (r.status !== 'approved')
        throw conflict(
          r.status === 'draft' ? 'not_approved' : 'paid',
          r.status === 'draft'
            ? 'The principal approves the month before anyone is paid.'
            : 'Everyone in this month is paid.',
        );
      const month = monthOf(r.month);
      if (b.paidOn > todayIst())
        throw new AppError('VALIDATION_ERROR', 400, 'Paid on can’t be in the future.', {
          errors: [{ path: 'paidOn', message: 'Can’t be in the future' }],
        });
      const byId = new Map(r.lines.map((l) => [l.id, l]));
      b.lines.forEach((x, i) => {
        const l = byId.get(x.lineId);
        if (!l)
          throw new AppError('VALIDATION_ERROR', 400, 'That person is not in this month.', {
            errors: [{ path: `lines.${i}.lineId`, message: 'Not in this month' }],
          });
        if (l.paidMode) throw conflict('already_paid', `${l.staffName} is marked paid already.`);
      });
      if (new Set(b.lines.map((x) => x.lineId)).size !== b.lines.length)
        throw new AppError('VALIDATION_ERROR', 400, 'Each person once.', {
          errors: [{ path: 'lines', message: 'Each person once' }],
        });
      await db.$transaction(async (tx) => {
        await repo.lock(tx);
        for (const x of b.lines)
          await repo.updateRunLine(tx, x.lineId, {
            paidMode: x.mode,
            paidRef: x.mode === 'cash' ? null : x.ref!.trim(),
            paidOn: new Date(`${b.paidOn}T00:00:00Z`),
            paidBy: meta.actorId,
          });
        const left = await repo.unpaidCount(tx, id);
        if (!left) await repo.updateRun(tx, id, { status: 'paid' });
        await ctx.audit.record(tx, meta, {
          action: 'payroll.run.pay',
          entity: 'pay_run',
          entityId: id,
          after: {
            month,
            paidOn: b.paidOn,
            people: b.lines.length,
            byMode: Object.fromEntries(
              (['bank', 'cash', 'cheque'] as const).map((m) => [
                m,
                b.lines.filter((x) => x.mode === m).length,
              ]),
            ),
            totalPaise: b.lines.reduce((n, x) => n + byId.get(x.lineId)!.netPaise, 0),
            monthPaid: !left,
          },
        });
      });
      changed();
      return this.month(who, month);
    },
  };
}
