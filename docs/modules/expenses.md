# Module: `expenses` — Expenses

- **Status:** Complete: slice 1 done (categories, approval limit, expenses with bills, approval above the limit, cancel with a reason, month totals by category, CSV)
- **Phase:** 8 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** money
- **Depends on:** `core.settings`, `core.rbac`, `core.files`, `core.notifications` · **Used by:** `reports` (income vs expense, `countedExpenses`)

## 1. Purpose

What the school spends, kept as numbered vouchers with their bills, so the principal knows where money went and big spends are approved before they count. Fees show money in; this module shows money out (with salaries from payroll) for the income vs expense view.

## 2. Users & stories

- As the **accountant**, I want to record each payment the school makes, with the bill, the category and how it was paid.
- As the **principal**, I want to approve anything above an amount I set, and see each month's spending by category.
- As the **accountant**, I want to cancel a mistake with a reason instead of deleting it.

## 3. Scope

**In:** school categories (8 starters, own ones, renamed or stopped, never deleted); the principal's approval limit (₹5,000 to start); expenses with date (not in the future), category, payee, what for, amount, mode (cash / bank / UPI / cheque with a reference unless cash) and an optional bill (photo or PDF ≤ 5 MB); voucher numbers 1, 2, 3… per school; above the limit **waiting for approval** (principals told), approve or decline with a reason (recorder told); at or below the limit **counted** at once; cancel a pending or counted one with a reason; a month's list with filters, totals by category and a CSV.

**Out (for now):** budgets per category, vendors as records, petty cash book and advances, GST input credit, editing an expense (cancel and record again).

## 4. Screens

| Screen                                 | Role(s)                                          | Notes                                                               |
| -------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------- |
| Expenses (`/expenses`)                 | accountant (record, cancel), principal (approve) | Month, status filter, totals by category, CSV, record with the bill |
| Categories & limit (`/expenses/setup`) | accountant (categories), principal (limit)       | Starters, add / rename / stop using; the approval limit             |

## 5. Data

`exp_settings` one per school: `approval_limit_paise` (0–₹10,00,000; default ₹5,000), `updated_by`.

`exp_categories(name 2–60 unique per school ignoring case, active)`.

`exp_expenses(voucher_no unique per school (advisory lock), spent_on, category_id → exp_categories, payee 2–120, description ≤ 300, amount_paise ₹1–₹10,00,000, mode cash|bank|upi|cheque, ref (1–40 unless cash), bill_file_id (core.files, kind document), status pending|counted|declined|cancelled, recorded_by/at, decided_by/at, decision_note (≥ 3 when declined), cancelled_by/at, cancel_reason 3–300)`.

All: school_id + RLS; `DELETE` revoked on all three.

## 6. API

| Method & path                                                            | Permission                 | Notes                                                                                |
| ------------------------------------------------------------------------ | -------------------------- | ------------------------------------------------------------------------------------ |
| `GET /api/v1/expenses/setup`                                             | `expenses:expense:read`    | Categories (with `used`), the limit, what the caller may change                      |
| `POST /categories/starters` · `POST /categories` · `PUT /categories/:id` | `expenses:category:manage` | Name taken → 400 `name`                                                              |
| `PUT /settings`                                                          | `expenses:settings:manage` | `{ approvalLimitPaise }`                                                             |
| `GET /?month=&status=&categoryId=` · `GET /export.csv?month=`            | `expenses:expense:read`    | List with totals (counted, pending, by category); CSV of the month                   |
| `POST /`                                                                 | `expenses:expense:record`  | `{ spentOn, categoryId, payee, description?, amountPaise, mode, ref?, bill? }` → 201 |
| `POST /:id/approve` · `POST /:id/decline`                                | `expenses:expense:approve` | Pending only (409); decline needs a note; not one's own (403)                        |
| `POST /:id/cancel`                                                       | `expenses:expense:record`  | Pending or counted, `{ reason }`                                                     |

## 7. Permissions

| Key                        | Meaning                           | Default roles         |
| -------------------------- | --------------------------------- | --------------------- |
| `expenses:expense:read`    | See expenses and bills            | Accountant, principal |
| `expenses:expense:record`  | Record and cancel                 | Accountant            |
| `expenses:expense:approve` | Approve / decline above the limit | Principal             |
| `expenses:category:manage` | Categories                        | Accountant            |
| `expenses:settings:manage` | The approval limit                | Principal             |

## 8. Events

**Publishes:** none (in-app notifications `expenses.expense.pending` to principals, `expenses.expense.approved|declined` to the recorder). **Subscribes:** none. **Public API:** `countedExpenses(db, from, to)` (date, category, amount of counted expenses).

## 9. Flags & settings

| Flag/Setting   | Default | Meaning                           |
| -------------- | ------- | --------------------------------- |
| module         | off     | The school turns Expenses on.     |
| approval limit | ₹5,000  | Above it, the principal approves. |

## 10. Jobs / integrations

None.

## 11. Dashboard widgets & ⌘K commands

⌘K: **Expenses**, **Record an expense**, **Expense categories**.

## 12. Acceptance criteria

- [x] Starter categories once; a name used twice (any case) is refused; only the accountant manages categories, only the principal sets the limit; the office can't see expenses.
- [x] At or below the limit an expense counts at once with its bill and voucher number; a reference is needed unless cash; no future dates.
- [x] Above the limit it waits, the principal is told; approving counts it and tells the recorder; deciding twice is 409; declining needs a reason and never counts.
- [x] Cancelling with a reason stops it counting and keeps it on the list; audited; the CSV has every expense of the month.
- [x] Nobody approves an expense they recorded.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-18)

1. **Recording and approval:** the accountant records each expense with a bill photo, a school-defined category and how it was paid (cash / bank / UPI / cheque). At or below a limit the school sets it counts straight away; above it the principal must approve.
2. **Corrections:** cancel with a reason, never delete.

Chosen with slice 1 (2026-12-18), within the above:

3. The limit is the principal's setting (₹5,000 to start); an amount equal to the limit counts at once.
4. Voucher numbers run 1, 2, 3… per school, never reused (cancelled ones keep theirs).
5. The bill is optional (a photo or PDF up to 5 MB) so a small cash spend without a bill can still be recorded; the list shows which have one.
6. A declined expense needs a reason; nobody approves an expense they recorded.
7. Counted expenses are counted on their date (cash basis) in the income vs expense view.

## 14. Changelog

- 0.1.0 — slice 1: categories, limit, expenses with bills, approval, cancel, totals, CSV.
