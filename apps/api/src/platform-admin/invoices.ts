import {
  financialYear,
  formatPaise,
  gstKind,
  invoiceAmounts,
  lastCountDate,
  monthLabel,
  usageInvoiceAmounts,
  type BillingPayment,
  type BillingPaymentClearSchema,
  type BillingPaymentCreateSchema,
  type InvoiceExtendSchema,
  type Invoice,
  type InvoiceBalance,
  type InvoiceLineInput,
  type UsageLineInput,
} from '@usms/shared';
import type { z } from 'zod';
import type { PlatformContext } from '../platform/context.js';
import type { Db, Prisma } from '../platform/db/index.js';
import { AppError, errors } from '../platform/errors/index.js';
import type { OperatorPrincipal } from './service.js';
import { tenant } from '../platform/tenant.js';
import { billingChanged } from './billing-changed.js';
import { platformRepo } from './repo/platform.repo.js';

/** Days a school has to pay from the invoice date (ADR-026 (8)). */
export const GRACE_DAYS = 30;

type InvoiceRow = Awaited<ReturnType<Db['billingInvoice']['findMany']>>[number];
type PaymentRow = Awaited<ReturnType<Db['billingPayment']['findMany']>>[number];
type Where = { ip: string | null };

/** ADR-026 (10): only cleared, not-void payments count; uncleared cheques are shown as pending. */
export function balanceOf(totalPaise: number, payments: readonly PaymentRow[]): InvoiceBalance {
  const live = payments.filter((p) => p.status === 'active');
  const cleared = live.filter((p) => p.clearedOn);
  const paidPaise = cleared.reduce((s, p) => s + p.amountPaise + p.tdsPaise, 0);
  const balancePaise = totalPaise - paidPaise;
  return {
    status: balancePaise <= 0 ? 'paid' : paidPaise > 0 ? 'part' : 'unpaid',
    paidPaise,
    tdsPaise: cleared.reduce((s, p) => s + p.tdsPaise, 0),
    pendingPaise: live
      .filter((p) => !p.clearedOn)
      .reduce((s, p) => s + p.amountPaise + p.tdsPaise, 0),
    balancePaise,
  };
}

function paymentView(p: PaymentRow, names: Map<string, string>): BillingPayment {
  return {
    id: p.id,
    invoiceId: p.invoiceId,
    mode: p.mode as BillingPayment['mode'],
    receivedOn: iso(p.receivedOn),
    amountPaise: p.amountPaise,
    tdsPaise: p.tdsPaise,
    reference: p.reference,
    bankName: p.bankName,
    instrumentDate: p.instrumentDate ? iso(p.instrumentDate) : null,
    clearedOn: p.clearedOn ? iso(p.clearedOn) : null,
    note: p.note,
    status: p.status as BillingPayment['status'],
    voidReason: p.voidReason,
    voidedAt: p.voidedAt?.toISOString() ?? null,
    recordedBy: p.recordedBy ? (names.get(p.recordedBy) ?? null) : null,
    createdAt: p.createdAt.toISOString(),
  };
}

const istDay = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (isoDay: string) => new Date(`${isoDay}T00:00:00Z`);
const addDays = (isoDay: string, n: number) =>
  iso(new Date(asDate(isoDay).getTime() + n * 86_400_000));

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, 'Check the highlighted fields.', {
    errors: [{ path, message }],
  });

const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

type ExtensionRow = Awaited<ReturnType<Db['billingExtension']['findMany']>>[number];

/** Extensions newest first, as every read includes them. */
const WITH_STATE = {
  payments: true,
  extensions: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 },
} satisfies Prisma.BillingInvoiceInclude;

