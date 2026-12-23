# Module: `rte` — RTE & scholarships

- **Status:** Done (slices 1–4)
- **Phase:** 6 · **Owner:** product · **Version:** 0.4.0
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

**In (slice 3, reimbursement claims):**

- **The state's rate per child** for each year (principal): one rate for the year and optionally a class's own (`rte_rates`).
- **Claims** per year, as many as the school sends (installments): a draft lists every child on the RTE register at any time in the year who was in the school that year, at their class's rate or the year's. The office leaves a child out with a reason, puts them back, or changes an amount; a child already on another live claim of the year is flagged.
- **Mark as sent** (date, portal reference): children and amounts are fixed from here.
- **Money received** in parts (date, amount, UTR, note), never more than is still to come; a mistaken payment is voided with a reason. Paid in full → Received. The principal can **close short** with a reason; a draft or a sent claim with nothing received can be cancelled. Never a fee receipt; nothing touches the fees ledger.
- **Reimbursement** page (`/rte/claims`) with the year's claimed / received / still to come.

**In (slice 4, scholarships):**

- **Schemes** (office, principal): name, who gives it (state, central / NSP, trust or company, other), usual amount, last date to apply, money to the parent or the school; switched off, never deleted.
- **Scholarships** per student, scheme and year (any student, RTE or not; RTE students are marked): Applied (date, portal application no.) → Verified by school (optional) → Sanctioned (amount, date) → Received (date, amount, UTR, to parent or school); Rejected / Withdrawn with a reason until received. One live record per scheme, student and year; a rejected one can be applied for again. Renewals are a new record next year.
- **Scholarships** tab (`/rte/scholarships`): filters by year, scheme, step and search; counts per step; sanctioned and received totals. The accountant sees them and records money received.
- No effect on fees; parents don't see scholarships yet.

**Out (later):** parents' scholarship card behind a flag ((23)), reminders before a scheme's last date, reminders for reimbursement claims sent but not yet received (carried from the Phase 6 exit check).

## 4. Screens

| Screen                             | Role(s)                                                | Notes                                                                                                                                                                                                                                                                                |
| ---------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RTE reimbursement (`/rte/claims`)  | `rte:claim:read` (principal, office, accountant)       | Year picker; Claimed / Received / Still to come; the state's rate card (**Set rates**, principal); claims table. A claim opens in a sheet: children with tick / amount while a draft, **Mark as sent**, **Record payment**, **Void**, **Close short** (principal), **Cancel claim**. |
| RTE students (`/rte`)              | `rte:student:read` (principal, office, accountant)     | Year picker; table: student, admission no., class, RTE since, allotment ref, this year's RTE concession; tabs Current / Ended. **Mark as RTE** (find student, date, reference, note), **End RTE**, **Apply RTE concession** (manage). Covered heads card (settings).                 |
| Scholarships (`/rte/scholarships`) | `rte:scholarship:read` (principal, office, accountant) | Year / scheme / search filters, step chips with counts, totals; **Schemes** (add, change, switch off), **Add scholarship** (find student, scheme, applied on, application no.); a sheet per scholarship with the next steps (**Money received** needs `rte:scholarship:receive`).    |

## 5. Data

