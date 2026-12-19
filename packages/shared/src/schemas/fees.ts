import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

export const FEES_PERMISSIONS = {
  /** See fee heads and class fee structures. */
  structureRead: 'fees:structure:read',
  /** Add and change fee heads and class fee structures. */
  structureWrite: 'fees:structure:write',
  /** See concessions and a student's fees after concessions. */
  concessionRead: 'fees:concession:read',
  /** Add concessions and cancel them. */
  concessionWrite: 'fees:concession:write',
  /** Approve or decline concessions; set the school's concession rules. */
  concessionApprove: 'fees:concession:approve',
  /** See raised dues and a student's fee ledger. */
  duesRead: 'fees:dues:read',
  /** Raise an installment's dues for students. */
  duesRaise: 'fees:dues:raise',
  /** Take payments at the counter; clear or mark cheques bounced. */
  paymentCollect: 'fees:payment:collect',
  /** Cancel an issued receipt (with a reason). */
  receiptCancel: 'fees:receipt:cancel',
  /** See every collector's day book. */
  cashbookRead: 'fees:cashbook:read',
  /** Close your own day: count the cash; record handovers and bank deposits. */
  cashbookClose: 'fees:cashbook:close',
  /** Approve a close with a cash difference; reopen a closed day (reason required). */
  cashbookReopen: 'fees:cashbook:reopen',
  /** Waive all or part of a student's late fine (reason required). */
  fineWaive: 'fees:fine:waive',
  /** A parent's view of their own children's fees and receipts (scope own-children). */
  childRead: 'fees:child:read',
  /** Collection reports and the defaulters list. */
  reportRead: 'fees:report:read',
  /** Send fee reminders to parents (from the defaulters list). */
  reminderSend: 'fees:reminder:send',
  /** Ask for a one-off charge, a reduction of a raised due or a credit refund (reason required). */
  adjustmentWrite: 'fees:adjustment:write',
  /** Approve or decline charges, reductions and credit refunds (not your own). */
  adjustmentApprove: 'fees:adjustment:approve',
  /** See the bank reconciliation: statements, matches, what is unmatched (slice 17). */
  reconciliationRead: 'fees:reconciliation:read',
  /** Upload bank statements; match, unmatch and explain lines and receipts. */
  reconciliationResolve: 'fees:reconciliation:resolve',
  /** Parents: pay their own children's fees online (scope own-children). */
  childPay: 'fees:child:pay',
  /** Set the school's payment gateway, its keys and the online convenience fee. */
  gatewayManage: 'fees:gateway:manage',
} as const;

export const FEES_FLAGS = {
  /** Charge late fines by the school's rule (Installments → Late fine). */
  lateFine: 'fees.late_fine',
  /** Parents see their children's dues and receipts in the app. */
  parentView: 'fees.parent_view',
  /** Parents pay fees online through the school's payment gateway (needs `fees.parent_view`). */
  onlinePayments: 'fees.online_payments',
} as const;

/**
 * How often a head is charged in an academic year. `once` = only when a child joins
 * (admission fee); `annual` = once every year. Dues and due dates come in a later slice.
 */
export const FEE_FREQUENCIES = ['once', 'annual', 'half_yearly', 'quarterly', 'monthly'] as const;
export type FeeFrequency = (typeof FEE_FREQUENCIES)[number];
export const FEE_FREQUENCY_LABEL: Record<FeeFrequency, string> = {
  once: 'One time (on joining)',
  annual: 'Every year',
  half_yearly: 'Every half-year',
  quarterly: 'Every quarter',
  monthly: 'Every month',
};
/** Charges per academic year, for the yearly total a structure shows. */
export const FEE_PERIODS_PER_YEAR: Record<FeeFrequency, number> = {
  once: 1,
  annual: 1,
  half_yearly: 2,
  quarterly: 4,
  monthly: 12,
};

/** Largest amount for one head per charge: ₹10,00,000. */
export const FEE_AMOUNT_MAX_PAISE = 100_000_000;
/** Most heads a school may have (active or not). */
export const FEE_HEADS_MAX = 50;

/** Yearly total of a class's structure: each amount × the head's charges per year. */
export function yearlyPaise(
  items: ReadonlyArray<{ headId: string; amountPaise: number }>,
  heads: ReadonlyArray<{ id: string; frequency: FeeFrequency }>,
): number {
  const freq = new Map(heads.map((h) => [h.id, h.frequency]));
  return items.reduce((sum, i) => {
    const f = freq.get(i.headId);
    return f ? sum + i.amountPaise * FEE_PERIODS_PER_YEAR[f] : sum;
  }, 0);
}

const HeadName = z
  .string()
  .trim()
  .min(2, 'At least 2 characters')
  .max(60, 'Up to 60 characters')
  .transform((s) => s.replace(/\s+/g, ' '));

/**
 * Where a head's amount comes from: class structures, or Transport (each rider's monthly fare,
 * month by month; transport.md §13 (10)–(14)). A transport head is monthly; one per school.
 */
export const FEE_HEAD_SOURCES = ['structure', 'transport', 'hostel'] as const;
export type FeeHeadSource = (typeof FEE_HEAD_SOURCES)[number];

export const FeeHeadInputSchema = z
  .object({
    name: HeadName,
    frequency: z.enum(FEE_FREQUENCIES),
    /** Given back when the child leaves (caution money, security deposit). */
    refundable: z.boolean().default(false),
    source: z.enum(FEE_HEAD_SOURCES).default('structure'),
  })
  .refine((h) => h.source === 'structure' || h.frequency === 'monthly', {
    path: ['frequency'],
    message: 'A transport or hostel head is charged monthly',
  });
export type FeeHeadInput = z.input<typeof FeeHeadInputSchema>;

export const FeeHeadPatchSchema = z
  .object({
    name: HeadName,
    frequency: z.enum(FEE_FREQUENCIES),
    refundable: z.boolean(),
    source: z.enum(FEE_HEAD_SOURCES),
    /** Archived heads can't be added to a structure; ones already there stay. */
    active: z.boolean(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to change');
export type FeeHeadPatch = z.input<typeof FeeHeadPatchSchema>;

export const FeeIdParamsSchema = z.object({ id: z.uuid() });
export const FeeClassParamsSchema = z.object({ classId: z.uuid() });

export const FeeHeadSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  frequency: z.enum(FEE_FREQUENCIES),
  refundable: z.boolean(),
  source: z.enum(FEE_HEAD_SOURCES),
  active: z.boolean(),
  /** Class structures (any year) that charge it. A head in use can't be deleted, only archived. */
  classCount: z.number().int(),
  updatedAt: z.string(),
});
export type FeeHead = z.infer<typeof FeeHeadSchema>;
export const FeeHeadListSchema = z.object({ data: z.array(FeeHeadSchema) });

export const FeeItemSchema = z.object({
  headId: z.uuid(),
  amountPaise: z
    .number()
    .int('Whole paise only')
    .min(1, 'More than ₹0')
    .max(FEE_AMOUNT_MAX_PAISE, 'Up to ₹10,00,000'),
});

/** Replace a class's structure: every head it charges, with the amount per charge. */
export const FeeClassPutSchema = z
  .object({ items: z.array(FeeItemSchema).max(FEE_HEADS_MAX) })
  .superRefine((b, c) => {
    const seen = new Set<string>();
    b.items.forEach((i, n) => {
      if (seen.has(i.headId))
        c.addIssue({ code: 'custom', path: ['items', n, 'headId'], message: 'Listed twice' });
      seen.add(i.headId);
    });
  });
export type FeeClassPut = z.input<typeof FeeClassPutSchema>;

export const FeeClassSchema = z.object({
  classId: z.uuid(),
  label: z.string(),
  /** Amount per charge, by head; heads not charged are left out. */
  items: z.array(FeeItemSchema),
  /** Sum of amount × charges per year. */
  yearlyPaise: z.number().int(),
  updatedAt: z.string().nullable(),
});
export type FeeClass = z.infer<typeof FeeClassSchema>;

export const FeeStructureQuerySchema = z.object({ yearId: z.uuid().optional() });

export const FeeStructureSchema = z.object({
  /** The year shown (default: the current one); null when the school has none yet. */
  year: z.object({ id: z.uuid(), label: z.string() }).nullable(),
  years: z.array(z.object({ id: z.uuid(), label: z.string(), isCurrent: z.boolean() })),
  /** Columns: active heads plus archived ones still charged this year, by name. */
  heads: z.array(FeeHeadSchema),
  /** Every class of the year in ladder order, with or without a structure. */
  classes: z.array(FeeClassSchema),
  canManage: z.boolean(),
});
export type FeeStructure = z.infer<typeof FeeStructureSchema>;

/* ------------------------------------------------------------ installments (slice 2) */

/** Most installments one academic year may have. */
export const FEE_INSTALLMENTS_MAX = 24;
/** A due date may fall up to this many days before the year starts (fees collected in advance). */
export const FEE_DUE_EARLY_DAYS = 92;

const InstallmentName = z
  .string()
  .trim()
  .min(1, 'Give it a name')
  .max(40, 'Up to 40 characters')
  .transform((s) => s.replace(/\s+/g, ' '));

export const FeeInstallmentInputSchema = z.object({
  yearId: z.uuid(),
  name: InstallmentName,
  dueOn: IsoDateSchema,
});
export type FeeInstallmentInput = z.input<typeof FeeInstallmentInputSchema>;

export const FeeInstallmentPatchSchema = z
  .object({ name: InstallmentName, dueOn: IsoDateSchema })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to change');
export type FeeInstallmentPatch = z.input<typeof FeeInstallmentPatchSchema>;

/** Quick setup: one installment per month, quarter, half-year or the whole year. */
export const FEE_PLAN_EVERY = ['month', 'quarter', 'half_year', 'year'] as const;
export type FeePlanEvery = (typeof FEE_PLAN_EVERY)[number];
export const FeeInstallmentQuickSchema = z.object({
  yearId: z.uuid(),
  every: z.enum(FEE_PLAN_EVERY),
  /** Day of the month each installment falls due (1–28, so every month has it). */
  dueDay: z.number().int().min(1).max(28),
});
export type FeeInstallmentQuick = z.input<typeof FeeInstallmentQuickSchema>;

export const FeeHeadParamsSchema = z.object({ headId: z.uuid() });

/** How many of a head's charges fall in one installment (e.g. 3 months of tuition in "Q1"). */
export const FeePlanLinkSchema = z.object({
  installmentId: z.uuid(),
  periods: z.number().int('Whole charges only').min(1, 'At least 1').max(12, 'Up to 12'),
});
export type FeePlanLink = z.infer<typeof FeePlanLinkSchema>;

/**
 * Replace one head's plan for a year. The charges must add up to the head's charges per year
 * (monthly 12, quarterly 4, half-yearly 2, once/yearly 1); an empty list takes it off the plan.
 */
export const FeeHeadPlanPutSchema = z
  .object({
    yearId: z.uuid(),
    installments: z.array(FeePlanLinkSchema).max(FEE_INSTALLMENTS_MAX),
  })
  .superRefine((b, c) => {
    const seen = new Set<string>();
    b.installments.forEach((i, n) => {
      if (seen.has(i.installmentId))
        c.addIssue({
          code: 'custom',
          path: ['installments', n, 'installmentId'],
          message: 'Listed twice',
        });
      seen.add(i.installmentId);
    });
  });
export type FeeHeadPlanPut = z.input<typeof FeeHeadPlanPutSchema>;

export const FeeInstallmentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  dueOn: IsoDateSchema,
  /** Heads with at least one charge in it. */
  headCount: z.number().int(),
  /** Students its dues have been raised for, and the total raised. */
  raisedCount: z.number().int(),
  raisedPaise: z.number().int(),
  updatedAt: z.string(),
});
export type FeeInstallment = z.infer<typeof FeeInstallmentSchema>;

