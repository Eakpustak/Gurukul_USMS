import { z } from 'zod';
import { MonthSchema } from './attendance.js';

/** Payroll (docs/modules/payroll.md): pay heads, salary templates, each person's salary. */
export const PAYROLL_PERMISSIONS = {
  /** See pay heads, templates and salaries. */
  salaryRead: 'payroll:salary:read',
  /** Add and change pay heads and salary templates. */
  setupManage: 'payroll:setup:manage',
  /** Set and change staff salaries. */
  salaryManage: 'payroll:salary:manage',
} as const;

const squash = (s: string) => s.trim().replace(/\s+/g, ' ');
const text = (min: number, max: number, msg = 'Required') =>
  z
    .string()
    .transform(squash)
    .pipe(z.string().min(min, msg).max(max, `Up to ${max} characters`));
const opt = (max: number) =>
  z
    .string()
    .transform(squash)
    .pipe(z.string().max(max, `Up to ${max} characters`))
    .transform((s) => s || null)
    .nullable()
    .optional();

export const PAY_HEAD_KINDS = ['earning', 'deduction'] as const;
export type PayHeadKind = (typeof PAY_HEAD_KINDS)[number];
export const PAY_HEAD_CALCS = ['fixed', 'percent'] as const;
export type PayHeadCalc = (typeof PAY_HEAD_CALCS)[number];

// ---------- Heads ----------

export const PayHeadInputSchema = z.object({
  name: text(1, 40, 'Enter a name'),
  kind: z.enum(PAY_HEAD_KINDS),
  calc: z.enum(PAY_HEAD_CALCS),
  active: z.boolean().optional(),
});
export type PayHeadInput = z.input<typeof PayHeadInputSchema>;
export const PayHeadSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(PAY_HEAD_KINDS),
  calc: z.enum(PAY_HEAD_CALCS),
  isBasic: z.boolean(),
  active: z.boolean(),
  /** Used by a template or salary: kind and calc can't change. */
  used: z.boolean(),
});
export type PayHead = z.infer<typeof PayHeadSchema>;

// ---------- Lines ----------

/** One head's value: a fixed amount in paise, or basis points of Basic (4000 = 40 %). */
export const PayLineInputSchema = z
  .object({
    headId: z.uuid(),
    amountPaise: z.number().int().min(0).max(100_000_000).nullable().optional(),
    percentBp: z
      .number()
      .int()
      .min(1, 'More than 0 %')
      .max(10_000, 'Up to 100 %')
      .nullable()
      .optional(),
  })
  .refine((l) => (l.amountPaise == null) !== (l.percentBp == null), {
    path: ['amountPaise'],
    message: 'Enter an amount or a %',
  });
export type PayLineInput = z.input<typeof PayLineInputSchema>;
const Lines = z
  .array(PayLineInputSchema)
  .max(40)
  .refine((ls) => new Set(ls.map((l) => l.headId)).size === ls.length, {
    message: 'Each head once',
  });

export const PayLineSchema = z.object({
  headId: z.uuid(),
  name: z.string(),
  kind: z.enum(PAY_HEAD_KINDS),
  calc: z.enum(PAY_HEAD_CALCS),
  isBasic: z.boolean(),
  amountPaise: z.number().int().nullable(),
  percentBp: z.number().int().nullable(),
  /** Worked out for the month: % of Basic rounded to the rupee. */
  valuePaise: z.number().int(),
});
export type PayLine = z.infer<typeof PayLineSchema>;

/**
 * Works a salary's lines out on its Basic (payroll.md §13 (6)): % lines rounded to the nearest
 * rupee. Shared so the salary dialog shows the same figures the server stores.
 */
export function payTotals<
  L extends {
    kind: PayHeadKind;
    isBasic: boolean;
    amountPaise: number | null;
    percentBp: number | null;
  },
>(lines: L[]) {
  const basic = lines.find((l) => l.isBasic)?.amountPaise ?? 0;
  const worked = lines.map((l) => ({
    ...l,
    valuePaise:
      l.amountPaise != null
        ? l.amountPaise
        : Math.round((basic * (l.percentBp ?? 0)) / 10_000 / 100) * 100,
  }));
  const sum = (k: PayHeadKind) =>
    worked.filter((l) => l.kind === k).reduce((n, l) => n + l.valuePaise, 0);
  const grossPaise = sum('earning');
  const deductionsPaise = sum('deduction');
  return {
    lines: worked,
    basicPaise: basic,
    grossPaise,
    deductionsPaise,
    netPaise: grossPaise - deductionsPaise,
  };
}

// ---------- Templates ----------

export const PayTemplateInputSchema = z.object({
  name: text(1, 40, 'Enter a name'),
  active: z.boolean().optional(),
  lines: Lines,
});
export type PayTemplateInput = z.input<typeof PayTemplateInputSchema>;
export const PayTemplateSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  active: z.boolean(),
  lines: z.array(PayLineSchema),
  grossPaise: z.number().int(),
  netPaise: z.number().int(),
});
export type PayTemplate = z.infer<typeof PayTemplateSchema>;

export const PaySetupSchema = z.object({
  heads: z.array(PayHeadSchema),
  templates: z.array(PayTemplateSchema),
  canManage: z.boolean(),
});
export type PaySetup = z.infer<typeof PaySetupSchema>;

// ---------- Salaries ----------

export const PaySalaryInputSchema = z.object({
  staffId: z.uuid(),
  fromMonth: MonthSchema,
  templateId: z.uuid().nullable().optional(),
  note: opt(300),
  lines: Lines,
});
export type PaySalaryInput = z.input<typeof PaySalaryInputSchema>;
export const PaySalaryUpdateSchema = PaySalaryInputSchema.omit({ staffId: true, fromMonth: true });
export type PaySalaryUpdate = z.input<typeof PaySalaryUpdateSchema>;

export const PaySalarySchema = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  fromMonth: z.string(),
  template: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  note: z.string().nullable(),
  lines: z.array(PayLineSchema),
  grossPaise: z.number().int(),
  deductionsPaise: z.number().int(),
  netPaise: z.number().int(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
});
export type PaySalary = z.infer<typeof PaySalarySchema>;

const PayStaffSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  designation: z.string(),
  employeeCode: z.string(),
});
export const PaySalariesQuerySchema = z.object({ month: MonthSchema.optional() });
export const PaySalariesSchema = z.object({
  month: z.string(),
  data: z.array(z.object({ staff: PayStaffSchema, salary: PaySalarySchema.nullable() })),
  totals: z.object({
    staff: z.number().int(),
    withSalary: z.number().int(),
    grossPaise: z.number().int(),
    netPaise: z.number().int(),
  }),
  canManage: z.boolean(),
});
export type PaySalaries = z.infer<typeof PaySalariesSchema>;
export const PaySalaryHistorySchema = z.object({
  staff: PayStaffSchema,
  data: z.array(PaySalarySchema),
});
export type PaySalaryHistory = z.infer<typeof PaySalaryHistorySchema>;
