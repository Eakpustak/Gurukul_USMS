# Module: `fees` — Fees & Payments

- **Status:** Slices 1–2 built (off by default)
- **Phase:** 3 · **Owner:** EakPustak · **Version:** 0.2.0
- **Group:** money
- **Depends on:** `academics`, `students`, `core.settings`, `core.rbac`

## 1. Purpose

Fee collection fully digital (PHASES.md Phase 3). Slice 1 lays the base everything else reads: **what** the school charges for (fee heads) and **how much** each class pays per charge in an academic year (class fee structures). Slice 2 adds **when** it falls due: each year's installments (name + due date) and which of each head's charges every installment collects. Dues, concessions, collection, receipts and reconciliation build on this in later slices. Money is integer paise (ADR-007).

## 2. Users & stories

- As the **accountant**, I want to list the school's fee heads (tuition monthly, admission fee on joining, exam fee every half-year, caution money refundable) once, so that every class uses the same names.
- As the **accountant**, I want to set each class's amounts for the year and see the yearly total, copying from a similar class, so that setting up 15 classes is quick.
- As the **accountant**, I want to retire a head without losing what classes already charged, so that last year's structure stays correct.
- As the **accountant**, I want to set this year's installments (monthly on the 10th, or quarterly) in one go and say which charges each collects, so that every class's amount per due date is known before collection starts.
- As **office staff / principal**, I want to see the structure, so that I can answer a parent's "how much is Class 6?" without asking the accountant.

## 3. Scope

**In (slice 1):** fee heads (name, how often, refundable, archive/restore, delete when unused); one structure per class per academic year (amount per charge for each head it charges); yearly total; year switcher; audit on every write; live refresh.
**In (slice 2):** installments per academic year (name, due date; quick setup monthly / quarterly / half-yearly / yearly); each head's charges per installment, adding up to its charges per year; every class's amount per installment; audit, live refresh.
**Out (next slices):** student categories (RTE, staff ward) and concessions, dues generation and the student ledger, late fine, counter collection with receipt PDF and receipt series, cancel/refund, day-end cashbook and reconciliation, online payments (`fees.online_payments`), parent fee view, reports, fee opening-balance import.

## 4. Screens

| Screen                                   | Role(s)                                               | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fee structure (`/fees/structure`, `g f`) | `fees:structure:read` (principal, office, accountant) | **Fee heads** card: name, refundable/archived badges, how often, classes charging it; edit, archive/restore, delete (only when no class charges it). **Class fees · year** card: every class of the year in ladder order × the year's heads (amount per charge, "—" when not charged) and **Per year**. Year picker when there is more than one. Empty states for no year, no classes, no heads.                                                                                                                         |
| Add / edit fee head (sheet)              | `fees:structure:write` (accountant)                   | Name (2–60, unique in any case), how often, refundable. Changing how often warns that it changes the yearly total of the classes charging it.                                                                                                                                                                                                                                                                                                                                                                            |
| Installments (`/fees/installments`)      | `fees:structure:read`                                 | **Installments · year**: name, due on, heads in it; edit/delete. Empty year → **quick setup** (collect every month / quarter / half-year / once, due on day 1–28) or add one at a time. **Charges in each installment**: heads × installments (×N or —) with a status (Planned / N of M / Not planned). **What each class pays**: classes × installments in ₹, **Not placed** column when some head isn't planned, per-year total. Year picker. Linked from the fee structure page; ⌘K "Fee installments and due dates". |
| Add / edit installment (sheet)           | `fees:structure:write`                                | Name (1–40, unique in the year in any case), due date (date input bounded to the year, or up to 3 months before it starts). Delete warns how many heads have charges in it.                                                                                                                                                                                                                                                                                                                                              |
| Place a head's charges (sheet)           | `fees:structure:write`                                | One whole-number field (0–12) per installment; **Spread evenly** (earliest installments get the extra), **Clear**; live "N of M charges placed". Must add up to the head's charges per year, or be all empty (off the plan).                                                                                                                                                                                                                                                                                             |
| Class fees (sheet)                       | `fees:structure:write`                                | One ₹ field per active head (plus archived heads this class already charges); empty = not charged. Hint shows the yearly amount for repeated heads. **Copy from another class** fills the fields (not saved until **Save fees**). Live per-year total.                                                                                                                                                                                                                                                                   |