export const FeePlanHeadSchema = FeeHeadSchema.extend({
  periodsPerYear: z.number().int(),
  /** Installments it falls in, by due date. */
  plan: z.array(FeePlanLinkSchema),
  /** Sum of `plan` periods. Planned = equals `periodsPerYear`; 0 = not planned yet. */
  plannedPeriods: z.number().int(),
});
export type FeePlanHead = z.infer<typeof FeePlanHeadSchema>;

export const FeeClassDuesSchema = z.object({
  classId: z.uuid(),
  label: z.string(),
  /** Amount due per installment, by due date (0 when nothing falls in it). */
  dues: z.array(z.object({ installmentId: z.uuid(), amountPaise: z.number().int() })),
  yearlyPaise: z.number().int(),
  /** Part of the yearly amount from heads whose plan isn't complete; not in any installment. */
  unplannedPaise: z.number().int(),
});
export type FeeClassDues = z.infer<typeof FeeClassDuesSchema>;

export const FeePlanSchema = z.object({
  year: z
    .object({ id: z.uuid(), label: z.string(), startDate: IsoDateSchema, endDate: IsoDateSchema })
    .nullable(),
  years: z.array(z.object({ id: z.uuid(), label: z.string(), isCurrent: z.boolean() })),
  /** The year's installments by due date, then name. */
  installments: z.array(FeeInstallmentSchema),
  /** Active heads plus archived ones charged or planned this year, by name. */
  heads: z.array(FeePlanHeadSchema),
  /** Every class of the year in ladder order. */
  classes: z.array(FeeClassDuesSchema),
  canManage: z.boolean(),
});
export type FeePlan = z.infer<typeof FeePlanSchema>;

/**
 * What a class owes per installment. A head's charges in an installment × its amount per charge,
 * so no amount is ever divided or rounded. A head whose plan doesn't add up to its charges per
 * year (not planned, or its frequency changed) goes to `unplannedPaise` as a whole.
 * Always: sum(dues) + unplannedPaise = yearly total.
 */
export function installmentDues(
  items: ReadonlyArray<{ headId: string; amountPaise: number }>,
  heads: ReadonlyArray<{ id: string; frequency: FeeFrequency }>,
  plan: ReadonlyArray<{ headId: string; installmentId: string; periods: number }>,
  installmentIds: ReadonlyArray<string>,
): { dues: Array<{ installmentId: string; amountPaise: number }>; unplannedPaise: number } {
  const freq = new Map(heads.map((h) => [h.id, h.frequency]));
  const known = new Set(installmentIds);
  const due = new Map(installmentIds.map((id) => [id, 0]));
  let unplanned = 0;
  for (const item of items) {
    const f = freq.get(item.headId);
    if (!f) continue;
    const links = plan.filter((p) => p.headId === item.headId && known.has(p.installmentId));
    const sum = links.reduce((s, l) => s + l.periods, 0);
    if (sum !== FEE_PERIODS_PER_YEAR[f]) {
      unplanned += item.amountPaise * FEE_PERIODS_PER_YEAR[f];
      continue;
    }
    for (const l of links)
      due.set(l.installmentId, due.get(l.installmentId)! + item.amountPaise * l.periods);
  }
  return {
    dues: installmentIds.map((id) => ({ installmentId: id, amountPaise: due.get(id)! })),
    unplannedPaise: unplanned,
  };
}

/** Spread `periods` charges over `count` installments as evenly as whole charges allow, earliest first. */
export function spreadPeriods(periods: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(periods / count);
  const rest = periods % count;
  return Array.from({ length: count }, (_, i) => base + (i < rest ? 1 : 0));
}

/* ------------------------------------------------------------ concessions (slice 3) */

export const CONCESSION_KINDS = ['sibling', 'staff_ward', 'rte', 'merit', 'other'] as const;
export type ConcessionKind = (typeof CONCESSION_KINDS)[number];
export const CONCESSION_KIND_LABEL: Record<ConcessionKind, string> = {
  sibling: 'Sibling',
  staff_ward: 'Staff ward',
  rte: 'RTE',
  merit: 'Merit',
  other: 'Other',
};

/** `percent`: value in basis points (1250 = 12.5 %). `flat`: value in paise off each charge. */
export const CONCESSION_MODES = ['percent', 'flat'] as const;
export type ConcessionMode = (typeof CONCESSION_MODES)[number];

export const CONCESSION_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type ConcessionStatus = (typeof CONCESSION_STATUSES)[number];

/** Several concessions on one head: add them up (% first, then ₹) or only the biggest applies. */
export const CONCESSION_STACKING = ['stack', 'biggest'] as const;
export type ConcessionStacking = (typeof CONCESSION_STACKING)[number];

/** 100 % in basis points. */
export const PERCENT_BP_MAX = 10_000;

/**
 * Typed percent → basis points, or null. "15" → 1500, "12.5" → 1250, "0.25" → 25.
 * More than 2 decimals, 0 or over 100 → null. String-based, so no float error.
 */
export function parsePercent(input: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(input.replace(/[%\s]/g, ''));
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return bp >= 1 && bp <= PERCENT_BP_MAX ? bp : null;
}

/** 1250 → "12.5%", 1500 → "15%". */
export function formatPercentBp(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const rest = bp % 100;
  return `${rest ? `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}` : whole}%`;
}

/** Amount off one charge for a % concession: rounded down to the paisa (never more than stated). */
export const percentOffPaise = (amountPaise: number, bp: number) =>
  Math.floor((amountPaise * bp) / PERCENT_BP_MAX);

/**
 * Amount off one charge of a head from the approved concessions on it (docs/modules/fees.md §13):
 * `stack` = every % on the full amount (each rounded down), then every flat ₹, capped at the
 * amount (never below ₹0); `biggest` = only the largest single concession.
 */
export function concessionOffPaise(
  amountPaise: number,
  concessions: ReadonlyArray<{ mode: ConcessionMode; value: number }>,
  stacking: ConcessionStacking,
): number {
  const each = concessions.map((c) =>
    c.mode === 'percent' ? percentOffPaise(amountPaise, c.value) : Math.min(c.value, amountPaise),
  );
  if (!each.length) return 0;
  if (stacking === 'biggest') return Math.max(...each);
  return Math.min(
    each.reduce((s, x) => s + x, 0),
    amountPaise,
  );
}

const ConcessionValue = z.number().int('Whole numbers only').min(1, 'More than 0');

export const FeeConcessionInputSchema = z
  .object({
    studentId: z.uuid(),
    yearId: z.uuid(),
    kind: z.enum(CONCESSION_KINDS),
    mode: z.enum(CONCESSION_MODES),
    /** Basis points for `percent` (1–10000), paise off each charge for `flat`. */
    value: ConcessionValue,
    headIds: z.array(z.uuid()).min(1, 'Choose at least one fee head').max(FEE_HEADS_MAX),
    reason: z
      .string()
      .trim()
      .min(3, 'At least 3 characters')
      .max(200, 'Up to 200 characters')
      .transform((x) => x.replace(/\s+/g, ' ')),
  })
  .superRefine((b, c) => {
    if (b.mode === 'percent' && b.value > PERCENT_BP_MAX)
      c.addIssue({ code: 'custom', path: ['value'], message: 'Up to 100%' });
    if (b.mode === 'flat' && b.value > FEE_AMOUNT_MAX_PAISE)
      c.addIssue({ code: 'custom', path: ['value'], message: 'Up to ₹10,00,000' });
    const seen = new Set<string>();
    b.headIds.forEach((id, n) => {
      if (seen.has(id))
        c.addIssue({ code: 'custom', path: ['headIds', n], message: 'Listed twice' });
      seen.add(id);
    });
  });
export type FeeConcessionInput = z.input<typeof FeeConcessionInputSchema>;

const Note = z
  .string()
  .trim()
  .max(200, 'Up to 200 characters')
  .transform((x) => (x ? x.replace(/\s+/g, ' ') : null))
  .nullable()
  .optional();

export const FeeConcessionDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: Note,
});
export type FeeConcessionDecision = z.input<typeof FeeConcessionDecisionSchema>;

export const FeeConcessionCancelSchema = z.object({ note: Note });
export type FeeConcessionCancel = z.input<typeof FeeConcessionCancelSchema>;

/** per_day: amount × days late; once: amount when late; per_month: amount × months started. */
export const LATE_FINE_KINDS = ['per_day', 'once', 'per_month'] as const;
export type LateFineKind = (typeof LATE_FINE_KINDS)[number];
export const LATE_FINE_KIND_LABEL: Record<LateFineKind, string> = {
  per_day: 'For every day late',
  once: 'Once, when late',
  per_month: 'For every month (or part month) late',
};

export const LateFineRuleSchema = z
  .object({
    kind: z.enum(LATE_FINE_KINDS),
    amountPaise: z
      .number()
      .int('Whole paise only')
      .min(1, 'More than ₹0')
      .max(10_000_000, 'Up to ₹1,00,000'),
    /** Days after the due date before any fine. */
    graceDays: z.number().int().min(0).max(90, 'Up to 90 days'),
    /** Most fine per installment; null = no cap. */
    capPaise: z.number().int().min(1).max(100_000_000).nullable(),
    /** Students with an approved concession of these kinds that year are never fined. */
    exemptKinds: z.array(z.enum(CONCESSION_KINDS)).max(CONCESSION_KINDS.length),
  })
  .refine((r) => r.capPaise === null || r.kind === 'once' || r.capPaise >= r.amountPaise, {
    path: ['capPaise'],
    message: 'The cap is less than one fine',
  });
export type LateFineRule = z.infer<typeof LateFineRuleSchema>;

/** Automatic reminders (daily, in-app): days before a due date, and every N days while overdue. */
export const ReminderScheduleSchema = z
  .object({
    beforeDays: z.number().int().min(1).max(30).nullable(),
    overdueEveryDays: z.number().int().min(7, 'At least 7 days').max(60).nullable(),
  })
  .refine((r) => r.beforeDays !== null || r.overdueEveryDays !== null, {
    message: 'Choose at least one, or turn automatic reminders off',
  });
export type ReminderSchedule = z.infer<typeof ReminderScheduleSchema>;

/** A family is reminded about a child at most once in this many days (fees.md §13). */
export const REMINDER_GAP_DAYS = 7;

