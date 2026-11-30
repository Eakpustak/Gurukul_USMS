import { z } from 'zod';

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
