import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

export const FEES_PERMISSIONS = {
  /** See fee heads and class fee structures. */
  structureRead: 'fees:structure:read',
  /** Add and change fee heads and class fee structures. */
  structureWrite: 'fees:structure:write',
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