export const FeeSettingsSchema = z.object({
  /** Concessions wait for the principal's approval before they apply. */
  concessionApproval: z.boolean(),
  concessionStacking: z.enum(CONCESSION_STACKING),
  /** The school's late fine rule; null = none set. Applies only with flag `fees.late_fine` on. */
  lateFine: LateFineRuleSchema.nullable(),
  /** Automatic reminders; null = off (sending by hand still works). Needs `fees.parent_view`. */
  reminders: ReminderScheduleSchema.nullable(),
});
export type FeeSettings = z.infer<typeof FeeSettingsSchema>;
/** What a PUT may send: the late fine rule is kept when left out. */
export const FeeSettingsPutSchema = FeeSettingsSchema.extend({
  lateFine: LateFineRuleSchema.nullable().optional(),
  reminders: ReminderScheduleSchema.nullable().optional(),
});
export type FeeSettingsPut = z.input<typeof FeeSettingsPutSchema>;
/** Default before a school chooses: approval needed, concessions stack, no late fine. */
export const FEE_SETTINGS_DEFAULT: FeeSettings = {
  concessionApproval: true,
  concessionStacking: 'stack',
  lateFine: null,
  reminders: null,
};

export const FeeConcessionSchema = z.object({
  id: z.uuid(),
  student: z.object({
    id: z.uuid(),
    name: z.string(),
    admissionNo: z.string(),
    /** Class and section in the concession's year, if placed. */
    classLabel: z.string().nullable(),
  }),
  yearId: z.uuid(),
  kind: z.enum(CONCESSION_KINDS),
  mode: z.enum(CONCESSION_MODES),
  value: z.number().int(),
  heads: z.array(z.object({ id: z.uuid(), name: z.string() })),
  reason: z.string(),
  status: z.enum(CONCESSION_STATUSES),
  /** What this concession alone takes off the student's year (before stacking rules). */
  yearlyOffPaise: z.number().int(),
  requestedBy: z.string().nullable(),
  requestedById: z.uuid().nullable(),
  requestedAt: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  cancelledBy: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancelNote: z.string().nullable(),
});
export type FeeConcession = z.infer<typeof FeeConcessionSchema>;

export const FeeConcessionQuerySchema = z.object({
  yearId: z.uuid().optional(),
  status: z.enum(CONCESSION_STATUSES).default('pending'),
  studentId: z.uuid().optional(),
});
export type FeeConcessionQuery = z.input<typeof FeeConcessionQuerySchema>;

export const FeeConcessionListSchema = z.object({
  year: z.object({ id: z.uuid(), label: z.string() }).nullable(),
  years: z.array(z.object({ id: z.uuid(), label: z.string(), isCurrent: z.boolean() })),
  settings: FeeSettingsSchema,
  /** Matching concessions, newest first (up to 500). */
  data: z.array(FeeConcessionSchema),
  counts: z.object({
    pending: z.number().int(),
    approved: z.number().int(),
    rejected: z.number().int(),
    cancelled: z.number().int(),
  }),
  canWrite: z.boolean(),
  canApprove: z.boolean(),
});
export type FeeConcessionList = z.infer<typeof FeeConcessionListSchema>;

export const FeeStudentParamsSchema = z.object({ studentId: z.uuid() });

/** One student's fees for a year after approved concessions. Amounts per charge and per year. */
export const FeeStudentSchema = z.object({
  student: z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string() }),
  year: z.object({ id: z.uuid(), label: z.string() }),
  /** The class the student is in that year; null = not placed (no fees). */
  class: z.object({ id: z.uuid(), label: z.string(), sectionName: z.string() }).nullable(),
  stacking: z.enum(CONCESSION_STACKING),
  heads: z.array(
    z.object({
      headId: z.uuid(),
      name: z.string(),
      frequency: z.enum(FEE_FREQUENCIES),
      periodsPerYear: z.number().int(),
      amountPaise: z.number().int(),
      offPaise: z.number().int(),
      netPaise: z.number().int(),
    }),
  ),
  grossYearlyPaise: z.number().int(),
  offYearlyPaise: z.number().int(),
  netYearlyPaise: z.number().int(),
  /** Every concession of the student in that year, newest first. Only approved ones apply. */
  concessions: z.array(FeeConcessionSchema),
});
export type FeeStudent = z.infer<typeof FeeStudentSchema>;

/**
 * A student's heads after concessions: per head, amount off one charge under the school's
 * stacking rule. Concessions passed in must be the approved ones.
 */
export function studentHeadsAfterConcessions(
  items: ReadonlyArray<{ headId: string; amountPaise: number }>,
  concessions: ReadonlyArray<{ mode: ConcessionMode; value: number; headIds: readonly string[] }>,
  stacking: ConcessionStacking,
): Array<{ headId: string; amountPaise: number; offPaise: number; netPaise: number }> {
  return items.map((i) => {
    const off = concessionOffPaise(
      i.amountPaise,
      concessions.filter((c) => c.headIds.includes(i.headId)),
      stacking,
    );
    return {
      headId: i.headId,
      amountPaise: i.amountPaise,
      offPaise: off,
      netPaise: i.amountPaise - off,
    };
  });
}

/* ------------------------------------------------------------ dues and ledger (slice 4) */

/** Why a student isn't charged when an installment's dues are raised. */
export const DUE_SKIP_REASONS = [
  'raised',
  'joined_after',
  'left',
  'nothing_due',
  'no_transport_fare',
  'no_hostel_fee',
] as const;
export type DueSkipReason = (typeof DUE_SKIP_REASONS)[number];
export const DUE_SKIP_LABEL: Record<DueSkipReason, string> = {
  raised: 'Already raised',
  joined_after: 'Joined after the due date',
  left: 'Left on or before the due date',
  nothing_due: 'Nothing due in this installment',
  no_transport_fare: 'Their transport stop or route has no fare yet',
  no_hostel_fee: 'Their hostel room type has no monthly fee yet',
};

export const FeeDueLineSchema = z.object({
  headId: z.uuid(),
  name: z.string(),
  /** Charges of the head in this installment. */
  periods: z.number().int(),
  /** Per charge, before and off (concessions). */
  amountPaise: z.number().int(),
  offPaise: z.number().int(),
  /** (amount − off) × periods. */
  totalPaise: z.number().int(),
});
export type FeeDueLine = z.infer<typeof FeeDueLineSchema>;

const DueStudent = z.object({
  studentId: z.uuid(),
  name: z.string(),
  admissionNo: z.string(),
  /** e.g. "Class 5 A". */
  classLabel: z.string(),
});

export const FeeRaisePreviewSchema = z.object({
  installment: z.object({ id: z.uuid(), name: z.string(), dueOn: IsoDateSchema, yearId: z.uuid() }),
  /** Students who will be charged now, by class then name. */
  toRaise: z.array(
    DueStudent.extend({ lines: z.array(FeeDueLineSchema), totalPaise: z.number().int() }),
  ),
  skipped: z.array(DueStudent.extend({ reason: z.enum(DUE_SKIP_REASONS) })),
  totalPaise: z.number().int(),
  /** Already raised for this installment, before this run. */
  raisedCount: z.number().int(),
  raisedPaise: z.number().int(),
  /**
   * Heads in this installment whose plan doesn't add up to their charges per year. Raising is
   * refused until they are fixed, so nobody is charged a partial plan.
   */
  blockedBy: z.array(z.object({ headId: z.uuid(), name: z.string() })),
});
export type FeeRaisePreview = z.infer<typeof FeeRaisePreviewSchema>;

export const FeeRaiseResultSchema = z.object({
  raised: z.number().int(),
  totalPaise: z.number().int(),
  skipped: z.number().int(),
});
export type FeeRaiseResult = z.infer<typeof FeeRaiseResultSchema>;

/** installment; charge (one-off, slice 13); carry (balance from the previous year, slice 14). */
/** … and refund (advance credit set aside to pay back, slice 15). */
export const DUE_KINDS = ['installment', 'charge', 'carry', 'refund', 'opening'] as const;
export type DueKind = (typeof DUE_KINDS)[number];

export const FEE_LEDGER_KINDS = [
  'due',
  'payment',
  'reversal',
  'fine',
  'waiver',
  'fine_void',
  'charge',
  'adjustment',
  'carry_out',
  'carry_in',
  'refund',
  'opening',
] as const;
export type FeeLedgerKind = (typeof FEE_LEDGER_KINDS)[number];

export const FeeStudentDuesSchema = z.object({
  student: z.object({ id: z.uuid(), name: z.string(), admissionNo: z.string() }),
  year: z.object({ id: z.uuid(), label: z.string() }),
  years: z.array(z.object({ id: z.uuid(), label: z.string(), isCurrent: z.boolean() })),
  /** Raised dues by due date. */
  dues: z.array(
    z.object({
      id: z.uuid(),
      /** installment, or a one-off charge (slice 13: no installment, no lines, never fined). */
      kind: z.enum(DUE_KINDS),
      /** The installment (id null for a charge) or the charge's own name and due date. */
      installment: z.object({ id: z.uuid().nullable(), name: z.string(), dueOn: IsoDateSchema }),
      classLabel: z.string(),
      lines: z.array(FeeDueLineSchema),
      /** As raised. What it asks for now = total − reduced. */
      totalPaise: z.number().int(),
      /** Approved reductions (slice 13). */
      reducedPaise: z.number().int(),
      /** Covered by paid receipts. */
      paidPaise: z.number().int(),
      outstandingPaise: z.number().int(),
      /** Late fine: none; running (shown, not charged yet); charged (on the ledger). */
      fine: z.object({
        status: z.enum(['none', 'running', 'charged']),
        /** Running: as of today after waivers. Charged: the amount charged. */
        paise: z.number().int(),
        daysLate: z.number().int(),
        /** Charged fine still to pay (after waivers and payments). */
        outstandingPaise: z.number().int(),
        /** Waived so far for this installment. */
        waivedPaise: z.number().int(),
        /** A waiver of the whole fine. */
        waivedAll: z.boolean(),
      }),
      raisedAt: z.string(),
      raisedBy: z.string().nullable(),
    }),
  ),
  /** Paid but not used against dues yet (advance credit). */
  creditPaise: z.number().int(),
  /** Cheques / transfers waiting to clear (not counted yet). */
  pendingPaise: z.number().int(),
  /** Owed if paid today: dues outstanding + charged fines outstanding + running fines. */
  owedTodayPaise: z.number().int(),
  canWaiveFine: z.boolean(),
  /** The year's ledger, oldest first, with the running balance (+ = owed by the student). */
  ledger: z.array(
    z.object({
      id: z.uuid(),
      at: z.string(),
      kind: z.enum(FEE_LEDGER_KINDS),
      description: z.string(),
      amountPaise: z.number().int(),
      balancePaise: z.number().int(),
    }),
  ),
  balancePaise: z.number().int(),
});
export type FeeStudentDues = z.infer<typeof FeeStudentDuesSchema>;

export interface DueStudentFacts {
  /** Admission date (YYYY-MM-DD). */
  admittedOn: string;
  /** Leaving date, if the student has left. */
  leftOn: string | null;
  /** Left the school (student or enrolment status), with or without a date. */
  left: boolean;
}

/**
 * Which of a year's installments a student owes (fees.md §13, slice 4): those due on or after
 * the admission date, and, for a student who left, only those due before the leaving date
 * (a leaver with no date owes none still to raise).
 */
export function owesInstallment(s: DueStudentFacts, dueOn: string): boolean {
  if (dueOn < s.admittedOn) return false;
  if (s.left) return s.leftOn !== null && dueOn < s.leftOn;
  return true;
}

