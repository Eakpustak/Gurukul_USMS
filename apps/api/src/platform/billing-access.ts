import { todayIst, type BillingNotice } from '@usms/shared';
import type { Db } from './db/index.js';
import type { Manifest } from './context.js';
import type { ModuleRegistry } from './registry/registry.js';
import { tenant } from './tenant.js';

/** An invoice with money still owed, and the last day to pay it. */
interface OpenInvoice {
  number: string;
  kind: 'yearly' | 'messaging';
  payBy: string;
  balancePaise: number;
}
interface SchoolBilling {
  open: OpenInvoice[];
  /** Modules that become view only once a yearly invoice is overdue. */
  paidModules: Set<string>;
}

/** Days before the last day to pay that the school's admins start seeing the notice. */
export const NOTICE_DAYS = 7;

/**
 * What unpaid invoices do inside a school (ADR-026 (8), (13)–(17)): after the last day to pay,
 * the modules the school pays for are view only, and an unpaid messaging invoice stops new
 * messages billed on EakPustak's account. Kept in memory like the module registry, because every
 * write asks. Reloaded at boot, on every scheduler tick and when billing changes in the console;
 * the day is compared on each question, so a date passing needs no reload.
 */
export class BillingAccess {
  private schools = new Map<string, SchoolBilling>();

  constructor(
    private readonly db: Db,
    private readonly registry: ModuleRegistry,
  ) {}

  /** Safety modules (attendance, health, visitors, hostel) and core are never view only. */
  private canBeReadOnly(m: Manifest | undefined): boolean {
    return Boolean(m && !m.locked && !m.staysWritable);
  }

  async reload(): Promise<void> {
    const [rows, plans] = await tenant.platform(() =>
      Promise.all([
        // Only cleared, not-void payments count (ADR-026 (10)); the newest extension is in force.
        this.db.$queryRaw<
          Array<{
            school_id: string;
            number: string;
            kind: 'yearly' | 'messaging';
            pay_by: string;
            balance: number;
          }>
        >`
          SELECT i.school_id, i.number, i.kind,
                 to_char(COALESCE(x.pay_by, i.due_on), 'YYYY-MM-DD') AS pay_by,
                 (i.total_paise - COALESCE(p.paid, 0))::int AS balance
          FROM platform_billing_invoices i
          LEFT JOIN LATERAL (
            SELECT SUM(amount_paise + tds_paise) AS paid FROM platform_billing_payments
            WHERE invoice_id = i.id AND status = 'active' AND cleared_on IS NOT NULL
          ) p ON true
          LEFT JOIN LATERAL (
            SELECT pay_by FROM platform_billing_extensions
            WHERE invoice_id = i.id ORDER BY created_at DESC, id DESC LIMIT 1
          ) x ON true
          WHERE i.total_paise > COALESCE(p.paid, 0)
          ORDER BY pay_by, i.number`,
        this.db.billingPlan.findMany({
          include: { package: true, addons: { include: { product: true } } },
        }),
      ]),
    );
    const next = new Map<string, SchoolBilling>();
    const of = (id: string) => {
      if (!next.has(id)) next.set(id, { open: [], paidModules: new Set() });
      return next.get(id)!;
    };
    for (const r of rows)
      of(r.school_id).open.push({
        number: r.number,
        kind: r.kind,
        payBy: r.pay_by,
        balancePaise: r.balance,
      });
    for (const p of plans) {
      const s = next.get(p.schoolId);
      if (!s) continue;
      const paid = [
        ...(p.packagePricePaise > 0 ? p.package.modules : []),
        ...p.addons.flatMap((a) => (a.pricePaise > 0 ? a.product.modules : [])),
      ];
      const free = new Set(p.freeModules);
      for (const key of paid)
        if (!free.has(key) && this.canBeReadOnly(this.registry.get(key))) s.paidModules.add(key);
    }
    this.schools = next;
  }

  private current(): SchoolBilling | undefined {
    const id = tenant.schoolId();
    return id ? this.schools.get(id) : undefined;
  }

  private overdue(s: SchoolBilling | undefined, kind: OpenInvoice['kind'], today: string) {
    return Boolean(s?.open.some((i) => i.kind === kind && today > i.payBy));
  }

  /** Is this module view only for the current school right now? */
  isReadOnly(moduleKey: string, now = new Date()): boolean {
    const s = this.current();
    return Boolean(s?.paidModules.has(moduleKey)) && this.overdue(s, 'yearly', todayIst(now));
  }

  /** Are new messages billed on EakPustak's account stopped for the current school? */
  billedMessagesStopped(now = new Date()): boolean {
    const s = this.current();
    return Boolean(s) && this.overdue(s, 'messaging', todayIst(now));
  }

  /** For the school's admins: invoices overdue or within a week of their last day. */
  notice(now = new Date()): BillingNotice | null {
    const s = this.current();
    if (!s) return null;
    const today = todayIst(now);
    const soon = todayIst(new Date(now.getTime() + NOTICE_DAYS * 86_400_000));
    const invoices = s.open
      .filter((i) => i.payBy <= soon)
      .map((i) => ({ ...i, overdue: today > i.payBy }));
    return invoices.length ? { invoices } : null;
  }
}
