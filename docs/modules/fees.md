# Module: `fees` — Fees & Payments

- **Status:** Slice 1 built (off by default)
- **Phase:** 3 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** money
- **Depends on:** `academics`, `students`, `core.settings`, `core.rbac`

## 1. Purpose

Fee collection fully digital (PHASES.md Phase 3). Slice 1 lays the base everything else reads: **what** the school charges for (fee heads) and **how much** each class pays per charge in an academic year (class fee structures). Dues, installments, concessions, collection, receipts and reconciliation build on this in later slices. Money is integer paise (ADR-007).

## 2. Users & stories

- As the **accountant**, I want to list the school's fee heads (tuition monthly, admission fee on joining, exam fee every half-year, caution money refundable) once, so that every class uses the same names.
- As the **accountant**, I want to set each class's amounts for the year and see the yearly total, copying from a similar class, so that setting up 15 classes is quick.
- As the **accountant**, I want to retire a head without losing what classes already charged, so that last year's structure stays correct.
- As **office staff / principal**, I want to see the structure, so that I can answer a parent's "how much is Class 6?" without asking the accountant.

## 3. Scope

**In (slice 1):** fee heads (name, how often, refundable, archive/restore, delete when unused); one structure per class per academic year (amount per charge for each head it charges); yearly total; year switcher; audit on every write; live refresh.
**Out (next slices):** installments and due dates (`due_rule`), student categories (RTE, staff ward) and concessions, dues generation and the student ledger, late fine, counter collection with receipt PDF and receipt series, cancel/refund, day-end cashbook and reconciliation, online payments (`fees.online_payments`), parent fee view, reports, fee opening-balance import.

## 4. Screens

| Screen                                   | Role(s)                                               | Notes                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fee structure (`/fees/structure`, `g f`) | `fees:structure:read` (principal, office, accountant) | **Fee heads** card: name, refundable/archived badges, how often, classes charging it; edit, archive/restore, delete (only when no class charges it). **Class fees · year** card: every class of the year in ladder order × the year's heads (amount per charge, "—" when not charged) and **Per year**. Year picker when there is more than one. Empty states for no year, no classes, no heads. |
| Add / edit fee head (sheet)              | `fees:structure:write` (accountant)                   | Name (2–60, unique in any case), how often, refundable. Changing how often warns that it changes the yearly total of the classes charging it.                                                                                                                                                                                                                                                    |
| Class fees (sheet)                       | `fees:structure:write`                                | One ₹ field per active head (plus archived heads this class already charges); empty = not charged. Hint shows the yearly amount for repeated heads. **Copy from another class** fills the fields (not saved until **Save fees**). Live per-year total.                                                                                                                                           |

## 5. Data

- **`fees_heads`** (migration `fee_structures`): `id`, `school_id`, `name` (2–60; unique per school on `lower(name)`), `frequency` (`once | annual | half_yearly | quarterly | monthly`, DB check), `refundable`, `active`, `created_by`, `updated_by`, `created_at`, `updated_at`. RLS.
- **`fees_structures`**: `id`, `school_id`, `class_id` (FK `classes`, **ON DELETE CASCADE**; the class carries the academic year), `created_by`, `updated_by`, `created_at`, `updated_at`. Unique `(school_id, class_id)`. RLS.
- **`fees_structure_items`**: `id`, `school_id`, `structure_id` (FK, cascade), `head_id` (FK `fees_heads`, restrict), `amount_paise` (int, 1 … 1,00,00,000 = ₹10,00,000 per charge, DB check). Unique `(structure_id, head_id)`; index `head_id`. RLS.
- Saving a class with no items removes its structure. Deleting a class (academics) removes its structure; once dues exist (later slice) that will need a guard.
- `once` and `annual` both count once in the yearly total; the difference (joining only vs every year) matters when dues are generated.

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

None. Uses `academics.listYearClasses|getClass` and `core.settings.listAcademicYears`.

## 11. Dashboard widgets & ⌘K commands

Sidebar **Fees** (`g f`); ⌘K "Fee structure". No widget yet (planned `fees.collection-today`, `fees.defaulters`).

## 12. Acceptance criteria

- [x] The accountant adds heads; a duplicate name (any case/spacing) is refused on the field.
- [x] Class amounts are saved in whole paise with the yearly total (monthly × 12, quarterly × 4, half-yearly × 2); fractions, zero, over ₹10,00,000 and repeated heads are refused.
- [x] Office and principal can read but not change; teachers and parents get 403.
- [x] A head in use can't be deleted, only archived; archived heads stay on the classes that charge them and can't be added elsewhere.
- [x] Every write is audited with before/after; saving the same structure again leaves no entry.
- [x] Deleting a class removes its structure; module off → 403 `MODULE_DISABLED`.

## 13. Risks / open questions

Decisions needed before the next slices (PRD §12; money rules are not guessed):

1. **Installments and due dates**: does a monthly head fall due on a fixed day (e.g. 10th) for 12 months April–March, or does the school bill quarterly with monthly heads grouped?
2. **Late fine**: flat per day, flat per month, or percentage; grace days; cap?
3. **Concessions**: which kinds (sibling, staff ward, RTE, merit), flat or %, on which heads, and who approves?
4. **Receipt numbering**: one series for the school, per counter or per year (FEATURES "receipt series")?
5. **Payments gateway** (PRD §12 Q5): which provider, or offline only for v1?
6. Do structures need a **student category** (e.g. RTE, new vs existing) beyond the class, or do concessions cover it?