/**
 * A student's dues lines for one installment, or why there are none. One-time heads (`once`)
 * are charged only to students admitted within the year (or up to `FEE_DUE_EARLY_DAYS` before
 * it starts); when the installment such a head is planned in falls before the student joined,
 * it is charged in the first installment they owe instead. Concessions (approved ones) are
 * taken off each charge under the school's stacking rule. Heads must be fully planned.
 */
export function dueLinesFor(input: {
  installmentId: string;
  /** Every installment of the year. */
  installments: ReadonlyArray<{ id: string; dueOn: string }>;
  year: { startDate: string; endDate: string };
  student: DueStudentFacts;
  /** The class's amount per charge for each head it charges. */
  items: ReadonlyArray<{ headId: string; amountPaise: number }>;
  heads: ReadonlyArray<{ id: string; name: string; frequency: FeeFrequency }>;
  plan: ReadonlyArray<{ headId: string; installmentId: string; periods: number }>;
  concessions: ReadonlyArray<{ mode: ConcessionMode; value: number; headIds: readonly string[] }>;
  stacking: ConcessionStacking;
}): { skip: Exclude<DueSkipReason, 'raised'> } | { lines: FeeDueLine[]; totalPaise: number } {
  const { student: s } = input;
  const target = input.installments.find((i) => i.id === input.installmentId);
  if (!target) throw new Error('dueLinesFor: unknown installment');
  if (target.dueOn < s.admittedOn) return { skip: 'joined_after' };
  if (!owesInstallment(s, target.dueOn)) return { skip: 'left' };

  const earliest = (() => {
    const d = new Date(`${input.year.startDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - FEE_DUE_EARLY_DAYS);
    return d.toISOString().slice(0, 10);
  })();
  const admittedInYear = s.admittedOn >= earliest && s.admittedOn <= input.year.endDate;
  const due = new Map(input.installments.map((i) => [i.id, i.dueOn]));
  const firstOwed = [...input.installments]
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.id.localeCompare(b.id))
    .find((i) => owesInstallment(s, i.dueOn));
  const heads = new Map(input.heads.map((h) => [h.id, h]));

  const lines: FeeDueLine[] = [];
  for (const item of input.items) {
    const head = heads.get(item.headId);
    if (!head) continue;
    const once = head.frequency === 'once';
    if (once && !admittedInYear) continue;
    const links = input.plan.filter((l) => l.headId === item.headId);
    let periods = links.find((l) => l.installmentId === target.id)?.periods ?? 0;
    if (once && firstOwed?.id === target.id) {
      // Planned in an installment this student doesn't owe (before joining): charge it here.
      periods += links
        .filter(
          (l) =>
            l.installmentId !== target.id && !owesInstallment(s, due.get(l.installmentId) ?? ''),
        )
        .reduce((n, l) => n + l.periods, 0);
    }
    if (!periods) continue;
    const off = concessionOffPaise(
      item.amountPaise,
      input.concessions.filter((c) => c.headIds.includes(item.headId)),
      input.stacking,
    );
    lines.push({
      headId: item.headId,
      name: head.name,
      periods,
      amountPaise: item.amountPaise,
      offPaise: off,
      totalPaise: (item.amountPaise - off) * periods,
    });
  }
  if (!lines.length) return { skip: 'nothing_due' };
  lines.sort((a, b) => a.name.localeCompare(b.name));
  return { lines, totalPaise: lines.reduce((t, l) => t + l.totalPaise, 0) };
}

/* ------------------------------------------------------------ collection (slice 5) */

/** Modes the accountant records at the counter. */
export const COUNTER_MODES = ['cash', 'upi', 'card', 'cheque', 'bank_transfer'] as const;
export type CounterMode = (typeof COUNTER_MODES)[number];
/** Every mode a payment can have: the counter's, plus `online` (paid by a parent through the gateway). */
export const PAYMENT_MODES = [...COUNTER_MODES, 'online', 'carry', 'opening'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  cheque: 'Cheque',
  bank_transfer: 'Bank transfer',
  online: 'Online',
  carry: 'Carried forward',
  opening: 'Opening balance',
};
/** Modes that count only once the accountant marks them cleared (fees.md §13). */
export const CLEARANCE_MODES: readonly PaymentMode[] = ['cheque', 'bank_transfer'];

/** pending = waiting for clearance (no receipt yet); paid = receipt issued. */
export const PAYMENT_STATUSES = ['pending', 'paid', 'bounced', 'cancelled'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Waiting to clear',
  paid: 'Paid',
  bounced: 'Bounced',
  cancelled: 'Cancelled',
};

/** Largest single payment: ₹1,00,00,000. */
export const PAYMENT_MAX_PAISE = 1_000_000_000;

const Short = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Up to ${max} characters`)
    .transform((x) => (x ? x.replace(/\s+/g, ' ') : null))
    .nullable()
    .optional();

export const FeePaymentInputSchema = z
  .object({
    studentId: z.uuid(),
    yearId: z.uuid(),
    amountPaise: z
      .number()
      .int('Whole paise only')
      .min(1, 'More than ₹0')
      .max(PAYMENT_MAX_PAISE, 'Up to ₹1,00,00,000'),
    mode: z.enum(COUNTER_MODES),
    /** UPI / card transaction id, cheque number or bank reference (UTR). */
    reference: Short(60),
    /** Cheque: the bank it is drawn on. */
    bankName: Short(60),
    /** Cheque date. */
    instrumentDate: IsoDateSchema.nullable().optional(),
    note: Short(200),
    /** Sent by the client per attempt: a retry with the same key returns the first payment. */
    idempotencyKey: z.uuid(),
  })
  .superRefine((b, c) => {
    if (b.mode === 'cheque' && !b.reference)
      c.addIssue({ code: 'custom', path: ['reference'], message: 'Enter the cheque number' });
    if (b.mode === 'cheque' && !b.bankName)
      c.addIssue({ code: 'custom', path: ['bankName'], message: 'Enter the bank' });
    if (b.mode === 'bank_transfer' && !b.reference)
      c.addIssue({ code: 'custom', path: ['reference'], message: 'Enter the UTR / reference' });
  });
export type FeePaymentInput = z.input<typeof FeePaymentInputSchema>;

export const FeePaymentCancelSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Say why, in a few words')
    .max(200, 'Up to 200 characters')
    .transform((x) => x.replace(/\s+/g, ' ')),
});
export type FeePaymentCancel = z.input<typeof FeePaymentCancelSchema>;

export const FeePaymentBounceSchema = z.object({ note: Short(200) });
export type FeePaymentBounce = z.input<typeof FeePaymentBounceSchema>;

export const FeePaymentSchema = z.object({
  id: z.uuid(),
  /** Set when the payment counts (cash/UPI/card at once; cheque/transfer when cleared). */
  receiptNo: z.string().nullable(),
  /** The student it is for; null for an admission form fee (`form`). */
  student: z
    .object({
      id: z.uuid(),
      name: z.string(),
      admissionNo: z.string(),
      classLabel: z.string().nullable(),
    })
    .nullable(),
  /** An admission form fee (admissions.md §13 (29)): the application, what for, who paid. */
  form: z
    .object({ applicationId: z.uuid(), forText: z.string(), receivedFrom: z.string().nullable() })
    .nullable(),
  yearId: z.uuid(),
  mode: z.enum(PAYMENT_MODES),
  amountPaise: z.number().int(),
  reference: z.string().nullable(),
  bankName: z.string().nullable(),
  instrumentDate: IsoDateSchema.nullable(),
  note: z.string().nullable(),
  status: z.enum(PAYMENT_STATUSES),
  receivedOn: IsoDateSchema,
  collectedBy: z.string().nullable(),
  /** When it started to count (receipt issued). */
  paidAt: z.string().nullable(),
  clearedBy: z.string().nullable(),
  bouncedAt: z.string().nullable(),
  bounceNote: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancelledBy: z.string().nullable(),
  cancelReason: z.string().nullable(),
  /** What it paid, by installment (paid receipts only). */
  allocations: z.array(
    z.object({
      /** The installment's raised due (also for a late fine on it). */
      dueId: z.uuid(),
      installment: z.string(),
      kind: z.enum(['dues', 'fine']),
      amountPaise: z.number().int(),
    }),
  ),
  /** The part not used against dues yet (advance credit). */
  creditPaise: z.number().int(),
  /** Online: the gateway's convenience fee the parent paid on top (not part of `amountPaise`). */
  feePaise: z.number().int(),
  /** Online: gateway and how the parent paid (upi, card, netbanking, wallet…). */
  gateway: z.enum(['razorpay', 'cashfree', 'phonepe']).nullable(),
  gatewayMethod: z.string().nullable(),
  /** Online receipts cancelled: the refund through the gateway. */
  refund: z
    .object({
      id: z.uuid(),
      amountPaise: z.number().int(),
      status: z.enum(['requested', 'pending', 'processed', 'failed']),
      failureReason: z.string().nullable(),
      updatedAt: z.string(),
    })
    .nullable(),
  createdAt: z.string(),
});
export type FeePayment = z.infer<typeof FeePaymentSchema>;

export const FeePaymentQuerySchema = z.object({
  status: z.enum(PAYMENT_STATUSES).optional(),
  /** Received on this day. */
  on: IsoDateSchema.optional(),
  studentId: z.uuid().optional(),
});
export type FeePaymentQuery = z.input<typeof FeePaymentQuerySchema>;

export const FeePaymentListSchema = z.object({
  /** Newest first, up to 500. */
  data: z.array(FeePaymentSchema),
  /** Of the receipts in `data` that are paid. */
  paidPaise: z.number().int(),
  pendingCount: z.number().int(),
  canCollect: z.boolean(),
  canCancel: z.boolean(),
});
export type FeePaymentList = z.infer<typeof FeePaymentListSchema>;

export const FeeReceiptSchema = FeePaymentSchema.extend({
  school: z.object({
    name: z.string(),
    address: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  yearLabel: z.string(),
  /** Student's balance for the year now (+ owed, − credit). */
  balancePaise: z.number().int(),
  amountInWords: z.string(),
});
export type FeeReceipt = z.infer<typeof FeeReceiptSchema>;

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const under100 = (n: number) =>
  n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
const under1000 = (n: number) =>
  n >= 100
    ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${under100(n % 100)}` : ''}`
    : under100(n);

/** Whole number in Indian words: 1,25,050 → "One Lakh Twenty Five Thousand Fifty". */
function indianWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${indianWords(crore)} Crore`);
  if (lakh) parts.push(`${under100(lakh)} Lakh`);
  if (thousand) parts.push(`${under100(thousand)} Thousand`);
  if (rest) parts.push(under1000(rest));
  return parts.join(' ');
}

/** For receipts: 150050 → "Rupees One Thousand Five Hundred and Fifty Paise Only". */
export function paiseInWords(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) throw new RangeError('Paise must be ≥ 0');
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  return `Rupees ${indianWords(rupees)}${p ? ` and ${under100(p)} Paise` : ''} Only`;
}

/**
 * Oldest dues first (fees.md §13): spread `amount` over outstanding dues in order; returns what
 * goes to each and what is left over (advance credit).
 */
export function allocateOldestFirst(
  amountPaise: number,
  outstanding: ReadonlyArray<{ dueId: string; outstandingPaise: number }>,
): { allocations: Array<{ dueId: string; amountPaise: number }>; leftPaise: number } {
  let left = amountPaise;
  const allocations: Array<{ dueId: string; amountPaise: number }> = [];
  for (const d of outstanding) {
    if (left <= 0) break;
    const take = Math.min(left, d.outstandingPaise);
    if (take > 0) {
      allocations.push({ dueId: d.dueId, amountPaise: take });
      left -= take;
    }
  }
  return { allocations, leftPaise: left };
}

/* ------------------------------------------------------------ cashbook (slice 6) */

/** Cash leaving the drawer before closing. */
/** What a collector records by hand. */
export const CASH_OUT_KINDS = ['handover', 'bank_deposit'] as const;
/** Every kind in a day book: also `refund`, a credit refund paid in cash (slice 15). */
export const CASH_OUT_ALL_KINDS = [...CASH_OUT_KINDS, 'refund'] as const;
export type CashOutKind = (typeof CASH_OUT_ALL_KINDS)[number];
export const CASH_OUT_LABEL: Record<CashOutKind, string> = {
  handover: 'Handed over',
  bank_deposit: 'Banked',
  refund: 'Refunded to a parent',
};

/** open = not closed yet; awaiting_approval = closed with a cash difference, principal to accept. */
export const CASH_DAY_STATUSES = ['open', 'closed', 'awaiting_approval'] as const;
export type CashDayStatus = (typeof CASH_DAY_STATUSES)[number];
export const CASH_DAY_STATUS_LABEL: Record<CashDayStatus, string> = {
  open: 'Open',
  closed: 'Closed',
  awaiting_approval: 'Difference to approve',
};

export const CashOutInputSchema = z.object({
  kind: z.enum(CASH_OUT_KINDS),
  amountPaise: z
    .number()
    .int('Whole paise only')
    .min(1, 'More than ₹0')
    .max(PAYMENT_MAX_PAISE, 'Up to ₹1,00,00,000'),
  /** e.g. "To accountant Meena" or the bank slip number. */
  note: z
    .string()
    .trim()
    .min(2, 'Say to whom / which slip')
    .max(200, 'Up to 200 characters')
    .transform((x) => x.replace(/\s+/g, ' ')),
});
export type CashOutInput = z.input<typeof CashOutInputSchema>;

export const CashDayCloseSchema = z.object({
  day: IsoDateSchema,
  /** Cash counted in the drawer now. */
  countedPaise: z.number().int('Whole paise only').min(0).max(PAYMENT_MAX_PAISE),
  /** Required when counted ≠ expected. */
  reason: z
    .string()
    .trim()
    .max(200, 'Up to 200 characters')
    .transform((x) => (x ? x.replace(/\s+/g, ' ') : null))
    .nullable()
    .optional(),
});
export type CashDayClose = z.input<typeof CashDayCloseSchema>;

export const CashDayApproveSchema = z.object({
  note: z
    .string()
    .trim()
    .max(200)
    .transform((x) => (x ? x : null))
    .nullable()
    .optional(),
});
export type CashDayApprove = z.input<typeof CashDayApproveSchema>;
export const CashDayReopenSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Say why, in a few words')
    .max(200, 'Up to 200 characters')
    .transform((x) => x.replace(/\s+/g, ' ')),
});
export type CashDayReopen = z.input<typeof CashDayReopenSchema>;

export const CashbookQuerySchema = z.object({
  /** Default: today (IST). */
  day: IsoDateSchema.optional(),
});

export const CashDaySchema = z.object({
  collector: z.object({ id: z.uuid(), name: z.string() }),
  day: IsoDateSchema,
  status: z.enum(CASH_DAY_STATUSES),
  /** Counted cash at the collector's last close before this day (carried forward). */
  openingPaise: z.number().int(),
  /** Cash receipts taken this day. */
  cashInPaise: z.number().int(),
  /** Cash receipts of theirs cancelled this day. */
  cashCancelledPaise: z.number().int(),
  /** Handed over and banked this day. */
  cashOutPaise: z.number().int(),
  expectedPaise: z.number().int(),
  /** Set once closed. */
  countedPaise: z.number().int().nullable(),
  differencePaise: z.number().int().nullable(),
  /** Receipts that counted this day by mode (paid or later cancelled), cancellations apart. */
  byMode: z.array(
    z.object({ mode: z.enum(PAYMENT_MODES), count: z.number().int(), paise: z.number().int() }),
  ),
  totalPaise: z.number().int(),
  cashOuts: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(CASH_OUT_ALL_KINDS),
      amountPaise: z.number().int(),
      note: z.string(),
      at: z.string(),
    }),
  ),
  close: z
    .object({
      id: z.uuid(),
      closedAt: z.string(),
      reason: z.string().nullable(),
      approvedBy: z.string().nullable(),
      approvedAt: z.string().nullable(),
      approvalNote: z.string().nullable(),
    })
    .nullable(),
});
export type CashDay = z.infer<typeof CashDaySchema>;

export const CashbookSchema = z.object({
  day: IsoDateSchema,
  today: IsoDateSchema,
  /** The signed-in collector's own book for the day (null if they can't close). */
  mine: CashDaySchema.nullable(),
  /** Earlier days of the signed-in collector with cash activity that aren't closed. */
  unclosedDays: z.array(IsoDateSchema),
  /** Every collector with activity or a close that day (cashbook readers only). */
  all: z.array(CashDaySchema),
  canClose: z.boolean(),
  canReadAll: z.boolean(),
  canApprove: z.boolean(),
});
export type Cashbook = z.infer<typeof CashbookSchema>;

/* ------------------------------------------------------------ late fine (slice 7) */

const addDaysIso = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetweenIso = (a: string, b: string) =>
  Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000,
  );
/** Same day `n` months later, clamped to the month's end (31 Jan + 1 → 28/29 Feb). */
const addMonthsIso = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
};

/**
 * Late fine for one installment paid off on `on` (fees.md §13, slice 7). Lateness counts from
 * `from` (the later of the due date and the day the dues were raised) plus the grace days:
 * paid on or before that day → no fine. per_day: amount × days after it; once: amount;
 * per_month: amount × months started after it (16 Apr–15 May is the first month after 15 Apr).
 * Capped per installment.
 */
export function lateFineFor(
  rule: Pick<LateFineRule, 'kind' | 'amountPaise' | 'graceDays' | 'capPaise'>,
  from: string,
  on: string,
): { daysLate: number; paise: number } {
  const graceEnd = addDaysIso(from, rule.graceDays);
  const daysLate = Math.max(daysBetweenIso(graceEnd, on), 0);
  if (!daysLate) return { daysLate: 0, paise: 0 };
  let units = 1;
  if (rule.kind === 'per_day') units = daysLate;
  if (rule.kind === 'per_month') {
    units = 1;
    while (addMonthsIso(graceEnd, units) < on) units++;
  }
  const gross = rule.amountPaise * units;
  return { daysLate, paise: rule.capPaise === null ? gross : Math.min(gross, rule.capPaise) };
}

export const FineWaiverSchema = z
  .object({
    /** Waive the whole fine (now and as it grows). */
    all: z.boolean().default(false),
    amountPaise: z
      .number()
      .int('Whole paise only')
      .min(1, 'More than ₹0')
      .max(100_000_000)
      .optional(),
    reason: z
      .string()
      .trim()
      .min(3, 'Say why, in a few words')
      .max(200, 'Up to 200 characters')
      .transform((x) => x.replace(/\s+/g, ' ')),
  })
  .refine((w) => w.all || w.amountPaise !== undefined, {
    path: ['amountPaise'],
    message: 'Enter an amount, or waive it all',
  });
export type FineWaiver = z.input<typeof FineWaiverSchema>;
export const FeeDueParamsSchema = z.object({ studentId: z.uuid(), dueId: z.uuid() });

/* ------------------------------------------------------------ parent view (slice 8) */

export const ChildFeesParamsSchema = z.object({ studentId: z.uuid() });
export const ChildReceiptParamsSchema = z.object({ studentId: z.uuid(), paymentId: z.uuid() });

/* ------------------------------------------------------------ online payments (slice 11) */

/** Gateways the adapter interface is built for (fees.md §13 rule 6). */
export const GATEWAY_PROVIDERS = ['razorpay', 'cashfree', 'phonepe'] as const;
export type GatewayProvider = (typeof GATEWAY_PROVIDERS)[number];
export const GATEWAY_LABEL: Record<GatewayProvider, string> = {
  razorpay: 'Razorpay',
  cashfree: 'Cashfree',
  phonepe: 'PhonePe PG',
};
/** Gateways with an adapter (Razorpay slice 11; Cashfree and PhonePe PG slice 18). */
export const GATEWAYS_AVAILABLE = ['razorpay', 'cashfree', 'phonepe'] as const;
/** What each gateway calls its key id. */
export const GATEWAY_KEY_LABEL: Record<GatewayProvider, { id: string; secret: string }> = {
  razorpay: { id: 'Key id', secret: 'Key secret' },
  cashfree: { id: 'App id', secret: 'Secret key' },
  phonepe: { id: 'Client id', secret: 'Client secret' },
};

/**
 * The convenience fee a parent pays on top of the fees when paying online (fees.md §13, slice
 * 11). null = the school bears the gateway's charges. A % allows up to 2 decimals (basis
 * points: 150 = 1.5 %) and is rounded down to the paisa.
 */
export const OnlineFeeRuleSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('percent'),
    basisPoints: z.number().int('Up to 2 decimals').min(1, 'More than 0 %').max(500, 'Up to 5 %'),
  }),
  z.object({
    kind: z.literal('flat'),
    amountPaise: z
      .number()
      .int('Whole paise only')
      .min(1, 'More than ₹0')
      .max(50_000, 'Up to ₹500'),
  }),
]);
export type OnlineFeeRule = z.infer<typeof OnlineFeeRuleSchema>;

/** Convenience fee on paying `paise` online (0 when the school bears it). */
export function onlineFeeFor(rule: OnlineFeeRule | null | undefined, paise: number): number {
  if (!rule || paise <= 0) return 0;
  if (rule.kind === 'flat') return rule.amountPaise;
  return Math.floor((paise * rule.basisPoints) / 10_000);
}

export const OnlineSettingsSchema = z.object({
  provider: z.enum(GATEWAY_PROVIDERS).nullable(),
  /** Public key id (shown); secrets are never sent back. */
  keyId: z.string().nullable(),
  hasKeySecret: z.boolean(),
  hasWebhookSecret: z.boolean(),
  /** Sandbox keys (no real money). */
  testMode: z.boolean(),
  /** PhonePe PG client version (null for the others). */
  clientVersion: z.number().int().nullable(),
  onlineFee: OnlineFeeRuleSchema.nullable(),
  /** Path to give the gateway as the webhook URL (after the API's origin). */
  webhookPath: z.string().nullable(),
  /** Flags `fees.online_payments` and `fees.parent_view`. */
  flagOn: z.boolean(),
  parentViewOn: z.boolean(),
  /** False when the server has no key to store secrets with (SECRETS_KEY unset in production). */
  canStoreSecrets: z.boolean(),
  /** Keys complete: parents can pay once both flags are on. */
  ready: z.boolean(),
  updatedAt: z.string().nullable(),
});
export type OnlineSettings = z.infer<typeof OnlineSettingsSchema>;

const Secret = z
  .string()
  .trim()
  .max(256, 'Too long')
  .transform((x) => x || null)
  .nullable()
  .optional();

export const OnlineSettingsPutSchema = z
  .object({
    provider: z.enum(GATEWAYS_AVAILABLE),
    keyId: z.string().trim().min(1, 'Enter the key id').max(64, 'Up to 64 characters'),
    /** Left out or blank: the saved secret is kept. */
    keySecret: Secret,
    /**
     * Razorpay: the webhook secret. PhonePe PG: the webhook "username:password" set on its
     * dashboard. Cashfree signs webhooks with the secret key (none needed).
     */
    webhookSecret: Secret,
    /** Cashfree and PhonePe PG: sandbox account (Razorpay tells by its key id). */
    sandbox: z.boolean().default(false),
    /** PhonePe PG client version. */
    clientVersion: z
      .number()
      .int('Whole number')
      .min(1, '1 or more')
      .max(999, 'Up to 999')
      .nullish()
      .transform((v) => v ?? null),
    onlineFee: OnlineFeeRuleSchema.nullable(),
  })
  .superRefine((b, c) => {
    const issue = (path: string, message: string) =>
      c.addIssue({ code: 'custom', path: [path], message });
    if (b.provider === 'razorpay' && !/^rzp_(test|live)_[A-Za-z0-9]+$/.test(b.keyId))
      issue('keyId', 'A Razorpay key id starts with rzp_test_ or rzp_live_');
    if (b.provider !== 'razorpay' && !/^[A-Za-z0-9_-]{3,64}$/.test(b.keyId))
      issue('keyId', 'Letters, digits, _ and - only');
    if (b.provider === 'phonepe' && b.clientVersion === null)
      issue('clientVersion', 'Enter the client version PhonePe gave you');
    if (b.provider === 'phonepe' && b.webhookSecret && !/^[^:]+:.+$/.test(b.webhookSecret))
      issue('webhookSecret', 'Enter the webhook username and password');
  });
export type OnlineSettingsPut = z.input<typeof OnlineSettingsPutSchema>;

export const OnlineKeyCheckSchema = z.object({ ok: z.boolean(), message: z.string() });
export type OnlineKeyCheck = z.infer<typeof OnlineKeyCheckSchema>;

/** One way to pay online: every owed installment up to and including `dueId`, oldest first. */
export const OnlinePayOptionSchema = z.object({
  /** The last installment's raised due. */
  dueId: z.uuid(),
  installments: z.array(z.string()),
  /** Every installment in it is due today or earlier. */
  dueNow: z.boolean(),
  /** Dues and late fines (as of today). */
  duesPaise: z.number().int(),
  feePaise: z.number().int(),
  totalPaise: z.number().int(),
});
export type OnlinePayOption = z.infer<typeof OnlinePayOptionSchema>;

export const ChildOnlineSchema = z.object({
  provider: z.enum(GATEWAY_PROVIDERS),
  feeRule: OnlineFeeRuleSchema.nullable(),
  /** Cumulative: option n pays installments 1..n of what is owed. Empty = nothing to pay. */
  options: z.array(OnlinePayOptionSchema),
});
export type ChildOnline = z.infer<typeof ChildOnlineSchema>;

export const OnlineOrderInputSchema = z.object({
  yearId: z.uuid().optional(),
  /** Pay every owed installment up to this one. */
  upToDueId: z.uuid(),
  /** Per attempt: a retry with the same key returns the same order. */
  idempotencyKey: z.uuid(),
  /** The Android app: also give a one-time link, to pay in the phone's browser (ADR-031). */
  browser: z.boolean().optional(),
});
export type OnlineOrderInput = z.input<typeof OnlineOrderInputSchema>;

export const ONLINE_ORDER_STATUSES = ['created', 'paid', 'failed', 'mismatch'] as const;
export type OnlineOrderStatus = (typeof ONLINE_ORDER_STATUSES)[number];

export const OnlineCheckoutSchema = z.object({
  orderId: z.uuid(),
  provider: z.enum(GATEWAY_PROVIDERS),
  duesPaise: z.number().int(),
  feePaise: z.number().int(),
  totalPaise: z.number().int(),
  installments: z.array(z.string()),
  /** What the gateway's checkout needs. */
  checkout: z.object({
    /** Razorpay: the public key id for Checkout. */
    keyId: z.string(),
    /** Cashfree: the payment session id; PhonePe PG: the pay page URL. Null for Razorpay. */
    token: z.string().nullable(),
    /** Sandbox account (Cashfree's SDK runs in sandbox mode). */
    sandbox: z.boolean(),
    providerOrderId: z.string(),
    amountPaise: z.number().int(),
    currency: z.literal('INR'),
    name: z.string(),
    description: z.string(),
  }),
  /** Asked for with `browser`: our page for this payment, e.g. `/pay/green-valley#…`. */
  payPath: z.string().nullable(),
});
export type OnlineCheckout = z.infer<typeof OnlineCheckoutSchema>;

/**
 * After checkout. Razorpay hands back a signed payment id; Cashfree and PhonePe PG send nothing
 * (the server asks the gateway for the order's payment).
 */
export const OnlineConfirmSchema = z.object({
  providerPaymentId: z.string().trim().min(1).max(64).optional(),
  signature: z.string().trim().min(1).max(256).optional(),
});
export type OnlineConfirm = z.input<typeof OnlineConfirmSchema>;

/** The page behind the app's link. It has no sign-in, so it names the school and the amount only. */
export const PayLinkParamsSchema = z.object({ school: z.string().max(40) });
export const PayLinkOpenSchema = z.object({
  token: z.string().regex(/^[\w-]{43}$/, 'This link is not complete'),
});
export const PayLinkConfirmSchema = PayLinkOpenSchema.extend(OnlineConfirmSchema.shape);
export const PayLinkCheckoutSchema = OnlineCheckoutSchema.pick({
  provider: true,
  totalPaise: true,
  checkout: true,
});
export type PayLinkCheckout = z.infer<typeof PayLinkCheckoutSchema>;
export const PayLinkStatusSchema = z.object({ status: z.enum(ONLINE_ORDER_STATUSES) });

export const OnlineOrderParamsSchema = z.object({ studentId: z.uuid(), orderId: z.uuid() });

export const OnlineOrderResultSchema = z.object({
  id: z.uuid(),
  /** `created` after confirm = the gateway hasn't finished; the receipt follows by webhook. */
  status: z.enum(ONLINE_ORDER_STATUSES),
  receipt: z.object({ paymentId: z.uuid(), receiptNo: z.string() }).nullable(),
  failureReason: z.string().nullable(),
});
export type OnlineOrderResult = z.infer<typeof OnlineOrderResultSchema>;

export const OnlineOrderQuerySchema = z.object({
  status: z.enum(ONLINE_ORDER_STATUSES).optional(),
  /** Started on this day (IST). */
  on: IsoDateSchema.optional(),
});
export type OnlineOrderQuery = z.input<typeof OnlineOrderQuerySchema>;

export const OnlineOrderListSchema = z.object({
  /** Newest first, up to 200. */
  data: z.array(
    z.object({
      id: z.uuid(),
      /** Null for an admission form fee: `installments` then holds what it is for. */
      student: z
        .object({
          id: z.uuid(),
          name: z.string(),
          admissionNo: z.string(),
          classLabel: z.string().nullable(),
        })
        .nullable(),
      provider: z.enum(GATEWAY_PROVIDERS),
      installments: z.array(z.string()),
      duesPaise: z.number().int(),
      feePaise: z.number().int(),
      totalPaise: z.number().int(),
      status: z.enum(ONLINE_ORDER_STATUSES),
      /** Started but not paid by the end of its day (checkout closed or never finished). */
      abandoned: z.boolean(),
      providerOrderId: z.string(),
      providerPaymentId: z.string().nullable(),
      receipt: z.object({ paymentId: z.uuid(), receiptNo: z.string() }).nullable(),
      failureReason: z.string().nullable(),
      createdAt: z.string(),
      paidAt: z.string().nullable(),
    }),
  ),
});
export type OnlineOrderList = z.infer<typeof OnlineOrderListSchema>;

/**
 * A parent's view of one child's fees for a year (fees.md §13, slice 8): per installment the
 * fee, the amount of concession taken off (no kind or reason), what is paid and owed, and any
 * late fine; receipts (cancelled ones marked, no reason). No internal notes or reasons.
 */
export const ChildFeesSchema = z.object({
  student: z.object({ id: z.uuid(), firstName: z.string() }),
  year: z.object({ id: z.uuid(), label: z.string() }),
  today: IsoDateSchema,
  /** To pay today: dues + charged fines owed + fines running today. */
  owedTodayPaise: z.number().int(),
  creditPaise: z.number().int(),
  /** Cheques / transfers given but not cleared yet. */
  pendingPaise: z.number().int(),
  installments: z.array(
    z.object({
      name: z.string(),
      dueOn: IsoDateSchema,
      /** Heads with charges × amount, before concessions. */
      lines: z.array(
        z.object({ name: z.string(), periods: z.number().int(), grossPaise: z.number().int() }),
      ),
      grossPaise: z.number().int(),
      concessionPaise: z.number().int(),
      totalPaise: z.number().int(),
      /** One-off charge (slice 13) or an installment. */
      kind: z.enum(DUE_KINDS),
      /** Taken off by the school after it was raised (slice 13). */
      reducedPaise: z.number().int(),
      paidPaise: z.number().int(),
      outstandingPaise: z.number().int(),
      fine: z.object({
        status: z.enum(['none', 'running', 'charged']),
        paise: z.number().int(),
        daysLate: z.number().int(),
        outstandingPaise: z.number().int(),
        waived: z.boolean(),
      }),
    }),
  ),
  receipts: z.array(
    z.object({
      id: z.uuid(),
      receiptNo: z.string().nullable(),
      receivedOn: IsoDateSchema,
      mode: z.enum(PAYMENT_MODES),
      amountPaise: z.number().int(),
      /** pending = waiting to clear; bounced = didn't clear. */
      status: z.enum(PAYMENT_STATUSES),
    }),
  ),
  /** Paying online (slice 11); null when the school doesn't take online payments. */
  online: ChildOnlineSchema.nullable(),
});
export type ChildFees = z.infer<typeof ChildFeesSchema>;

/* ------------------------------------------------------------ reports (slice 9) */

/** Longest collection report range. */
export const REPORT_MAX_DAYS = 366;

/**
 * Split `amount` over parts in proportion to their weights (fees.md §13, slice 9): each gets
 * floor(amount × weight / total); paise left over go to the largest weight (first on a tie).
 * Always sums to `amount`.
 */
export function splitInProportion(amount: number, weights: readonly number[]): number[] {
  const total = weights.reduce((t, w) => t + w, 0);
  if (!weights.length) return [];
  if (total <= 0) return weights.map((_, i) => (i === 0 ? amount : 0));
  const parts = weights.map((w) => Math.floor((amount * w) / total));
  const left = amount - parts.reduce((t, p) => t + p, 0);
  let big = 0;
  weights.forEach((w, i) => {
    if (w > weights[big]!) big = i;
  });
  parts[big]! += left;
  return parts;
}

export const CollectionQuerySchema = z
  .object({ from: IsoDateSchema, to: IsoDateSchema })
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'The end is before the start' });