## 5. Data

- **`fees_heads`** (migration `fee_structures`): `id`, `school_id`, `name` (2–60; unique per school on `lower(name)`), `frequency` (`once | annual | half_yearly | quarterly | monthly`, DB check), `refundable`, `active`, `created_by`, `updated_by`, `created_at`, `updated_at`. RLS.
- **`fees_structures`**: `id`, `school_id`, `class_id` (FK `classes`, **ON DELETE CASCADE**; the class carries the academic year), `created_by`, `updated_by`, `created_at`, `updated_at`. Unique `(school_id, class_id)`. RLS.
- **`fees_structure_items`**: `id`, `school_id`, `structure_id` (FK, cascade), `head_id` (FK `fees_heads`, restrict), `amount_paise` (int, 1 … 1,00,00,000 = ₹10,00,000 per charge, DB check). Unique `(structure_id, head_id)`; index `head_id`. RLS.
- Saving a class with no items removes its structure. Deleting a class (academics) removes its structure; once dues exist (later slice) that will need a guard.
- `once` and `annual` both count once in the yearly total; the difference (joining only vs every year) matters when dues are generated.
- **`fees_installments`** (migration `fee_installments`): `id`, `school_id`, `academic_year_id` (FK, restrict), `name` (1–40; unique per school + year on `lower(name)`), `due_on` (date), `created_by`, `updated_by`, timestamps. Index `(academic_year_id, due_on)`. RLS. Up to 24 per year.
- **`fees_head_installments`**: `id`, `school_id`, `installment_id` (FK, cascade), `head_id` (FK, cascade: deleting an unused head drops its plan), `periods` (int 1–12, DB check): how many of the head's charges this installment collects. Unique `(installment_id, head_id)`; index `head_id`. RLS.
- **Amount due per installment** = amount per charge × charges in it, summed over the class's heads (`installmentDues`). Nothing is divided, so no rounding rule is needed. A head is _planned_ when its charges in the year's installments add up to its charges per year (`FEE_PERIODS_PER_YEAR`); otherwise its whole yearly amount is _not placed_. Always: sum of dues + not placed = yearly total.
- A head's plan is per year (installments belong to a year); changing a head's frequency leaves its plans unplanned until the accountant places it again.

## 6. API

All routes need sign-in; module off → `403 MODULE_DISABLED`.

