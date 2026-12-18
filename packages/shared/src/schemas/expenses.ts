import { z } from 'zod';
import { MonthSchema } from './attendance.js';
import { PhotoUploadSchema } from './students.js';

/** Expenses (Phase 8, docs/modules/expenses.md; rules decided 2026-12-18 in §13). */
export const EXPENSES_PERMISSIONS = {
  read: 'expenses:expense:read',
  record: 'expenses:expense:record',
  approve: 'expenses:expense:approve',
  categoryManage: 'expenses:category:manage',
  settingsManage: 'expenses:settings:manage',
} as const;

export const EXPENSE_MODES = ['cash', 'bank', 'upi', 'cheque'] as const;
export type ExpenseMode = (typeof EXPENSE_MODES)[number];
export const EXPENSE_STATUSES = ['pending', 'counted', 'declined', 'cancelled'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

/** Starter categories a school can add with one click. */
export const EXPENSE_CATEGORY_STARTERS = [
  'Electricity and water',
  'Repairs and maintenance',
  'Stationery and printing',
  'Cleaning and housekeeping',
  'Events and functions',
  'Transport and fuel',
  'Telephone and internet',
  'Miscellaneous',
] as const;

const Date10 = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const ExpenseCategoryInputSchema = z.object({
  name: z.string().trim().min(2).max(60),
  active: z.boolean().optional(),
});
export type ExpenseCategoryInput = z.input<typeof ExpenseCategoryInputSchema>;
export const ExpenseCategorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  active: z.boolean(),
  used: z.boolean(),
});
export type ExpenseCategory = z.infer<typeof ExpenseCategorySchema>;

export const ExpenseSettingsSchema = z.object({
  /** Expenses above this wait for the principal; at or below, they count at once. */
  approvalLimitPaise: z.number().int().min(0).max(100_000_000),
});
export type ExpenseSettings = z.infer<typeof ExpenseSettingsSchema>;

export const ExpenseSetupSchema = z.object({
  categories: z.array(ExpenseCategorySchema),
  settings: ExpenseSettingsSchema,
  canManageCategories: z.boolean(),
  canManageSettings: z.boolean(),
});
export type ExpenseSetup = z.infer<typeof ExpenseSetupSchema>;

/** A bill as a photo (resized in the browser) or a PDF, up to 5 MB. */
export const ExpenseBillSchema = PhotoUploadSchema.extend({
  file: z.base64().max(Math.ceil((5 * 1024 * 1024 * 4) / 3) + 4, 'The file is larger than 5 MB'),
});

export const ExpenseInputSchema = z
  .object({
    spentOn: Date10,
    categoryId: z.uuid(),
    payee: z.string().trim().min(2).max(120),
    description: z.string().trim().max(300).nullable().optional(),
    amountPaise: z.number().int().min(100).max(100_000_000),
    mode: z.enum(EXPENSE_MODES),
    /** UTR / UPI reference / cheque number; not for cash. */
    ref: z.string().trim().max(40).nullable().optional(),
    bill: ExpenseBillSchema.nullable().optional(),
  })
  .superRefine((b, c) => {
    if (b.mode !== 'cash' && !b.ref?.trim())
      c.addIssue({
        code: 'custom',
        path: ['ref'],
        message:
          b.mode === 'cheque' ? 'Enter the cheque number' : 'Enter the transaction reference',
      });
  });
export type ExpenseInput = z.input<typeof ExpenseInputSchema>;

export const ExpenseSchema = z.object({
  id: z.uuid(),
  voucherNo: z.number().int(),
  spentOn: z.string(),
  category: z.object({ id: z.uuid(), name: z.string() }),
  payee: z.string(),
  description: z.string().nullable(),
  amountPaise: z.number().int(),
  mode: z.enum(EXPENSE_MODES),
  ref: z.string().nullable(),
  billUrl: z.string().nullable(),
  status: z.enum(EXPENSE_STATUSES),
  recordedBy: z.string().nullable(),
  recordedAt: z.string(),
  decidedBy: z.string().nullable(),
  decisionNote: z.string().nullable(),
  cancelReason: z.string().nullable(),
});
export type Expense = z.infer<typeof ExpenseSchema>;

export const ExpensesQuerySchema = z.object({
  month: MonthSchema.optional(),
  categoryId: z.uuid().optional(),
  status: z.enum(EXPENSE_STATUSES).optional(),
});
export const ExpensesListSchema = z.object({
  month: z.string(),
  data: z.array(ExpenseSchema),
  totals: z.object({
    countedPaise: z.number().int(),
    pendingPaise: z.number().int(),
    pending: z.number().int(),
    byCategory: z.array(z.object({ name: z.string(), countedPaise: z.number().int() })),
  }),
  approvalLimitPaise: z.number().int(),
  canRecord: z.boolean(),
  canApprove: z.boolean(),
});
export type ExpensesList = z.infer<typeof ExpensesListSchema>;

export const ExpenseDecisionSchema = z.object({
  note: z.string().trim().max(300).nullable().optional(),
});
export const ExpenseDeclineSchema = z.object({ note: z.string().trim().min(3).max(300) });
export const ExpenseCancelSchema = z.object({ reason: z.string().trim().min(3).max(300) });