const Bucket = z.object({
  key: z.string(),
  label: z.string(),
  /** Receipts that counted in the range. */
  count: z.number().int(),
  paise: z.number().int(),
  /** Receipts cancelled in the range (taken off on the cancel day). */
  cancelledPaise: z.number().int(),
  netPaise: z.number().int(),
});
export type CollectionBucket = z.infer<typeof Bucket>;

export const CollectionReportSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  totals: z.object({
    count: z.number().int(),
    paise: z.number().int(),
    cancelledCount: z.number().int(),
    cancelledPaise: z.number().int(),
    netPaise: z.number().int(),
  }),
  byDay: z.array(Bucket),
  byMode: z.array(Bucket),
  byCollector: z.array(Bucket),
  byClass: z.array(Bucket),
  /** Fee heads (split in proportion), plus "Late fines" and "Advance (not used yet)". */
  byHead: z.array(Bucket),
  /** Every receipt and cancellation in the range, oldest first (for CSV). */
  entries: z.array(
    z.object({
      at: z.string(),
      day: IsoDateSchema,
      kind: z.enum(['receipt', 'cancelled']),
      receiptNo: z.string(),
      student: z.string(),
      admissionNo: z.string(),
      classLabel: z.string().nullable(),
      mode: z.enum(PAYMENT_MODES),
      collector: z.string().nullable(),
      /** Negative for a cancellation. */
      amountPaise: z.number().int(),
    }),
  ),
});
export type CollectionReport = z.infer<typeof CollectionReportSchema>;

