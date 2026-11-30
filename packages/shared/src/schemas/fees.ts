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

export const FeeHeadInputSchema = z.object({
  name: HeadName,
  frequency: z.enum(FEE_FREQUENCIES),
  /** Given back when the child leaves (caution money, security deposit). */
  refundable: z.boolean().default(false),
});
export type FeeHeadInput = z.input<typeof FeeHeadInputSchema>;

export const FeeHeadPatchSchema = z
  .object({
    name: HeadName,
    frequency: z.enum(FEE_FREQUENCIES),
    refundable: z.boolean(),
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

export const FeeSettingsSchema = z.object({
  /** Concessions wait for the principal's approval before they apply. */
  concessionApproval: z.boolean(),
  concessionStacking: z.enum(CONCESSION_STACKING),
});
export type FeeSettings = z.infer<typeof FeeSettingsSchema>;
/** Default before a school chooses: approval needed, concessions stack. */
export const FEE_SETTINGS_DEFAULT: FeeSettings = {
  concessionApproval: true,
  concessionStacking: 'stack',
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