export function invoiceView(
  r: InvoiceRow & { payments?: PaymentRow[]; extensions?: ExtensionRow[] },
  now = new Date(),
): Invoice {
  const balance = balanceOf(r.totalPaise, r.payments ?? []);
  const extension = r.extensions?.[0];
  const payBy = iso(extension?.payBy ?? r.dueOn);
  return {
    id: r.id,
    number: r.number,
    schoolId: r.schoolId,
    schoolName: r.schoolName,
    kind: r.kind as Invoice['kind'],
    issuedOn: iso(r.issuedOn),
    countDate: iso(r.countDate),
    dueOn: iso(r.dueOn),
    payBy,
    overdue: balance.balancePaise > 0 && istDay(now) > payBy,
    extension: extension
      ? { reason: extension.reason, createdAt: extension.createdAt.toISOString() }
      : null,
    students: r.students,
    supplier: r.supplier as Invoice['supplier'],
    billTo: r.billTo as Invoice['billTo'],
    sac: r.sac,
    gstRateBp: r.gstRateBp,
    lines: r.lines as Invoice['lines'],
    taxablePaise: r.taxablePaise,
    cgstPaise: r.cgstPaise,
    sgstPaise: r.sgstPaise,
    igstPaise: r.igstPaise,
    roundOffPaise: r.roundOffPaise,
    totalPaise: r.totalPaise,
    balance,
    createdAt: r.createdAt.toISOString(),
  };
}

type InvoiceData = Omit<
  Parameters<Db['billingInvoice']['create']>[0]['data'],
  'number' | 'financialYear' | 'seq'
>;
type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

/**
 * Creates an invoice with the next number of the financial year of `issuedOn`, one numberer at a
 * time across instances (advisory lock), so numbers have no gaps or repeats. Yearly and messaging
 * invoices share the series (communication.md §13 (20)).
 */