export const DefaultersQuerySchema = z.object({
  yearId: z.uuid().optional(),
  /** Owes on an installment that fell due more than this many days ago. Default: fine grace. */
  overdueDays: z.coerce.number().int().min(0).max(365).optional(),
  classId: z.uuid().optional(),
});

export const DefaultersReportSchema = z.object({
  year: z.object({ id: z.uuid(), label: z.string() }),
  today: IsoDateSchema,
  overdueDays: z.number().int(),
  classes: z.array(z.object({ id: z.uuid(), label: z.string() })),
  data: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      admissionNo: z.string(),
      classLabel: z.string(),
      guardian: z.object({ name: z.string(), phone: z.string() }).nullable(),
      installments: z.array(
        z.object({
          name: z.string(),
          dueOn: IsoDateSchema,
          daysOverdue: z.number().int(),
          outstandingPaise: z.number().int(),
        }),
      ),
      /** Dues owed on the overdue installments. */
      overduePaise: z.number().int(),
      /** Late fines owed (charged) or running on them. */
      finePaise: z.number().int(),
      oldestDaysOverdue: z.number().int(),
      /** Last fee reminder to the family about this child. */
      lastRemindedAt: z.string().nullable(),
    }),
  ),
  totals: z.object({
    students: z.number().int(),
    overduePaise: z.number().int(),
    finePaise: z.number().int(),
  }),
  /** Reminders can go out (parent view on) and the caller may send them. */
  canRemind: z.boolean(),
  parentViewOn: z.boolean(),
});
export type DefaultersReport = z.infer<typeof DefaultersReportSchema>;