- `rte_students`: `student_id` (no FK across modules), `allotted_on` date, `allotment_ref`, `note`, `ended_on`, `end_reason`, `created_by`, `ended_by`, timestamps. Partial unique index: one open record (`ended_on IS NULL`) per student. Check: ended ⇔ reason. DELETE revoked from the app role. RLS.
- `rte_settings`: one row per school, `head_ids uuid[]` (the covered heads). RLS.
- `rte_rates` (slice 3): `year_id`, `class_id` (null = the year's rate), `amount_paise` 1–₹10,00,000; unique per year + class. RLS.
- `rte_claims`: `year_id`, `seq` (C-1, C-2… per year), `name`, `status` draft|submitted|received|closed|cancelled, `total_paise` (included lines), `received_paise` (≤ total; = total when received), `submitted_on`/`_ref`/`_by`, `close_reason`, `cancel_reason` with who/when; checks per status. DELETE revoked. RLS.
- `rte_claim_lines`: `claim_id`, `student_id` (unique per claim), `class_label`, `amount_paise`, `included`, `exclude_reason` (⇔ left out). DELETE revoked. RLS.
- `rte_schemes` (slice 4): `name` (unique per school, case-insensitive), `giver` state|central|trust|other, `amount_paise` (null or 1–₹10,00,000), `apply_by`, `pays_to` parent|school, `active`. DELETE revoked. RLS.
- `rte_scholarships`: `scheme_id` → `rte_schemes`, `student_id`, `year_id`, `status` applied|verified|sanctioned|received|rejected|withdrawn, `application_no`, `applied_on`, `verified_on`, `sanctioned_paise` + `sanctioned_on` (together), `received_paise` + `received_on` + `paid_to` (⇔ received), `received_ref`, `reason` (⇔ rejected / withdrawn), `note`. Partial unique index: one live (not rejected / withdrawn) per scheme, student and year. DELETE revoked. RLS.
- `rte_claim_payments`: `claim_id`, `received_on`, `amount_paise`, `reference`, `note`, `voided_at`/`_by`/`void_reason`. UPDATE (except the void columns) and DELETE revoked. RLS.

## 6. API

| Endpoint                                                     | Permission                | Notes                                                                                                                                                                          |
| ------------------------------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/rte?yearId&ended`                               | `rte:student:read`        | `{ year, years, data: RteStudent[], settings: { headIds }, heads, feesOn, counts, canManage, canSettings }`. `concession`: `off` (fees off) / `none` / `pending` / `approved`. |
| `POST /api/v1/rte`                                           | `rte:student:manage`      | `{ studentId, allottedOn, allotmentRef?, note? }` → 201; asks for this year's RTE concession; 409 when already RTE or not on the roll.                                         |
| `POST /api/v1/rte/:id/end`                                   | `rte:student:manage`      | `{ endedOn, reason }`. The concession stays (cancel it under Fees → Concessions if needed).                                                                                    |
| `POST /api/v1/rte/apply`                                     | `rte:student:manage`      | `{ yearId }` → `{ requested, skipped: [{ studentId, name, reason }] }`.                                                                                                        |
| `PUT /api/v1/rte/settings`                                   | `rte:settings:manage`     | `{ headIds }`.                                                                                                                                                                 |
| `GET /api/v1/rte/claims?yearId`                              | `rte:claim:read`          | `{ year, years, rates: { defaultPaise, classes }, data: RteClaimSummary[], totals, canManage, canClose, canRates }`.                                                           |
| `PUT /api/v1/rte/rates`                                      | `rte:settings:manage`     | `{ yearId, defaultPaise, classes: [{ classId, amountPaise }] }` (null = none).                                                                                                 |
| `POST /api/v1/rte/claims`                                    | `rte:claim:manage`        | `{ yearId, name }` → 201 draft `RteClaim`; 409 with no rate or no RTE children that year.                                                                                      |
| `GET /api/v1/rte/claims/:id`                                 | `rte:claim:read`          | `RteClaim` with `lines` (incl. `otherClaims`) and `payments`.                                                                                                                  |
| `PATCH /api/v1/rte/claims/:id/lines/:lineId`                 | `rte:claim:manage`        | `{ included?, excludeReason?, amountPaise? }`; drafts only (409).                                                                                                              |
| `POST /api/v1/rte/claims/:id/submit`                         | `rte:claim:manage`        | `{ submittedOn, reference? }`; needs a total above zero.                                                                                                                       |
| `POST /api/v1/rte/claims/:id/payments`                       | `rte:claim:manage`        | `{ receivedOn, amountPaise, reference?, note? }`; sent claims; ≤ still to come (400).                                                                                          |
| `POST /api/v1/rte/claims/:id/payments/:paymentId/void`       | `rte:claim:manage`        | `{ reason }`; claim back to sent.                                                                                                                                              |
| `POST /api/v1/rte/claims/:id/close`                          | `rte:claim:close`         | `{ reason }`; sent claims.                                                                                                                                                     |
| `POST /api/v1/rte/claims/:id/cancel`                         | `rte:claim:manage`        | `{ reason }`; a draft or a sent claim with nothing received.                                                                                                                   |
| `GET /api/v1/rte/scholarships?yearId&schemeId&status&q`      | `rte:scholarship:read`    | `{ year, years, schemes, data: RteScholarship[], counts, totals, canManage, canReceive }`.                                                                                     |
| `POST /api/v1/rte/schemes` · `PATCH /api/v1/rte/schemes/:id` | `rte:scholarship:manage`  | `{ name, giver, amountPaise?, applyBy?, paysTo }`; PATCH also `active`. 400 on a duplicate name.                                                                               |
| `POST /api/v1/rte/scholarships`                              | `rte:scholarship:manage`  | `{ schemeId, studentId, yearId, appliedOn, applicationNo?, note? }` → 201; 409 when one is live already.                                                                       |
| `PATCH /api/v1/rte/scholarships/:id`                         | `rte:scholarship:manage`  | `{ applicationNo?, note? }`.                                                                                                                                                   |
| `POST /api/v1/rte/scholarships/:id/move`                     | `rte:scholarship:manage`  | `{ to: verified / sanctioned / rejected / withdrawn, on?, amountPaise? (sanctioned), reason? (rejected / withdrawn) }`; 409 for a move that isn't allowed.                     |
| `POST /api/v1/rte/scholarships/:id/receive`                  | `rte:scholarship:receive` | `{ receivedOn, amountPaise, paidTo, reference? }`; sanctioned only.                                                                                                            |

## 7. Permissions

| Key                       | Meaning                                              | Default roles                      |
| ------------------------- | ---------------------------------------------------- | ---------------------------------- |
| `rte:student:read`        | See the RTE register                                 | principal, admin_staff, accountant |
| `rte:student:manage`      | Mark / end RTE, ask for the RTE concession           | principal, admin_staff             |
| `rte:settings:manage`     | Choose the fee heads RTE covers and the state's rate | principal                          |
| `rte:claim:read`          | See reimbursement claims                             | principal, admin_staff, accountant |
| `rte:claim:manage`        | Prepare and send claims, record payments             | principal, admin_staff, accountant |
| `rte:claim:close`         | Close a claim short                                  | principal                          |
| `rte:scholarship:read`    | See scholarships                                     | principal, admin_staff, accountant |
| `rte:scholarship:manage`  | Add schemes and scholarships, move them              | principal, admin_staff             |
| `rte:scholarship:receive` | Record a scholarship's money as received             | principal, admin_staff, accountant |

## 8. Events

**Publishes:** none. **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting  | Default | Meaning                    |
| ------------- | ------- | -------------------------- |
| Covered heads | none    | Fee heads RTE covers fully |

## 10. Jobs / integrations

None. Fees public API: `rteConcessions`, `requestRteConcession`, `feeHeadNames`.

## 11. Dashboard widgets & ⌘K commands

⌘K "RTE students", "RTE reimbursement claims", "Scholarships".

## 12. Acceptance criteria

- [x] Marking a student RTE asks for a 100 % `rte` concession on the covered heads their class is charged; with approval on it waits for the principal.
- [x] One open RTE record per student; ending keeps the record; records are never deleted.
- [x] Apply asks only for students without a waiting or approved RTE concession that year, and says why others were skipped (no class, no covered head charged, no covered heads set).
- [x] Without fees the register works and concessions show as off.
- [x] Scholarships move forward only (Verified optional), Sanctioned needs an amount, Rejected / Withdrawn a reason, Received is final; one live per scheme, student and year; fees untouched.
- [x] A claim lists the year's RTE children at the state's rate; sent claims are fixed; payments never exceed what is still to come; only the principal closes short; payments are voided, never edited or deleted.

## 13. Risks / open questions

Decided (product owner, 2026-12-12):

1. **RTE fees:** a built-in RTE concession of 100 % on the heads the school marks as covered (usually tuition); other heads stay payable if the school charges them. Uses the existing concession and ledger.
2. **Reimbursement:** tracked per academic year: per-child amount set by the school, claim Submitted, then Received (date, amount, reference; part payments). Not a fee receipt. (Slice 3; details (12)–(18).)
3. **RTE seats:** per entry class in the admissions seat plan (25 % suggested); RTE applications fill only those; admitting one marks the student RTE. The state lottery stays outside the app. (Slice 2.)
4. **Scholarships:** school-defined schemes, tracked per student and year (Applied → Sanctioned → Received, to parent or school), no automatic fee effect. (Slice 4.)

Applied in slice 4 (decided 2026-12-12):

19. **Schemes** hold a name, who gives it, a usual amount (changeable per student), the last date to apply and whether the money goes to the parent or the school.
20. A scholarship is kept per student, scheme and year; renewals are a new record each year. Any student can have one, not only RTE students.
21. **Steps:** Applied (portal application no.) → Verified by school → Sanctioned (amount) → Received (date, amount, to parent or school), or Rejected / Withdrawn with a reason; Verified may be skipped; nothing moves back.
22. Office and principal add schemes and scholarships and move them; the accountant sees them and records money received; teachers don't see them.
23. Parents don't see scholarships yet (a card can come later behind a flag).
24. Received records the date, amount, UTR and who got the money; it is final.
25. Scholarships never change fees or make receipts.

Applied in slice 3 (decided 2026-12-12):

12. **Rate:** the school types the state's per-child rate for each year, with an optional rate per class; claim = rate × the children claimed for. Claims already made keep their amounts when rates change.
13. **Who counts:** every child on the RTE register at any time in the year and in the school that year is listed; the office leaves out any the state won't accept, with a reason.
14. **Several claims a year** (installments), each with its own children and amounts; a child on another live claim of the year is flagged, not blocked (half-year installments claim the same children). Once sent, a claim is fixed.
15. **Part payments** with date, amount and UTR, never more than is still to come; mistakes are voided with a reason, never edited or deleted. Paid in full → Received.
16. The **principal closes a claim short** with a reason when the rest won't come.
17. A draft, or a sent claim with nothing received, can be cancelled with a reason; claims are never deleted.
18. Claims are not fee receipts and never touch the fees ledger.

Applied in slice 2 (2026-12-12):

8. RTE seats are part of a class's seats, not added to them; blank means none kept, and all applications share the seats as before. With no seat limit, only RTE seats are limited.
9. RTE seats count only while the RTE module is on; with it off admissions works as before and **RTE seat** can't be ticked.
10. The state's lottery stays outside the app: the office ticks the children it allotted and types the reference.
11. Admitting an RTE application into a later year marks the student RTE for that year, with that year's concession.

Applied in slice 1 (2026-12-12):

5. The concession is asked for when the student is marked and by **Apply** for later years; like every concession it comes off dues raised **after** it is approved. Dues already raised are reduced through Fees → Charges & reductions (accountant asks, principal approves).
6. Ending RTE doesn't cancel a concession already given; the principal cancels it under Fees → Concessions if the student must pay from now.
7. A student can be marked RTE again after an earlier record ended (a new record).
