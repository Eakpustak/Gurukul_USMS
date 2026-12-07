import {
  financialYear,
  formatPaise,
  gstKind,
  invoiceAmounts,
  lastCountDate,
  type BillingPayment,
  type BillingPaymentClearSchema,
  type BillingPaymentCreateSchema,
  type Invoice,
  type InvoiceBalance,
  type InvoiceLineInput,
} from '@usms/shared';
import type { z } from 'zod';
import type { PlatformContext } from '../platform/context.js';
import type { Db } from '../platform/db/index.js';
import { AppError, errors } from '../platform/errors/index.js';
import type { OperatorPrincipal } from './service.js';
import { tenant } from '../platform/tenant.js';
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

export function invoiceView(r: InvoiceRow, payments: readonly PaymentRow[] = []): Invoice {
  return {
    id: r.id,
    number: r.number,
    schoolId: r.schoolId,
    schoolName: r.schoolName,
    issuedOn: iso(r.issuedOn),
    countDate: iso(r.countDate),
    dueOn: iso(r.dueOn),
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
    balance: balanceOf(r.totalPaise, payments),
    createdAt: r.createdAt.toISOString(),
  };
}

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
        where: { schoolId_countDate: { schoolId: x.school.id, countDate: asDate(countDate) } },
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
      const fy = financialYear(today);
      try {
        const row = await db.$transaction(async (tx) => {
          // One numberer at a time across instances, so numbers have no gaps or repeats.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('platform_billing_invoice_no'))`;
          const last = await tx.billingInvoice.aggregate({
            where: { financialYear: fy },
            _max: { seq: true },
          });
          const seq = (last._max.seq ?? 0) + 1;
          return tx.billingInvoice.create({
            data: {
              number: `${settings.invoicePrefix}/${fy}/${String(seq).padStart(4, '0')}`,
              financialYear: fy,
              seq,
              schoolId: school.id,
              schoolSlug: school.slug,
              schoolName: school.name,
              countDate: asDate(countDate),
              issuedOn: asDate(today),
              dueOn: asDate(addDays(today, GRACE_DAYS)),
              students,
              supplier: {
                legalName: settings.legalName,
                gstin: settings.gstin,
                stateCode: settings.stateCode,
                address: settings.address,
                email: settings.email,
              },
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
            },
          });
        });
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

/** Console reads: the invoice list (newest first), one invoice, and plans that can't be invoiced. */
export function invoiceService(ctx: PlatformContext) {
  const db = ctx.db;
  return {
    list: (schoolId?: string) =>
      tenant.platform(async () => {
        const [rows, { plans }] = await Promise.all([
          db.billingInvoice.findMany({
            where: schoolId ? { schoolId } : {},
            include: { payments: true },
            orderBy: [{ issuedOn: 'desc' }, { seq: 'desc' }],
            take: 500,
          }),
          plansWithBlocks(db),
        ]);
        return {
          data: rows.map((r) => invoiceView(r, r.payments)),
          blocked: plans
            .filter((x) => x.reason && (!schoolId || x.school.id === schoolId))
            .map((x) => ({ schoolId: x.school.id, schoolName: x.school.name, reason: x.reason! })),
        };
      }),
    get: (id: string) =>
      tenant.platform(async () => {
        const r = await db.billingInvoice.findUnique({
          where: { id },
          include: { payments: true },
        });
        if (!r) throw errors.notFound('Invoice');
        return invoiceView(r, r.payments);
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
  }
}