/* ------------------------------------------------------------ reminders (slice 10) */

export const REMINDER_KINDS = ['manual', 'before_due', 'overdue'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];
export const REMINDER_SKIP = ['recent', 'no_parent_app', 'nothing_owed'] as const;
export type ReminderSkip = (typeof REMINDER_SKIP)[number];
export const REMINDER_SKIP_LABEL: Record<ReminderSkip, string> = {
  recent: 'Reminded in the last 7 days',
  no_parent_app: 'No parent uses the app',
  nothing_owed: 'Nothing overdue',
};

export const ReminderSendSchema = z.object({
  studentIds: z.array(z.uuid()).min(1, 'Choose at least one student').max(1000),
});
export type ReminderSend = z.input<typeof ReminderSendSchema>;

export const ReminderResultSchema = z.object({
  sent: z.number().int(),
  skipped: z.array(z.object({ studentId: z.uuid(), reason: z.enum(REMINDER_SKIP) })),
});
export type ReminderResult = z.infer<typeof ReminderResultSchema>;

/* ------------------------------------------------------------ dashboard (slice 12) */

/** Days ahead the "coming up" installment looks. */
export const DASHBOARD_DUE_SOON_DAYS = 14;

/**
 * The "Fees today" dashboard tile (principal, accountant): today's collection, what is overdue,
 * the next installment falling due, and what is waiting on someone. Counts the caller can't act
 * on are null.
 */
export const FeeDashboardSchema = z.object({
  today: IsoDateSchema,
  /** The current academic year; null when none is set (the rest is then empty). */
  year: z.object({ id: z.uuid(), label: z.string() }).nullable(),
  collected: z.object({
    count: z.number().int(),
    netPaise: z.number().int(),
    cancelledCount: z.number().int(),
    /** Receipts issued today by mode, largest first. */
    byMode: z.array(
      z.object({ mode: z.enum(PAYMENT_MODES), count: z.number().int(), paise: z.number().int() }),
    ),
  }),
  /** Defaulters by the school's default (late fine grace days): dues + late fines. */
  overdue: z.object({
    students: z.number().int(),
    paise: z.number().int(),
    overdueDays: z.number().int(),
  }),
  /** The next installment due within DASHBOARD_DUE_SOON_DAYS (today included), if any. */
  dueSoon: z
    .object({
      installment: z.string(),
      dueOn: IsoDateSchema,
      /** Students who still owe on it, and how much. */
      students: z.number().int(),
      outstandingPaise: z.number().int(),
    })
    .nullable(),
  attention: z.object({
    /** Cheques and transfers waiting to clear (caller can collect), else null. */
    chequesPending: z.number().int().nullable(),
    /** Concessions waiting for approval (caller can approve). */
    concessionsPending: z.number().int().nullable(),
    /** Charges and reductions waiting for approval (caller can approve; slice 13). */
    adjustmentsPending: z.number().int().nullable(),
    /** Credit refunds waiting for approval (caller can approve; slice 15). */
    creditRefundsPending: z.number().int().nullable(),
    /** Approved credit refunds still to pay out (caller can collect; slice 15). */
    creditRefundsToPay: z.number().int().nullable(),
    /** Closed days with a cash difference waiting for approval (caller can approve). */
    cashDaysAwaiting: z.number().int().nullable(),
    /** Refunds of cancelled online receipts the gateway refused (caller can cancel receipts). */
    refundsFailed: z.number().int().nullable(),
    /** Online payments whose amount didn't match the order. */
    onlineToCheck: z.number().int(),
  }),
});
export type FeeDashboard = z.infer<typeof FeeDashboardSchema>;

/* ------------------------------------------------------------ adjustments (slice 13) */

export const ADJUSTMENT_KINDS = ['charge', 'reduce'] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];
export const ADJUSTMENT_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type AdjustmentStatus = (typeof ADJUSTMENT_STATUSES)[number];
export const ADJUSTMENT_STATUS_LABEL: Record<AdjustmentStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Declined',
  cancelled: 'Withdrawn',
};

const AdjReason = z
  .string()
  .trim()
  .min(3, 'Say why, in a few words')
  .max(200, 'Up to 200 characters')
  .transform((x) => x.replace(/\s+/g, ' '));
const AdjAmount = z
  .number()
  .int('Whole paise only')
  .min(1, 'More than ₹0')
  .max(100_000_000, 'Up to ₹10,00,000');

/**
 * A one-off charge (lost ID card, trip) with its own due date, or a reduction of a raised due
 * (fees.md §13, slice 13). Applies once the principal approves; never fined.
 */
export const FeeAdjustmentInputSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('charge'),
    studentId: z.uuid(),
    yearId: z.uuid(),
    name: z
      .string()
      .trim()
      .min(2, 'At least 2 characters')
      .max(60, 'Up to 60 characters')
      .transform((x) => x.replace(/\s+/g, ' ')),
    dueOn: IsoDateSchema,
    amountPaise: AdjAmount,
    reason: AdjReason,
  }),
  z.object({
    kind: z.literal('reduce'),
    studentId: z.uuid(),
    /** The raised due (installment or charge) to reduce. */
    dueId: z.uuid(),
    amountPaise: AdjAmount,
    reason: AdjReason,
  }),
]);
export type FeeAdjustmentInput = z.input<typeof FeeAdjustmentInputSchema>;

export const FeeAdjustmentDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z
    .string()
    .trim()
    .max(200, 'Up to 200 characters')
    .transform((x) => x || null)
    .nullable()
    .optional(),
});
export type FeeAdjustmentDecision = z.input<typeof FeeAdjustmentDecisionSchema>;

export const FeeAdjustmentQuerySchema = z.object({
  status: z.enum(ADJUSTMENT_STATUSES).optional(),
  studentId: z.uuid().optional(),
  yearId: z.uuid().optional(),
});
export type FeeAdjustmentQuery = z.input<typeof FeeAdjustmentQuerySchema>;

export const FeeAdjustmentSchema = z.object({
  id: z.uuid(),
  kind: z.enum(ADJUSTMENT_KINDS),
  student: z.object({
    id: z.uuid(),
    name: z.string(),
    admissionNo: z.string(),
    classLabel: z.string().nullable(),
  }),
  yearId: z.uuid(),
  /** Charge: its name and due date. Reduce: the due's. */
  name: z.string(),
  dueOn: IsoDateSchema,
  /** Reduce: the due reduced. Charge: the due created once approved. */
  dueId: z.uuid().nullable(),
  amountPaise: z.number().int(),
  reason: z.string(),
  status: z.enum(ADJUSTMENT_STATUSES),
  requestedBy: z.string().nullable(),
  requestedById: z.uuid().nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
});
export type FeeAdjustment = z.infer<typeof FeeAdjustmentSchema>;

export const FeeAdjustmentListSchema = z.object({
  /** Newest first, up to 300. */
  data: z.array(FeeAdjustmentSchema),
  pendingCount: z.number().int(),
  canWrite: z.boolean(),
  canApprove: z.boolean(),
});
export type FeeAdjustmentList = z.infer<typeof FeeAdjustmentListSchema>;

/* ------------------------------------------------------------ year end (slice 14) */

export const CarryInputSchema = z.object({ fromYearId: z.uuid(), toYearId: z.uuid() });
export type CarryInput = z.input<typeof CarryInputSchema>;
/** Default: from the current year to the next one by start date. */
export const CarryQuerySchema = z.object({
  fromYearId: z.uuid().optional(),
  toYearId: z.uuid().optional(),
});
export type CarryQuery = z.input<typeof CarryQuerySchema>;

/**
 * Carrying balances into the next year (fees.md §13, slice 14): what each student of the old
 * year owes (dues + late fines as of today) or holds as advance credit, and whether it can move.
 */
