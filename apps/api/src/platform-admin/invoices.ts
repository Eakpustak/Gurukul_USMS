import {
  financialYear,
  gstKind,
  invoiceAmounts,
  lastCountDate,
  type Invoice,
  type InvoiceLineInput,
} from '@usms/shared';
import type { PlatformContext } from '../platform/context.js';
import type { Db } from '../platform/db/index.js';
import { errors } from '../platform/errors/index.js';
import { tenant } from '../platform/tenant.js';
import { platformRepo } from './repo/platform.repo.js';

/** Days a school has to pay from the invoice date (ADR-026 (8)). */
export const GRACE_DAYS = 30;

type InvoiceRow = Awaited<ReturnType<Db['billingInvoice']['findMany']>>[number];

const istDay = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (isoDay: string) => new Date(`${isoDay}T00:00:00Z`);
const addDays = (isoDay: string, n: number) =>
  iso(new Date(asDate(isoDay).getTime() + n * 86_400_000));

const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

export function invoiceView(r: InvoiceRow): Invoice {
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
            orderBy: [{ issuedOn: 'desc' }, { seq: 'desc' }],
            take: 500,
          }),
          plansWithBlocks(db),
        ]);
        return {
          data: rows.map(invoiceView),
          blocked: plans
            .filter((x) => x.reason && (!schoolId || x.school.id === schoolId))
            .map((x) => ({ schoolId: x.school.id, schoolName: x.school.name, reason: x.reason! })),
        };
      }),
    get: (id: string) =>
      tenant.platform(async () => {
        const r = await db.billingInvoice.findUnique({ where: { id } });
        if (!r) throw errors.notFound('Invoice');
        return invoiceView(r);
      }),
  };
}
