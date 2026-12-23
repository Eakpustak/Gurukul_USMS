# Module: `reports` — Reports

- **Status:** In progress: slice 1 done (income vs expense on a cash basis by month and financial year, CSV, saved reports)
- **Phase:** 8 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** insight
- **Depends on:** `core.settings`, `core.rbac` · **Optional with:** `fees`, `expenses`, `payroll` · **Used by:** —

## 1. Purpose

One place for the principal and accountant to see whether the school's money in covers its money out, month by month, from data the other modules already keep. It is a management view, not accounts: no ledgers, no accruals.

## 2. Users & stories

- As the **principal**, I want each month's income, expense and surplus for the financial year.
- As the **accountant**, I want to download it as CSV for the auditor, and to reopen the same view later.

## 3. Scope

**In:** income vs expense for 1–24 months: income = fee receipts on their day less cancellations on theirs; expense = counted expenses on their date by category + approved / paid payroll net pay + the school's PF / ESI share in the run's month + fee credit refunds paid on their day; totals; month and financial-year (April–March) views; CSV in rupees; each person's saved reports (name + filters) to reopen or remove.

**Out (for now):** emailed / scheduled reports (reports v2), analytics dashboards with trends across months, years and classes for attendance, results and fee collection (PRD FR-R-03, P2), other report kinds (attendance, fees by class) as saved reports, budgets vs actual, accrual view (dues raised), bank balances.

## 4. Screens

| Screen                         | Role(s)               | Notes                                                              |
| ------------------------------ | --------------------- | ------------------------------------------------------------------ |
| Income vs expense (`/reports`) | principal, accountant | Year / Month, summary, breakdown, months table, CSV, saved reports |

## 5. Data

`rep_saved(user_id, name 2–60 unique per person ignoring case, kind income-expense, filters jsonb {from, to}, created_at)`. School id + RLS. A saved report is a view, not a record: its owner can remove it (audited). The report itself stores nothing: it reads fees `feeMoneyByDay`, expenses `countedExpenses` and payroll `payrollCosts`.

## 6. API

| Method & path                                                     | Permission             | Notes                                                                    |
| ----------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------ |
| `GET /api/v1/reports/income-expense?from=YYYY-MM&to=YYYY-MM`      | `reports:finance:read` | Months with income, expense by kind and category, net; totals; `sources` |
| `GET /api/v1/reports/income-expense.csv?from=&to=`                | `reports:finance:read` | One row a month + Total, in rupees                                       |
| `GET /api/v1/reports/saved` · `POST /saved` · `DELETE /saved/:id` | `reports:finance:read` | Own only; someone else's → 404; name taken → 400                         |

## 7. Permissions

| Key                    | Meaning                             | Default roles         |
| ---------------------- | ----------------------------------- | --------------------- |
| `reports:finance:read` | Income vs expense and saved reports | Principal, accountant |

## 8. Events

None. Audit `reports.saved.create` / `reports.saved.delete`.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                      |
| ------------ | ------- | ---------------------------- |
| module       | off     | The school turns Reports on. |

## 10. Jobs / integrations

None.

## 11. Dashboard widgets & ⌘K commands

⌘K: **Income vs expense**.

## 12. Acceptance criteria

- [x] Counted expenses on their date and approved payroll (net + school PF / ESI) in its month; waiting / cancelled expenses and unapproved runs left out.
- [x] Fee receipts on their day, cancellations on theirs (phase 8 exit test).
- [x] Only principal and accountant; 1–24 months; CSV with a Total row.
- [x] A module that is off adds nothing and is named in `sources`.
- [x] Saved reports are each person's own; reopen with their filters; remove.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-18)

1. Cash basis by month. Income = fee money received, by receipt date, with cancellations on their own day.
2. Expense = counted expenses on their date + salaries of approved payroll runs (net pay plus the school's PF / ESI share) in their month.
3. Monthly and year views, CSV; the principal and accountant see it.
4. Saved reports reopen with their filters; no emailed schedules yet.

Chosen with slice 1 (2026-12-18), within the above:

5. The year is the financial year, April to March.
6. Fee credit refunds paid back to payers count as an expense on the day they were paid (cash out); refunds made by cancelling a receipt are already a cancellation.
7. Salaries count in the payroll month once the run is approved (or paid), not on the day money left the bank.
8. Saved reports are personal; a person removes their own.

## 14. Changelog

- 0.1.0 — slice 1: income vs expense, CSV, saved reports.