| Method & path                          | Permission             | Notes                                                                                                                                                                                                                                                                                              |
| -------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/fees/heads`               | `fees:structure:read`  | `{ data: FeeHead[] }` by name, archived included.                                                                                                                                                                                                                                                  |
| `POST /api/v1/fees/heads`              | `fees:structure:write` | `{ name, frequency, refundable? }` → 201. Same name in any case → 400 on `name`. More than 50 heads → 409.                                                                                                                                                                                         |
| `PATCH /api/v1/fees/heads/:id`         | `fees:structure:write` | Any of `{ name, frequency, refundable, active }`.                                                                                                                                                                                                                                                  |
| `DELETE /api/v1/fees/heads/:id`        | `fees:structure:write` | `{ ok: true }`; a head any class (any year) charges → 409 "archive it instead".                                                                                                                                                                                                                    |
| `GET /api/v1/fees/structures?yearId=`  | `fees:structure:read`  | `{ year, years, heads, classes: FeeClass[], canManage }`. Default: current year; unknown year → 404; no year → `year: null`, no classes. `heads` = active heads plus archived ones a class charges this year.                                                                                      |
| `PUT /api/v1/fees/structures/:classId` | `fees:structure:write` | `{ items: [{ headId, amountPaise }] }` replaces the class's structure → `FeeClass`. Not whole paise, ≤ 0, > ₹10,00,000, a head twice, an unknown head, or an archived head the class doesn't already charge → 400 (`items.N.headId`). Unknown class → 404. Same items as now → no write, no audit. |

`FeeHead` = `{ id, name, frequency, refundable, active, classCount, updatedAt }`. `FeeClass` = `{ classId, label, items: [{ headId, amountPaise }], yearlyPaise, updatedAt }` (items by head id). Audit actions `fees.head.create|update|delete` (name, frequency, refundable, active) and `fees.structure.update` (entity = class id; before/after: class label, year id, items). SSE `fees.changed {}`.

Shared helpers (`@usms/shared`): `formatPaise` (₹ with Indian grouping), `parseRupees` (typed rupees → paise, string-based, ≤ 2 decimals), `paiseToInput`, `yearlyPaise`, `FEE_PERIODS_PER_YEAR`.

**Slice 2: installment plans**

| Method & path                                | Permission             | Notes                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/fees/plan?yearId=`              | `fees:structure:read`  | `FeePlan` = `{ year: { id, label, startDate, endDate } \| null, years, installments: FeeInstallment[], heads: FeePlanHead[], classes: FeeClassDues[], canManage }`. Default current year; unknown → 404. Installments by due date then name.                                                                                       |
| `POST /api/v1/fees/installments`             | `fees:structure:write` | `{ yearId, name, dueOn }` → 201 `FeeInstallment`. Due date outside the year (allowing 92 days before it starts) → 400 on `dueOn`; same name in the year (any case) → 400 on `name`; 25th → 409; unknown year → 404.                                                                                                                |
| `POST /api/v1/fees/installments/quick-setup` | `fees:structure:write` | `{ yearId, every: month\|quarter\|half_year\|year, dueDay: 1–28 }` → 201 `FeePlan`. One per month / quarter / half-year from the year's first month (names "April 2026", "Q1 (Apr–Jun)", "Half 1 (Apr–Sep)", "Whole year (Apr–Mar)"), due on `dueDay` of its first month, never after the year ends. Year with installments → 409. |
| `PATCH /api/v1/fees/installments/:id`        | `fees:structure:write` | Any of `{ name, dueOn }`, same checks.                                                                                                                                                                                                                                                                                             |
| `DELETE /api/v1/fees/installments/:id`       | `fees:structure:write` | `{ ok: true }`; removes the charges planned in it.                                                                                                                                                                                                                                                                                 |
| `PUT /api/v1/fees/plan/:headId`              | `fees:structure:write` | `{ yearId, installments: [{ installmentId, periods 1–12 }] }` → `FeePlan`. An installment of another year → 400 `installments.N.installmentId`; charges not adding up to the head's charges per year → 400 on `installments`; empty list = off the plan. Same plan as now → no write, no audit.                                    |

