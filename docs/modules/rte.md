# Module: `rte` — RTE & scholarships

- **Status:** In progress (slices 1–2)
- **Phase:** 6 · **Owner:** product · **Version:** 0.2.0
- **Group:** lifecycle
- **Depends on:** `students`, `academics`, `core.settings`, `core.rbac` · **Optional with:** `fees` (the RTE concession)

## 1. Purpose

Under the Right to Education Act, a private school admits a share of its entry class (25 %) free of charge on seats the state allots, and the state pays the school back per child. Schools need to know which students are on RTE seats, make sure those students are never charged the fees RTE covers, and claim the state's reimbursement every year. Many students also get scholarships (state schemes, the National Scholarship Portal, trusts) that the office follows up. This module keeps that record.

## 2. Users & stories

- As the **office**, I want to mark a student as admitted on an RTE seat with the allotment details, so that the school's RTE register is complete.
- As the **principal**, I want RTE students to get a concession on the heads RTE covers every year, so that they are never charged tuition.
- As the **accountant**, I want to see which RTE students still lack this year's RTE concession, so that no dues are raised on them by mistake.
- Later: the office claims the state's reimbursement per year and tracks scholarships per student.

## 3. Scope

**In (slice 1, RTE students):**

- **RTE register:** mark a current student as RTE (allotment date, allotment / lottery reference, note), end RTE (date, reason; the row stays). One open RTE record per student.
- **Covered heads** (school setting, principal): the fee heads RTE covers. Suggested: heads named "tuition".
- **RTE concession per year** (with `fees` on): marking a student RTE asks fees for a concession of kind `rte`, 100 % off each charge of the covered heads the student's class is charged that year. It follows the school's concession approval rule (waits for the principal when approval is on). The register shows each student's concession for the chosen year (none / waiting / approved), and **Apply RTE concession** asks for it for everyone still without one (e.g. at the start of a new year).

**In (slice 2, RTE seats in admissions; module `admissions` 0.8.0):**

- **RTE seats per class** in the admissions seat plan (`adm_class_plans.rte_seats`, within the class's seats; 25 % suggested on screen). Shown and counted only while this module is on.
- **RTE applications:** the office ticks **RTE seat** on an application, with the allotment date and reference from the state portal (optional). RTE applications fill only the RTE seats; other applications fill the rest (seats − RTE seats). The principal can still offer beyond either. An offered application that changes class or RTE needs a free seat of the new kind.
- **Admitting** an RTE application puts the student on the RTE register for the admission's year (allotment date: the application's, or the admission date), with that year's RTE concession asked for; a student already on the register is left as is. Rules (8)–(11).

**Out (next slices):** reimbursement claims per year (slice 3), scholarships (slice 4).

## 4. Screens

| Screen                | Role(s)                                            | Notes                                                                                                                                                                                                                                                                |
| --------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RTE students (`/rte`) | `rte:student:read` (principal, office, accountant) | Year picker; table: student, admission no., class, RTE since, allotment ref, this year's RTE concession; tabs Current / Ended. **Mark as RTE** (find student, date, reference, note), **End RTE**, **Apply RTE concession** (manage). Covered heads card (settings). |

## 5. Data

- `rte_students`: `student_id` (no FK across modules), `allotted_on` date, `allotment_ref`, `note`, `ended_on`, `end_reason`, `created_by`, `ended_by`, timestamps. Partial unique index: one open record (`ended_on IS NULL`) per student. Check: ended ⇔ reason. DELETE revoked from the app role. RLS.
- `rte_settings`: one row per school, `head_ids uuid[]` (the covered heads). RLS.

## 6. API

| Endpoint                       | Permission            | Notes                                                                                                                                                                          |
| ------------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/rte?yearId&ended` | `rte:student:read`    | `{ year, years, data: RteStudent[], settings: { headIds }, heads, feesOn, counts, canManage, canSettings }`. `concession`: `off` (fees off) / `none` / `pending` / `approved`. |
| `POST /api/v1/rte`             | `rte:student:manage`  | `{ studentId, allottedOn, allotmentRef?, note? }` → 201; asks for this year's RTE concession; 409 when already RTE or not on the roll.                                         |
| `POST /api/v1/rte/:id/end`     | `rte:student:manage`  | `{ endedOn, reason }`. The concession stays (cancel it under Fees → Concessions if needed).                                                                                    |
| `POST /api/v1/rte/apply`       | `rte:student:manage`  | `{ yearId }` → `{ requested, skipped: [{ studentId, name, reason }] }`.                                                                                                        |
| `PUT /api/v1/rte/settings`     | `rte:settings:manage` | `{ headIds }`.                                                                                                                                                                 |

## 7. Permissions

| Key                   | Meaning                                    | Default roles                      |
| --------------------- | ------------------------------------------ | ---------------------------------- |
| `rte:student:read`    | See the RTE register                       | principal, admin_staff, accountant |
| `rte:student:manage`  | Mark / end RTE, ask for the RTE concession | principal, admin_staff             |
| `rte:settings:manage` | Choose the fee heads RTE covers            | principal                          |

## 8. Events

**Publishes:** none. **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting  | Default | Meaning                    |
| ------------- | ------- | -------------------------- |
| Covered heads | none    | Fee heads RTE covers fully |

## 10. Jobs / integrations

None. Fees public API: `rteConcessions`, `requestRteConcession`, `feeHeadNames`.

## 11. Dashboard widgets & ⌘K commands

⌘K "RTE students".

## 12. Acceptance criteria

- [x] Marking a student RTE asks for a 100 % `rte` concession on the covered heads their class is charged; with approval on it waits for the principal.
- [x] One open RTE record per student; ending keeps the record; records are never deleted.
- [x] Apply asks only for students without a waiting or approved RTE concession that year, and says why others were skipped (no class, no covered head charged, no covered heads set).
- [x] Without fees the register works and concessions show as off.

## 13. Risks / open questions

Decided (product owner, 2026-12-12):

1. **RTE fees:** a built-in RTE concession of 100 % on the heads the school marks as covered (usually tuition); other heads stay payable if the school charges them. Uses the existing concession and ledger.
2. **Reimbursement:** tracked per academic year: per-child amount set by the school, claim Submitted, then Received (date, amount, reference; part payments). Not a fee receipt. (Slice 3.)
3. **RTE seats:** per entry class in the admissions seat plan (25 % suggested); RTE applications fill only those; admitting one marks the student RTE. The state lottery stays outside the app. (Slice 2.)
4. **Scholarships:** school-defined schemes, tracked per student and year (Applied → Sanctioned → Received, to parent or school), no automatic fee effect. (Slice 4.)

Applied in slice 2 (2026-12-12):

8. RTE seats are part of a class's seats, not added to them; blank means none kept, and all applications share the seats as before. With no seat limit, only RTE seats are limited.
9. RTE seats count only while the RTE module is on; with it off admissions works as before and **RTE seat** can't be ticked.
10. The state's lottery stays outside the app: the office ticks the children it allotted and types the reference.
11. Admitting an RTE application into a later year marks the student RTE for that year, with that year's concession.

Applied in slice 1 (2026-12-12):

5. The concession is asked for when the student is marked and by **Apply** for later years; like every concession it comes off dues raised **after** it is approved. Dues already raised are reduced through Fees → Charges & reductions (accountant asks, principal approves).
6. Ending RTE doesn't cancel a concession already given; the principal cancels it under Fees → Concessions if the student must pay from now.
7. A student can be marked RTE again after an earlier record ended (a new record).