async function createNumbered(tx: Tx, prefix: string, issuedOn: string, data: InvoiceData) {
  const fy = financialYear(issuedOn);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('platform_billing_invoice_no'))`;
  const last = await tx.billingInvoice.aggregate({
    where: { financialYear: fy },
    _max: { seq: true },
  });
  const seq = (last._max.seq ?? 0) + 1;
  return tx.billingInvoice.create({
    data: {
      ...data,
      number: `${prefix}/${fy}/${String(seq).padStart(4, '0')}`,
      financialYear: fy,
      seq,
    },
  });
}

const supplierOf = (s: NonNullable<Awaited<ReturnType<Db['billingSettings']['findUnique']>>>) => ({
  legalName: s.legalName,
  gstin: s.gstin,
  stateCode: s.stateCode,
  address: s.address,
  email: s.email,
});

/**
 * Plans and why each can't be invoiced yet, if it can't: no invoice details, or no bill-to.
 * Schools being deleted are never invoiced.
 */
async function plansWithBlocks(db: Db) {
  const [settings, plans, schools] = await Promise.all([
    db.billingSettings.findUnique({ where: { id: 1 } }),
    db.billingPlan.findMany({ include: { package: true, addons: { include: { product: true } } } }),
    platformRepo.schools(db),
  ]);
  const byId = new Map(schools.map((s) => [s.id, s]));
  return {
    settings,
    plans: plans.flatMap((p) => {
      const school = byId.get(p.schoolId);
      if (!school || school.deleteAfter) return [];
      const reason = !settings
        ? 'Invoice details aren’t set up (Billing → Invoice details)'
        : !p.billToName || !p.billToAddress || !p.billToState
          ? 'The plan has no bill-to: open its billing plan and save it'
          : null;
      return [{ plan: p, school, reason }];
    }),
  };
}

/**
 * Raises every invoice that is due (ADR-026 (7)): for each plan, the latest count date on or
 * before today (IST), if it falls on or after the day billing starts and has no invoice yet.
 * The count is the school's current students right now, so on the count date it is that day's
 * count; if the server missed the day, the invoice is raised at the next run with that day's
 * count and date. Idempotent and safe on many instances: one invoice per school and count date
 * (unique key), numbers taken under a lock. Returns the invoices raised.
 */
export async function raiseDueInvoices(ctx: PlatformContext, now = new Date()) {
  const db = ctx.db;
  return tenant.platform(async () => {
    const today = istDay(now);
    const { settings, plans } = await plansWithBlocks(db);
    if (!settings) return [];
    const due = [];
    for (const x of plans) {
      if (x.reason) continue;
      const countDate = lastCountDate(today, x.plan.countMonth, x.plan.countDay);
      if (countDate < iso(x.plan.billingStartsOn)) continue;
      const exists = await db.billingInvoice.findUnique({
        where: {
          schoolId_kind_countDate: {
            schoolId: x.school.id,
            kind: 'yearly',
            countDate: asDate(countDate),
          },
        },
        select: { id: true },
      });
      if (!exists) due.push({ ...x, countDate });
    }
    if (!due.length) return [];

    const counts = await platformRepo.counts(db);
    const raised: Invoice[] = [];
    for (const { plan, school, countDate } of due) {
      const students = counts.get(school.id)?.students ?? 0;
      const lines: InvoiceLineInput[] = [
        { name: plan.package.name, kind: 'package', unitPaise: plan.packagePricePaise },
        ...[...plan.addons]
          .sort((a, b) => a.product.name.localeCompare(b.product.name))
          .map((a) => ({ name: a.product.name, kind: 'addon' as const, unitPaise: a.pricePaise })),
      ];
      const billTo = {
        name: plan.billToName!,
        address: plan.billToAddress!,
        stateCode: plan.billToState!,
        gstin: plan.billToGstin,
      };
      const money = invoiceAmounts(
        lines,
        students,
        settings.gstRateBp,
        gstKind(settings.stateCode, billTo.stateCode),
      );
      try {
        const row = await db.$transaction((tx) =>
          createNumbered(tx, settings.invoicePrefix, today, {
            kind: 'yearly',
            schoolId: school.id,
            schoolSlug: school.slug,
            schoolName: school.name,
            countDate: asDate(countDate),
            issuedOn: asDate(today),
            dueOn: asDate(addDays(today, GRACE_DAYS)),
            students,
            supplier: supplierOf(settings),
            billTo,
            sac: settings.sac,
            gstRateBp: settings.gstRateBp,
            lines: money.items.map(({ name, kind, unitPaise, amountPaise }) => ({
              name,
              kind,
              unitPaise,
              amountPaise,
            })),
            taxablePaise: money.taxablePaise,
            cgstPaise: money.cgstPaise,
            sgstPaise: money.sgstPaise,
            igstPaise: money.igstPaise,
            roundOffPaise: money.roundOffPaise,
            totalPaise: money.totalPaise,
          }),
        );
        await platformRepo.audit(db, {
          operatorId: null,
          action: 'platform.billing.invoice.raise',
          schoolId: school.id,
          detail: { number: row.number, students, totalPaise: row.totalPaise },
          ip: null,
        });
        raised.push(invoiceView(row));
      } catch (e) {
        if (isUniqueViolation(e)) continue; // another instance raised it first
        throw e;
      }
    }
    return raised;
  });
}

/** First day of the IST month `n` months before the one containing `isoDay`. */
const monthStart = (isoDay: string, back: number) => {
  const y = Number(isoDay.slice(0, 4));
  const m = Number(isoDay.slice(5, 7)) - 1 - back;
  const d = new Date(Date.UTC(y, m, 1));
  return iso(d);
};

/**
 * Messaging usage still to invoice: billed messages with a price whose sent units aren't all on
 * an invoice yet, and per school why it can't be invoiced, if it can't. Schools being deleted or
 * erased are never invoiced.
 */
async function usageWithBlocks(db: Db, upTo?: string) {
  const [settings, rows, plans, schools] = await Promise.all([
    db.billingSettings.findUnique({ where: { id: 1 } }),
    db.messagingUsage.findMany({
      where: {
        mode: 'billed',
        unitPrice: { gt: 0 },
        units: { gt: db.messagingUsage.fields.invoicedUnits },
        ...(upTo ? { month: { lte: asDate(upTo) } } : {}),
      },
      orderBy: [{ month: 'asc' }, { channel: 'desc' }, { unitPrice: 'asc' }],
    }),
    db.billingPlan.findMany({
      select: {
        schoolId: true,
        billToName: true,
        billToAddress: true,
        billToState: true,
        billToGstin: true,
      },
    }),
    platformRepo.schools(db),
  ]);
  const planOf = new Map(plans.map((p) => [p.schoolId, p]));
  const byId = new Map(schools.map((s) => [s.id, s]));
  const pending = new Map<string, typeof rows>();
  for (const r of rows) pending.set(r.schoolId, [...(pending.get(r.schoolId) ?? []), r]);
  return {
    settings,
    schools: [...pending].flatMap(([schoolId, usage]) => {
      const school = byId.get(schoolId);
      if (!school || school.deleteAfter) return [];
      const plan = planOf.get(schoolId);
      const reason = !settings
        ? 'Invoice details aren’t set up (Billing → Invoice details)'
        : !settings.messagingSac
          ? 'No SAC for messaging yet (Billing → Invoice details)'
          : !plan?.billToName || !plan.billToAddress || !plan.billToState
            ? 'Messages to invoice but no bill-to: give the school a billing plan with a bill-to'
            : null;
      return [{ school, plan, usage, reason }];
    }),
  };
}

/**
 * Raises the monthly messaging usage invoices that are due (communication.md §13 (26)–(30)).
 * From the 2nd of each month (IST) the month before is billed, so a send on the last day has
 * settled. Each school's invoice for that month holds every billed SMS part and email not on an
 * invoice yet, from that month or before (a failed send sent again later, or months the server
 * missed), one line per month, channel and price. Nothing is raised for a school with nothing to
 * pay. Idempotent and safe on many instances: one invoice per school and month (unique key), the
 * usage marked invoiced in the same transaction. Returns the invoices raised.
 */
export async function raiseUsageInvoices(ctx: PlatformContext, now = new Date()) {
  const db = ctx.db;
  return tenant.platform(async () => {
    const today = istDay(now);
    const period = monthStart(today, Number(today.slice(8, 10)) >= 2 ? 1 : 2);
    const { settings, schools } = await usageWithBlocks(db, period);
    if (!settings?.messagingSac) return [];
    const sac = settings.messagingSac;
    const raised: Invoice[] = [];
    for (const { school, plan, usage, reason } of schools) {
      if (reason || !plan) continue;
      const exists = await db.billingInvoice.findUnique({
        where: {
          schoolId_kind_countDate: {
            schoolId: school.id,
            kind: 'messaging',
            countDate: asDate(period),
          },
        },
        select: { id: true },
      });
      if (exists) continue; // what's left waits for next month's invoice
      const lines: UsageLineInput[] = [];
      for (const r of usage) {
        const month = iso(r.month);
        const channel = r.channel as 'sms' | 'email';
        const name = `${channel === 'sms' ? 'SMS, per part' : 'Email'} · ${monthLabel(month)}`;
        const line = lines.find((l) => l.name === name && l.unitPaise === r.unitPrice);
        const qty = r.units - r.invoicedUnits;
        if (line) line.quantity += qty;
        else lines.push({ name, kind: channel, quantity: qty, unitPaise: r.unitPrice });
      }
      const billTo = {
        name: plan.billToName!,
        address: plan.billToAddress!,
        stateCode: plan.billToState!,
        gstin: plan.billToGstin,
      };
      const money = usageInvoiceAmounts(
        lines,
        settings.gstRateBp,
        gstKind(settings.stateCode, billTo.stateCode),
      );
      if (money.taxablePaise <= 0) continue;
      try {
        const row = await db.$transaction(async (tx) => {
          const inv = await createNumbered(tx, settings.invoicePrefix, today, {
            kind: 'messaging',
            schoolId: school.id,
            schoolSlug: school.slug,
            schoolName: school.name,
            countDate: asDate(period),
            issuedOn: asDate(today),
            dueOn: asDate(addDays(today, GRACE_DAYS)),
            students: 0,
            supplier: supplierOf(settings),
            billTo,
            sac,
            gstRateBp: settings.gstRateBp,
            lines: money.items.map(({ name, kind, quantity, unitPaise, amountPaise }) => ({
              name,
              kind,
              quantity,
              unitPaise,
              amountPaise,
            })),
            taxablePaise: money.taxablePaise,
            cgstPaise: money.cgstPaise,
            sgstPaise: money.sgstPaise,
            igstPaise: money.igstPaise,
            roundOffPaise: money.roundOffPaise,
            totalPaise: money.totalPaise,
          });
          // Exactly the units read are now invoiced; any sent meanwhile stay for next month.
          for (const r of usage)
            await tx.messagingUsage.update({
              where: { messageId: r.messageId },
              data: { invoicedUnits: r.units },
            });
          return inv;
        });
        await platformRepo.audit(db, {
          operatorId: null,
          action: 'platform.billing.invoice.raise',
          schoolId: school.id,
          detail: {
            number: row.number,
            kind: 'messaging',
            month: period.slice(0, 7),
            totalPaise: row.totalPaise,
          },
          ip: null,
        });
        raised.push(invoiceView(row));
      } catch (e) {
        if (isUniqueViolation(e)) continue; // another instance raised it first
        throw e;
      }
    }
    return raised;
  });
}

/** Console reads: the invoice list (newest first), one invoice, and plans that can't be invoiced. */
export function invoiceService(ctx: PlatformContext) {
  const db = ctx.db;
  return {
    list: (schoolId?: string) =>
      tenant.platform(async () => {
        const [rows, { plans }, usage] = await Promise.all([
          db.billingInvoice.findMany({
            where: schoolId ? { schoolId } : {},
            include: WITH_STATE,
            orderBy: [{ issuedOn: 'desc' }, { seq: 'desc' }],
            take: 500,
          }),
          plansWithBlocks(db),
          usageWithBlocks(db),
        ]);
        const blocked =
          (kind: Invoice['kind']) =>
          (x: (typeof plans)[number] | (typeof usage.schools)[number]) =>
            x.reason && (!schoolId || x.school.id === schoolId)
              ? [{ schoolId: x.school.id, schoolName: x.school.name, kind, reason: x.reason }]
              : [];
        return {
          data: rows.map((r) => invoiceView(r)),
          blocked: [
            ...plans.flatMap(blocked('yearly')),
            ...usage.schools.flatMap(blocked('messaging')),
          ],
        };
      }),
    get: (id: string) =>
      tenant.platform(async () => {
        const r = await db.billingInvoice.findUnique({
          where: { id },
          include: WITH_STATE,
        });
        if (!r) throw errors.notFound('Invoice');
        return invoiceView(r);
      }),

    /**
     * Gives an invoice a later last day to pay (ADR-026 (16)), or its due date back. Every date
     * is kept with its reason; the newest is in force and opens or closes the modules at once.
     */
    extend: (
      who: OperatorPrincipal,
      id: string,
      body: z.output<typeof InvoiceExtendSchema>,
      w: Where,
    ) =>
      tenant.platform(async () => {
        const r = await db.billingInvoice.findUnique({ where: { id }, include: WITH_STATE });
        if (!r) throw errors.notFound('Invoice');
        const before = invoiceView(r);
        if (before.balance.balancePaise <= 0) throw errors.conflict('This invoice is paid.');
        if (body.payBy < before.dueOn || body.payBy > addDays(before.dueOn, 365))
          throw invalid('payBy', 'From the due date up to a year after it');
        if (body.payBy === before.payBy) throw invalid('payBy', 'That is already the last day');
        await db.billingExtension.create({
          data: {
            invoiceId: id,
            payBy: asDate(body.payBy),
            reason: body.reason,
            createdBy: who.operatorId,
          },
        });
        await platformRepo.audit(db, {
          operatorId: who.operatorId,
          action: 'platform.billing.invoice.extend',
          schoolId: r.schoolId,
          detail: {
            invoice: r.number,
            from: before.payBy,
            to: body.payBy,
            reason: body.reason,
          },
          ip: w.ip,
        });
        await billingChanged(ctx, r.schoolId);
        return invoiceView(
          await db.billingInvoice.findUniqueOrThrow({ where: { id }, include: WITH_STATE }),
        );
      }),

    payments: (invoiceId: string) => tenant.platform(() => paymentsOf(invoiceId)),

    /**
     * Records a payment (ADR-026 (9)–(11)). Received + TDS may not take the invoice past its
     * total, counting cheques not cleared yet, so two cheques can't overpay it between them.
     * Bank and UPI payments count at once; a cheque when it is cleared.
     */
    record: (
      who: OperatorPrincipal,
      invoiceId: string,
      body: z.output<typeof BillingPaymentCreateSchema>,
      now: Date,
      w: Where,
    ) =>
      tenant.platform(async () => {
        if (body.receivedOn > istDay(now)) throw invalid('receivedOn', 'Not a day in the future');
        if (body.instrumentDate && body.instrumentDate > addDays(istDay(now), 90))
          throw invalid('instrumentDate', 'More than 3 months ahead');
        const payment = await db.$transaction(async (tx) => {
          // Locks the invoice: payments to it are recorded one at a time.
          const locked = await tx.$queryRaw<Array<{ total_paise: number }>>`
            SELECT total_paise FROM platform_billing_invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`;
          if (!locked.length) throw errors.notFound('Invoice');
          const live = await tx.billingPayment.findMany({ where: { invoiceId, status: 'active' } });
          const owed =
            locked[0]!.total_paise - live.reduce((s, p) => s + p.amountPaise + p.tdsPaise, 0);
          if (body.amountPaise + body.tdsPaise > owed)
            throw invalid(
              'amountPaise',
              owed <= 0
                ? 'Nothing is owed on this invoice (counting cheques not cleared yet)'
                : `More than is owed: at most ${formatPaise(owed)} with TDS, counting cheques not cleared yet`,
            );
          return tx.billingPayment.create({
            data: {
              invoiceId,
              mode: body.mode,
              receivedOn: asDate(body.receivedOn),
              amountPaise: body.amountPaise,
              tdsPaise: body.tdsPaise,
              reference: body.reference,
              bankName: body.bankName,
              instrumentDate: body.instrumentDate ? asDate(body.instrumentDate) : null,
              clearedOn: body.mode === 'cheque' ? null : asDate(body.receivedOn),
              note: body.note,
              recordedBy: who.operatorId,
            },
          });
        });
        await auditPayment(who, 'platform.billing.payment.record', payment, w);
        return paymentsOf(invoiceId);
      }),

    clear: (
      who: OperatorPrincipal,
      id: string,
      body: z.output<typeof BillingPaymentClearSchema>,
      now: Date,
      w: Where,
    ) =>
      tenant.platform(async () => {
        const p = await db.billingPayment.findUnique({ where: { id } });
        if (!p) throw errors.notFound('Payment');
        if (p.status !== 'active' || p.mode !== 'cheque' || p.clearedOn)
          throw errors.conflict('Only a cheque that hasn’t cleared can be marked cleared.');
        if (body.clearedOn < iso(p.receivedOn) || body.clearedOn > istDay(now))
          throw invalid('clearedOn', 'Between the day it was received and today');
        const after = await db.billingPayment.update({
          where: { id },
          data: { clearedOn: asDate(body.clearedOn) },
        });
        await auditPayment(who, 'platform.billing.payment.clear', after, w);
        return paymentsOf(p.invoiceId);
      }),

    void: (who: OperatorPrincipal, id: string, reason: string, w: Where) =>
      tenant.platform(async () => {
        const p = await db.billingPayment.findUnique({ where: { id } });
        if (!p) throw errors.notFound('Payment');
        if (p.status === 'void') throw errors.conflict('This payment is already void.');
        const after = await db.billingPayment.update({
          where: { id },
          data: {
            status: 'void',
            voidReason: reason,
            voidedAt: new Date(),
            voidedBy: who.operatorId,
          },
        });
        await auditPayment(who, 'platform.billing.payment.void', after, w, { reason });
        return paymentsOf(p.invoiceId);
      }),
  };

  async function paymentsOf(invoiceId: string) {
    const inv = await db.billingInvoice.findUnique({
      where: { id: invoiceId },
      include: { payments: { orderBy: [{ receivedOn: 'desc' }, { createdAt: 'desc' }] } },
    });
    if (!inv) throw errors.notFound('Invoice');
    const names = new Map(
      (
        await platformRepo.operatorNames(db, [
          ...new Set(inv.payments.flatMap((p) => (p.recordedBy ? [p.recordedBy] : []))),
        ])
      ).map((o) => [o.id, o.name]),
    );
    return {
      balance: balanceOf(inv.totalPaise, inv.payments),
      data: inv.payments.map((p) => paymentView(p, names)),
    };
  }

  async function auditPayment(
    who: OperatorPrincipal,
    action: string,
    p: PaymentRow,
    w: Where,
    extra: object = {},
  ) {
    const inv = await db.billingInvoice.findUniqueOrThrow({
      where: { id: p.invoiceId },
      select: { number: true, schoolId: true },
    });
    await platformRepo.audit(db, {
      operatorId: who.operatorId,
      action,
      schoolId: inv.schoolId,
      detail: {
        invoice: inv.number,
        mode: p.mode,
        amountPaise: p.amountPaise,
        tdsPaise: p.tdsPaise,
        reference: p.reference,
        clearedOn: p.clearedOn ? iso(p.clearedOn) : null,
        ...extra,
      } as never,
      ip: w.ip,
    });
    await billingChanged(ctx, inv.schoolId);
  }
}