`FeeInstallment` = `{ id, name, dueOn, headCount, updatedAt }`. `FeePlanHead` = `FeeHead` + `{ periodsPerYear, plan: [{ installmentId, periods }], plannedPeriods }`. `FeeClassDues` = `{ classId, label, dues: [{ installmentId, amountPaise }], yearlyPaise, unplannedPaise }`. Audit `fees.installment.create|update|delete` (name, dueOn, yearId; delete adds the heads' charges) and `fees.plan.update` (entity `fee_head`; before/after: head, year id, installments). Shared `installmentDues`, `spreadPeriods`.

## 7. Permissions

| Key                    | Meaning                                       | Defaults                           |
| ---------------------- | --------------------------------------------- | ---------------------------------- |
| `fees:structure:read`  | See fee heads and class fee structures        | principal, admin_staff, accountant |
| `fees:structure:write` | Add and change fee heads and class structures | accountant                         |

Super Admin has everything. Existing roles receive the defaults once at boot.

## 8. Events

**Publishes:** none yet (planned `fees.payment.received`, `fees.dues.generated`). **Subscribes:** none.

## 9. Flags & settings

None in slice 1. Planned: `fees.online_payments` (off), `fees.late_fine`.

## 10. Jobs / integrations

None. Uses `academics.listYearClasses|getClass` and `core.settings.listAcademicYears|getAcademicYear`.

## 11. Dashboard widgets & ⌘K commands

Sidebar **Fees** (`g f`); ⌘K "Fee structure", "Fee installments and due dates". No widget yet (planned `fees.collection-today`, `fees.defaulters`).

## 12. Acceptance criteria

- [x] The accountant adds heads; a duplicate name (any case/spacing) is refused on the field.
- [x] Class amounts are saved in whole paise with the yearly total (monthly × 12, quarterly × 4, half-yearly × 2); fractions, zero, over ₹10,00,000 and repeated heads are refused.
- [x] Office and principal can read but not change; teachers and parents get 403.
- [x] A head in use can't be deleted, only archived; archived heads stay on the classes that charge them and can't be added elsewhere.
- [x] Every write is audited with before/after; saving the same structure again leaves no entry.
- [x] Deleting a class removes its structure; module off → 403 `MODULE_DISABLED`.
- [x] Slice 2: the accountant adds a year's installments (by hand or quick setup); due dates outside the year (beyond 3 months early) and duplicate names in the year are refused; another year can reuse a name.
- [x] A head's charges per installment must be whole, 1–12, in the year's installments, and add up to its charges per year; a class's amount per installment = amount × charges, and the installments add up to the yearly total to the paisa.
- [x] Heads not (fully) planned show as Not placed; changing a head's frequency unplans it until fixed.
- [x] Deleting an installment removes its charges; every write audited; re-saving the same plan leaves no entry; office reads, teachers 403.

## 13. Decisions and open questions

**Decided 2026-11-30** (product owner; money rules for the next slices):

1. **Installments and due dates: a plan the school defines.** Each academic year the accountant sets up an installment plan (a name and a due date for each installment, e.g. "April", "Q2"), and each fee head says which installments it falls in. No fixed monthly or quarterly pattern is built in.
2. **Late fine: the school chooses the rule.** All three are supported as a per-school setting: a flat amount **per day** late, a flat amount **once** after the due date, or a flat amount **per month (or part month)** late. A grace period (days) and an optional cap per installment go with it. Flag `fees.late_fine` turns it on or off.
3. **Concessions: everything, with the school's rules.** Kinds: sibling, staff ward, RTE, merit, other. Each is a **₹ amount or a %** on the heads chosen, with a reason. Whether a concession needs the principal's approval before it applies is a per-school setting (approval needed, or the accountant's entry applies at once; audited either way).
4. **Several concessions on one head: the school chooses.** Per-school setting: **stack** them (percentages on the full amount first, then flat amounts, never below ₹0) or apply **only the biggest**.
5. **Receipt numbers: one school-wide series that restarts each academic year**, e.g. `2026-27/000123`. The pattern is editable in Settings → Numbering (`core.settings` number series). Receipts are never deleted; a cancelled receipt keeps its number.
6. **Payments: every mode.** Counter collection (cash, UPI to the school's QR, cheque, card, bank transfer) recorded by the accountant, and online payment through a **gateway adapter** with Razorpay, Cashfree and PhonePe PG behind one `PaymentGateway` interface (API.md §integrations). Each school picks its gateway and enters its keys; online payments stay behind `fees.online_payments` (off by default) and get sandbox tests per provider.

**Decided in slice 2** (follows from 1, no new money rule): an installment collects a whole number of a head's charges, so the amount due is amount per charge × charges and nothing is ever split or rounded. A school that wants a different amount per installment sets the head's frequency to match (e.g. a quarterly head).

**Still open:**

- Do structures need a **student category** (e.g. new vs existing students) beyond the class, or do concessions cover it? (The `once` frequency already covers the admission fee for new students.)
