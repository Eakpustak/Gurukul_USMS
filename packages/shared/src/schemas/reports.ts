import { z } from 'zod';

/** Reports (Phase 8, docs/modules/reports.md; rules decided 2026-12-18 in §13). */
export const REPORTS_PERMISSIONS = {
  finance: 'reports:finance:read',
} as const;

export const REPORT_KINDS = ['income-expense'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');
export const REPORT_MAX_MONTHS = 24;

export const IncomeExpenseQuerySchema = z
  .object({ from: Month, to: Month })
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'Must be on or after from' });
export type IncomeExpenseQuery = z.infer<typeof IncomeExpenseQuerySchema>;

const Money = z.number().int();
export const IncomeExpenseMonthSchema = z.object({
  month: z.string(),
  income: z.object({ feesPaise: Money, cancelledPaise: Money, netPaise: Money }),
  expense: z.object({
    byCategory: z.array(z.object({ name: z.string(), paise: Money })),
    expensesPaise: Money,
    salariesPaise: Money,
    /** The school's own PF and ESI share on approved payroll. */
    employerPaise: Money,
    feeRefundsPaise: Money,
    totalPaise: Money,
  }),
  netPaise: Money,
});
export type IncomeExpenseMonth = z.infer<typeof IncomeExpenseMonthSchema>;

export const IncomeExpenseSchema = z.object({
  from: z.string(),
  to: z.string(),
  /** Which modules fed the report (a module that is off adds nothing). */
  sources: z.object({ fees: z.boolean(), expenses: z.boolean(), payroll: z.boolean() }),
  months: z.array(IncomeExpenseMonthSchema),
  totals: IncomeExpenseMonthSchema.omit({ month: true }),
});
export type IncomeExpense = z.infer<typeof IncomeExpenseSchema>;

export const SavedReportInputSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(60),
  kind: z.enum(REPORT_KINDS),
  filters: IncomeExpenseQuerySchema,
});
export type SavedReportInput = z.input<typeof SavedReportInputSchema>;

export const SavedReportSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(REPORT_KINDS),
  filters: z.object({ from: z.string(), to: z.string() }),
  createdAt: z.string(),
});
export type SavedReport = z.infer<typeof SavedReportSchema>;
export const SavedReportsSchema = z.object({ data: z.array(SavedReportSchema) });
