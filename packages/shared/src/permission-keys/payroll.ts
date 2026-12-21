/** Permission keys of payroll, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Payroll (docs/modules/payroll.md): pay heads, salary templates, each person's salary. */
export const PAYROLL_PERMISSIONS = {
  /** See pay heads, templates and salaries. */
  salaryRead: 'payroll:salary:read',
  /** Add and change pay heads and salary templates. */
  setupManage: 'payroll:setup:manage',
  /** Set and change staff salaries. */
  salaryManage: 'payroll:salary:manage',
  /** Prepare a month's run: refresh, TDS / PT, send for approval (slice 3). */
  runPrepare: 'payroll:run:prepare',
  /** Approve (lock) or reopen a month's run (slice 3). */
  runApprove: 'payroll:run:approve',
  /** One's own payslips (scope own-record; slice 3). */
  payslipOwn: 'payroll:payslip:own',
  /** Bank file and marking an approved month paid (slice 4). */
  runPay: 'payroll:run:pay',
} as const;