export const CarryPreviewSchema = z.object({
  /** Every academic year, by start date (to choose from). */
  years: z.array(z.object({ id: z.uuid(), label: z.string(), startDate: IsoDateSchema })),
  from: z.object({ id: z.uuid(), label: z.string() }),
  to: z.object({ id: z.uuid(), label: z.string(), startDate: IsoDateSchema }),
  rows: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      admissionNo: z.string(),
      /** Class in the old year. */
      classLabel: z.string().nullable(),
      /** Owed (dues + late fines as of today) or credit; one is 0. */
      owedPaise: z.number().int(),
      creditPaise: z.number().int(),
      /** Cheques / transfers of the old year still waiting to clear. */
      pendingPaise: z.number().int(),
      /** ready | not_in_new_year (stays in the old year). */
      status: z.enum(['ready', 'not_in_new_year']),
    }),
  ),
  totals: z.object({
    ready: z.number().int(),
    owedPaise: z.number().int(),
    creditPaise: z.number().int(),
    notInNewYear: z.number().int(),
  }),
  /** Balances already carried from this year (history). */
  carried: z.object({
    count: z.number().int(),
    owedPaise: z.number().int(),
    creditPaise: z.number().int(),
  }),
});
export type CarryPreview = z.infer<typeof CarryPreviewSchema>;

export const CarryResultSchema = z.object({
  carried: z.number().int(),
  owedPaise: z.number().int(),
  creditPaise: z.number().int(),
  skipped: z.number().int(),
});
export type CarryResult = z.infer<typeof CarryResultSchema>;

/* ------------------------------------------------------------ credit refunds (slice 15) */

export const REFUND_MODES = ['cash', 'bank_transfer'] as const;
export type RefundMode = (typeof REFUND_MODES)[number];
export const CREDIT_REFUND_STATUSES = [
  'pending',
  'approved',
  'paid',
  'rejected',
  'cancelled',
] as const;
export type CreditRefundStatus = (typeof CREDIT_REFUND_STATUSES)[number];
export const CREDIT_REFUND_STATUS_LABEL: Record<CreditRefundStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved, to pay',
  paid: 'Paid',
  rejected: 'Declined',
  cancelled: 'Withdrawn',
};

/**
 * Pay a student's advance credit back (fees.md §13, slice 15): the accountant asks, the
 * principal approves (the credit is set aside then), the accountant pays it out in cash (cash
 * out of their day book) or by bank transfer (reference required).
 */
export const CreditRefundInputSchema = z.object({
  studentId: z.uuid(),
  yearId: z.uuid(),
  amountPaise: z
    .number()
    .int('Whole paise only')
    .min(1, 'More than ₹0')
    .max(PAYMENT_MAX_PAISE, 'Up to ₹1,00,00,000'),
  mode: z.enum(REFUND_MODES),
  reason: z
    .string()
    .trim()
    .min(3, 'Say why, in a few words')
    .max(200, 'Up to 200 characters')
    .transform((x) => x.replace(/\s+/g, ' ')),
});
export type CreditRefundInput = z.input<typeof CreditRefundInputSchema>;

export const CreditRefundPaySchema = z.object({
  /** Bank transfer: UTR / reference (required). Cash: optional note. */
  reference: z
    .string()
    .trim()
    .max(60, 'Up to 60 characters')
    .transform((x) => x || null)
    .nullable()
    .optional(),
});
export type CreditRefundPay = z.input<typeof CreditRefundPaySchema>;

export const CreditRefundQuerySchema = z.object({
  status: z.enum(CREDIT_REFUND_STATUSES).optional(),
  studentId: z.uuid().optional(),
});
export type CreditRefundQuery = z.input<typeof CreditRefundQuerySchema>;

export const CreditRefundSchema = z.object({
  id: z.uuid(),
  student: z.object({
    id: z.uuid(),
    name: z.string(),
    admissionNo: z.string(),
    classLabel: z.string().nullable(),
  }),
  yearId: z.uuid(),
  yearLabel: z.string(),
  amountPaise: z.number().int(),
  mode: z.enum(REFUND_MODES),
  reason: z.string(),
  status: z.enum(CREDIT_REFUND_STATUSES),
  requestedBy: z.string().nullable(),
  requestedById: z.uuid().nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  paidBy: z.string().nullable(),
  paidAt: z.string().nullable(),
  reference: z.string().nullable(),
  createdAt: z.string(),
});
export type CreditRefund = z.infer<typeof CreditRefundSchema>;

export const CreditRefundListSchema = z.object({
  /** Newest first, up to 300. */
  data: z.array(CreditRefundSchema),
  pendingCount: z.number().int(),
  toPayCount: z.number().int(),
  canWrite: z.boolean(),
  canApprove: z.boolean(),
  canPay: z.boolean(),
});
export type CreditRefundList = z.infer<typeof CreditRefundListSchema>;

/* ------------------------------------------------------------ opening balances (slice 16) */

export const OPENING_BATCH_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type OpeningBatchStatus = (typeof OPENING_BATCH_STATUSES)[number];
export const OPENING_BATCH_STATUS_LABEL: Record<OpeningBatchStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Applied',
  rejected: 'Declined',
  cancelled: 'Withdrawn',
};

/** A signed rupee amount: "4500", "4,500.50", "-1200" → paise (null if not a non-zero amount). */
export function parseSignedRupees(input: string): number | null {
  const t = input.trim().replace(/^₹\s*/, '');
  const neg = /^[-−]/.test(t);
  const rest = t.replace(/^[-−]\s*/, '').replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(rest)) return null;
  const [r, p = ''] = rest.split('.');
  const paise = Number(r) * 100 + Number(p.padEnd(2, '0'));
  if (!paise || paise > 100_000_000) return null;
  return neg ? -paise : paise;
}

/**
 * Opening balances brought in from the school's old register (fees.md §13, slice 16): one
 * amount per student (owed, or credit when negative), imported by the accountant through Data
 * tools as a batch the principal approves. Owed amounts become one "Opening balance" due on the
 * batch's date, never fined; credit becomes advance credit. Once per student and year.
 */
export const OpeningBatchSchema = z.object({
  id: z.uuid(),
  year: z.object({ id: z.uuid(), label: z.string() }),
  dueOn: IsoDateSchema,
  status: z.enum(OPENING_BATCH_STATUSES),
  rows: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      admissionNo: z.string(),
      classLabel: z.string().nullable(),
      /** + owed, − credit. */
      amountPaise: z.number().int(),
      note: z.string().nullable(),
      /** pending; applied; skipped (already had an opening balance this year when approved). */
      status: z.enum(['pending', 'applied', 'skipped']),
    }),
  ),
  owedPaise: z.number().int(),
  creditPaise: z.number().int(),
  requestedBy: z.string().nullable(),
  requestedById: z.uuid().nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
});
export type OpeningBatch = z.infer<typeof OpeningBatchSchema>;

export const OpeningBatchListSchema = z.object({
  /** Newest first, up to 50. */
  data: z.array(OpeningBatchSchema),
  canImport: z.boolean(),
  canApprove: z.boolean(),
});
export type OpeningBatchList = z.infer<typeof OpeningBatchListSchema>;

export const OpeningBatchPatchSchema = z.object({ dueOn: IsoDateSchema });
export type OpeningBatchPatch = z.input<typeof OpeningBatchPatchSchema>;

/* ------------------------------------------------------------ bank reconciliation (slice 17) */

/** What the bank statement should show: a receipt (UPI, card, transfer, cheque, online) or a cash deposit. */
export const BANK_ITEM_KINDS = ['receipt', 'cash_deposit'] as const;
export type BankItemKind = (typeof BANK_ITEM_KINDS)[number];
/** Receipt modes expected on the statement. Online and card may settle in batches, net of charges. */
export const BANK_RECEIPT_MODES = ['upi', 'card', 'bank_transfer', 'cheque', 'online'] as const;
export const BANK_LINE_STATUSES = ['unmatched', 'matched', 'explained'] as const;
export type BankLineStatus = (typeof BANK_LINE_STATUSES)[number];
/** Suggestions: same amount within this many days. */
export const BANK_SUGGEST_DAYS = 5;

export const BankUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  /** The bank's CSV or Excel export, base64. */
  file: z.base64().max(Math.ceil((2 * 1024 * 1024 * 4) / 3) + 4, 'The file is larger than 2 MB'),
});
export type BankUpload = z.input<typeof BankUploadSchema>;

export const BankUploadResultSchema = z.object({
  /** New credits kept. */
  added: z.number().int(),
  /** Credits already on an earlier statement. */
  duplicates: z.number().int(),
  /** Debits, balance rows and footers ignored. */
  skipped: z.number().int(),
  /** Lines matched automatically (reference and amount equal). */
  autoMatched: z.number().int(),
});
export type BankUploadResult = z.infer<typeof BankUploadResultSchema>;

export const BankQuerySchema = z.object({
  status: z.enum([...BANK_LINE_STATUSES, 'all']).optional(),
});
export type BankQuery = z.input<typeof BankQuerySchema>;

const BankItem = z.object({
  kind: z.enum(BANK_ITEM_KINDS),
  id: z.uuid(),
  date: IsoDateSchema,
  /** Receipt: what reached the gateway/bank (online: fees + convenience fee). */
  amountPaise: z.number().int(),
  /** A payment mode, or `cash_deposit`. */
  mode: z.string(),
  label: z.string(),
});

export const BankViewSchema = z.object({
  /** The days the uploaded statements cover; receipts in it are expected. Null: none yet. */
  period: z.object({ from: IsoDateSchema, to: IsoDateSchema }).nullable(),
  statements: z.array(
    z.object({
      id: z.uuid(),
      fileName: z.string(),
      fromDate: IsoDateSchema,
      toDate: IsoDateSchema,
      added: z.number().int(),
      duplicates: z.number().int(),
      uploadedBy: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  lines: z.array(
    z.object({
      id: z.uuid(),
      date: IsoDateSchema,
      amountPaise: z.number().int(),
      narration: z.string(),
      reference: z.string(),
      status: z.enum(BANK_LINE_STATUSES),
      chargesPaise: z.number().int(),
      note: z.string().nullable(),
      autoMatched: z.boolean(),
      resolvedBy: z.string().nullable(),
      resolvedAt: z.string().nullable(),
      matches: z.array(BankItem),
      /** Unmatched lines: same amount within BANK_SUGGEST_DAYS days. */
      suggestions: z.array(BankItem),
    }),
  ),
  /** Receipts and cash deposits in the period not found on the statement (or explained). */
  expected: z.array(
    BankItem.extend({ status: z.enum(['unmatched', 'explained']), note: z.string().nullable() }),
  ),
  counts: z.object({
    unmatched: z.number().int(),
    matched: z.number().int(),
    explained: z.number().int(),
    /** Expected receipts / deposits still not found. */
    missing: z.number().int(),
  }),
  canResolve: z.boolean(),
});
export type BankView = z.infer<typeof BankViewSchema>;

export const BankMatchSchema = z.object({
  items: z
    .array(z.object({ kind: z.enum(BANK_ITEM_KINDS), id: z.uuid() }))
    .min(1, 'Choose what this line paid')
    .max(500),
});
export type BankMatch = z.input<typeof BankMatchSchema>;

const BankNote = z
  .string()
  .trim()
  .min(3, 'Say what it is, in a few words')
  .max(200, 'Up to 200 characters')
  .transform((x) => x.replace(/\s+/g, ' '));
export const BankExplainSchema = z.object({ note: BankNote });
export type BankExplain = z.input<typeof BankExplainSchema>;
export const BankItemExplainSchema = z.object({
  kind: z.enum(BANK_ITEM_KINDS),
  id: z.uuid(),
  note: BankNote,
});
export type BankItemExplain = z.input<typeof BankItemExplainSchema>;
