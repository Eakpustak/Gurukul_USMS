/** Permission keys of expenses, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Expenses (Phase 8, docs/modules/expenses.md; rules decided 2026-12-18 in §13). */
export const EXPENSES_PERMISSIONS = {
  read: 'expenses:expense:read',
  record: 'expenses:expense:record',
  approve: 'expenses:expense:approve',
  categoryManage: 'expenses:category:manage',
  settingsManage: 'expenses:settings:manage',
} as const;
