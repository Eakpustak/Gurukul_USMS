# Module: `admissions` — Admissions

- **Status:** In progress (slices 1–7, RTE seats)
- **Phase:** 6 · **Owner:** EakPustak · **Version:** 0.8.0
- **Group:** lifecycle
- **Depends on:** `academics`, `students`, `core.settings`, `core.notifications`, `core.rbac`, `core.auth` (SMS sender) · **Optional with:** `fees` (form fee receipts, slices 6–7), `rte` (RTE seats and applications, `rte.md` slice 2)

## 1. Purpose

Run the new session's admissions inside the app instead of a register and a spreadsheet. Every enquiry and application for the coming year is recorded once, moves through the school's stages, and is visible by class. Later slices add seats per class, the public form, form and admission fees, and turning an admitted child into a student without typing them in again.

## 2. Users & stories

- As the **office**, I want to note an enquiry from a walk-in or a phone call (child, class wanted, parent's number), so that nobody is forgotten.
- As the **office**, I want to move an application along (applied, test, offered, waitlisted, rejected, withdrawn) with a note, so that everyone sees where it stands.
- As the **principal**, I want to see how many applications each class has at each stage, so that I can plan the new session.

## 3. Scope

**In (slice 1, office register):**

- **Applications** for an academic year and one of that year's classes: the child (name, date of birth, gender, previous school), one parent or guardian (name, relation, mobile, email), where it came from (walk-in, phone, online later), a note.
- Each gets a number per year, **A-0001** onwards.
- **Stages**: Enquiry → Applied → Test / interview → Offered, or Waitlisted, Rejected, Withdrawn (see §13 (5)). Each move can carry a note. Admitted comes with turning an application into a student (slice 3).
- **Register**: year picker, counts per stage, filter by stage and class, search by name, number or mobile; open one to edit it or move it.
- Office and principal only. Every create, edit and move is audited (no child or parent names in the audit detail).

**In (slice 2, seats and tests):**

- **Seats per class** for the year, set by the principal (blank = no limit). The register shows each class's offers against its seats, the waitlist and those still in progress; click a class to filter by it.
- An offer when the class's seats are all offered is refused; the principal can **Offer beyond seats** (audited).
- **Test / interview** is switched on per class; classes without it skip that stage.

**In (slice 3, admit as a student):**

- **Admit as student** on an Offered application (office and principal, who also manage students): section of its class for the year, roll no., admission no. (blank = next), admitted on, gender and date of birth. The student is made with the application's child and parent (main contact; a parent on file with the same name and mobile is linked, so siblings stay together), placed in that year's section, and the application becomes **Admitted** in the same step.
- Next year's admissions are made now: the student is placed in next year's section only, so they are not on this year's registers, attendance or fees. The Students list shows their class with "joins 2027-28".
- Admitted is final: no more moves or edits (change the student's profile); admitted children keep their seat.

**In (slice 4, public online form):**

- The principal opens the **online form** for a year (this one or a later one), with an optional note at the top and the school's own consent wording (blank = the default). The register shows whether it is open and the link (`/apply` on the school's address) to share.
- Parents open `/apply` without signing in, choose the class, give the child's name, date of birth and gender, their own name, relation and (optional) email, previous school and a note, get an **SMS code** on their mobile, tick the **consent** and send. The application arrives as **Applied** (Online form) with the wording they agreed to and when; the office and principal get an in-app note (number and class only).
- Limits (§13 (20)): codes 3 per mobile and 10 per address an hour, valid 10 minutes with 3 tries; up to 3 applications per mobile a year; the same child, mobile and class only once.

**In (slice 5, erasure):**

- Once a year has passed since an admission year ended, a nightly run erases the child's and parent's details of its applications that never became students (still open, waitlisted, rejected or withdrawn). The number, class, stage, how it came, the consent wording and time, and the dates stay, so the counts are unchanged. Admitted applications keep everything (the student has it).
- An erased application shows **Details erased** with the date, and can't be changed or moved.
- The same run deletes the online form's mobile codes after 30 days.

**In (slice 6, form fee at the counter):**

- The principal sets an **admission form fee** per class for the year on the Seats card (blank = none), beside seats and tests.
- On an open application (Enquiry, Applied, Test / interview, Offered or Waitlisted) whose class has a form fee, whoever both moves applications and collects at the fee counter (the office) clicks **Take form fee**: cash, UPI or card (with an optional transaction id). It gets a receipt number from the fees receipt series of the application's year and lands in their day book and the collection report; there is no student, ledger or dues. The application shows it paid with a link to the printable receipt (received from the parent, "Admission form fee · A-0012 · Class 1, 2027-28").
- One paid form fee per application. The principal can cancel a wrong receipt from the fee counter with a reason (no refund: §13 (29)); it can then be taken again.
- The admission fee needs nothing new (§13 (31)).

**In (slice 7, form fee on the online form):**

- When the school takes payments online (`fees.online_payments` on and a gateway set up), a class with a form fee shows it on `/apply` with the school's online charge (§13 (37)), and the button reads **Pay ₹X and send**. Sending checks the code and the limits, keeps the form and opens the school's gateway checkout. The application arrives (Applied, Online form, the office told) only once the gateway confirms the money, from the parent's page or a signed webhook; the parent then sees the number and the receipt. A failed or closed checkout sends nothing; **Pay the form fee** opens the same order again.
- Without online payments the form is sent as before and the parent is told to pay the form fee at the office (§13 (36)).
- The receipt is an online fees receipt for the application ("Admission form fee (online) · Class 1, 2027-28"), listed on Fees → Online payments as an admission form. Forms never paid for are deleted after 30 days.

**Out (for now):** notifications to parents, documents and photos, interviews scheduling, reports.

## 4. Screens

| Screen                             | Role(s)                                                                        | Notes                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admissions (`/admissions`)         | `admissions:application:read` (principal, office)                              | Year picker (current and later years). Stage tabs with counts (All, Enquiry, Applied, Test / interview, Offered, Admitted, Waitlisted, Rejected, Withdrawn). Class filter, search. Table: number, child, class, parent and mobile, stage, last moved. **New enquiry** (`admissions:application:write`).                                                 |
| Application sheet                  | read; edit and moves with write                                                | Details form; stage buttons for the moves allowed from where it is (§13 (5)), each with an optional note; when and who last moved it. Its class's seats and offers; **Offer beyond seats** for the principal when an offer is refused for seats. Form fee: paid with a link to the receipt, or **Take form fee** (mode, transaction id) for the office. |
| Online form card (on the register) | read; **Set up** with `admissions:form:manage` (principal)                     | Open or closed, for which year, the link with **Copy link**. Dialog: on/off, year, note at the top, consent (blank = default).                                                                                                                                                                                                                          |
| Apply (`/apply`, public)           | anyone, no sign-in                                                             | School and year, the note, the form (child, parent, mobile with **Send code**), the consent tick, **Send application** → the application number. Mobile-first.                                                                                                                                                                                          |
| Seats card (on the register)       | read; **Set seats, tests and fees** with `admissions:seats:manage` (principal) | Folded on phones. Per class: offered of seats (left or over), waitlisted, in progress, test on or off, form fee. Dialog: seats (blank = no limit), a test switch and the form fee in ₹ (blank = none) per class.                                                                                                                                        |

## 5. Data

- **`adm_applications`** (RLS): `id`, `school_id`, `year_id` → `academic_years`, `class_id` → `classes` (of that year), `seq` (unique per school and year), `stage` (enquiry | applied | test | offered | waitlisted | rejected | withdrawn; DB check), `source` (walk_in | phone | online), child `first_name`, `last_name`, `dob`, `gender`, `previous_school`, parent `guardian_name`, `guardian_relation`, `guardian_phone` (10 digits), `guardian_email`, `note`, `stage_note`, `stage_changed_at`, `stage_changed_by`, `created_by`, `updated_by`, timestamps. Child and parent fields are `@pii`. Indexes (school, year, stage), (school, year, class).
- Slice 7: **`adm_online_submissions`** (RLS): `id` (becomes the application's id), `school_id`, `year_id`, `class_id`, `phone` and `details` (jsonb, the form; both @pii, null once sent), `consent_text`, `consented_at`, `status` (pending | sent; check: pending ⇔ details and phone, sent ⇔ `sent_at`), `sent_at`, `created_at`. Pending ones older than 30 days are deleted by `admissions.erase`. Fees side: `fees_online_orders.purpose`, `application_id` (one order per application), `received_from`, `for_text`; `student_id` and `user_id` nullable (`fees.md §5`).
- Slice 6: `adm_class_plans.form_fee_paise` (null = none; check ₹1 – ₹1,00,000). The receipt is a fees row (`fees_payments.purpose = 'admission_form'`, `application_id`), see `fees.md §5`.
- **`adm_class_plans`** (RLS, slice 2): `id`, `school_id`, `year_id` → `academic_years`, `class_id` → `classes`, `seats` (null = no limit; check 0–2000), `test` (default false), `updated_by`, timestamps; unique (school, year, class). No row = no limit and no test.
- Slice 4: `adm_applications.consent_text`, `consented_at` (both or neither; online needs them). **`adm_settings`** (one per school): `form_enabled`, `form_year_id` → `academic_years`, `intro`, `consent_text`. **`adm_form_codes`**: `phone`, `code_hash` (HMAC), `attempts`, `expires_at`, `used_at`, `ip`, `created_at`; for the limits, deleted after 30 days (slice 5's daily job).
- Slice 5: `adm_applications.erased_at`; child and parent columns are null once erased (`first_name`, `guardian_name`, `guardian_relation`, `guardian_phone` are nullable). Checks: not erased ⇒ the required details are there; erased ⇒ every detail column is null and the stage isn't admitted.
- Slice 3: `adm_applications.student_id` (unique, no FK across modules), stage `admitted`; check admitted ⇔ student_id set.

## 6. API

| Method & path                                                | Permission                        | Notes                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------ | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/admissions/options`                             | read                              | Years from the current one on, each with its classes. Toggle-contract probe.                                                                                                                                                                                                                             |
| `GET /api/v1/admissions/applications?yearId&stage&classId&q` | read                              | `{ data: Application[], counts: { all, enquiry, … } }`; counts ignore the stage filter.                                                                                                                                                                                                                  |
| `POST /api/v1/admissions/applications`                       | write                             | `ApplicationInput` → 201 `Application`. Starts at Enquiry or Applied.                                                                                                                                                                                                                                    |
| `PATCH /api/v1/admissions/applications/:id`                  | write                             | Details only (not the stage, year or number).                                                                                                                                                                                                                                                            |
| `POST /api/v1/admissions/applications/:id/stage`             | write                             | `{ stage, note?, beyondSeats? }`; 409 when the move isn't allowed from where it is, Test / interview is off for the class, or the seats are all offered (`reason: 'seats_full'`, `seats`, `offered`). `beyondSeats` needs `admissions:seats:manage`.                                                     |
| `POST /api/v1/admissions/applications/:id/admit`             | write + `students:student:manage` | `ApplicationAdmit` `{ sectionId, rollNo?, admissionNo?, admittedOn?, gender, dob }` → `Application` (Admitted, `studentId`). 409 unless Offered; 400 for a section of another class. Uses the students public API `admitStudent`.                                                                        |
| `POST /api/v1/admissions/applications/:id/form-fee`          | write + `fees:payment:collect`    | `{ mode: cash \| upi \| card, reference?, idempotencyKey }` → `Application` with `formFee.receipt`. 409 when the class has no form fee, it's paid already, the application is closed / admitted / erased or the collector's day is closed. Uses fees `takeFormFee`.                                      |
| `GET /api/v1/admissions/form`                                | read                              | `FormSettings`: open or not, year, intro, own consent, the wording shown, `path`, `canManage`.                                                                                                                                                                                                           |
| `PUT /api/v1/admissions/form`                                | form                              | `{ enabled, yearId, intro?, consentText? }` (principal); audited without the texts.                                                                                                                                                                                                                      |
| `GET /api/v1/admissions/public/form`                         | none                              | Public (school from the address): school, year, intro, consent, classes; 404 when closed or the module is off.                                                                                                                                                                                           |
| `POST /api/v1/admissions/public/code`                        | none                              | `{ phone }` → SMS code; 429 over the limits, 503 when the school can't send SMS.                                                                                                                                                                                                                         |
| `POST /api/v1/admissions/public/applications`                | none                              | `PublicApplication` (code, details, `consent: true`) → 201 `{ status: 'sent', number, classLabel, formFeeDuePaise }` or, for a form fee paid online, `{ status: 'pay', submissionId, classLabel, checkout }` (slice 7); 400 `code` for a wrong / used / expired code; 409 for a repeat or over 3 a year. |
| `POST /api/v1/admissions/public/payments/:id`                | none                              | Open the checkout again for a form waiting for its fee → `{ status: 'pay', … }`; 404 once sent.                                                                                                                                                                                                          |
| `POST /api/v1/admissions/public/payments/:id/confirm`        | none                              | `OnlineConfirm` (Razorpay signature, or nothing for a lookup) → `PublicSubmissionStatus` `{ status: pending \| sent \| failed, number, classLabel, receiptNo, failureReason }`; 400 for a bad signature.                                                                                                 |
| `GET /api/v1/admissions/public/payments/:id`                 | none                              | `PublicSubmissionStatus`; makes the application if fees has the money and the event hasn't been handled yet.                                                                                                                                                                                             |
| `GET /api/v1/admissions/seats?yearId`                        | read                              | `Seats`: per class seats, test, offered, waitlisted, in progress; `canManage`.                                                                                                                                                                                                                           |
| `PUT /api/v1/admissions/seats`                               | seats                             | `{ yearId, classes: [{ classId, seats, test }] }`; audits the classes that changed.                                                                                                                                                                                                                      |

`Application.formFee` = `{ amountPaise (the class's, null = none), receipt: { paymentId, receiptNo, amountPaise, mode, paidAt } | null }` (null receipt while fees is off). Seats classes carry `formFeePaise`; `PUT /seats` takes it per class (left out = unchanged).

## 7. Permissions

`admissions:application:read` and `admissions:application:write`: principal and office (`admin_staff`). `admissions:seats:manage` (set seats and tests, offer beyond the seats): principal. `admissions:form:manage` (open the online form, its year, note and consent): principal. The public form needs no sign-in. Super Admin has all. Teachers, accountants and parents have none.

## 8. Events

None of its own. Subscribes to `fees.form_fee.paid` `{ applicationId, paymentId }` (slice 7): the waiting form becomes the application (idempotent). Admitting goes through the students public API `admitStudent`, which publishes `students.student.admitted` as the Admit form does.

## 9. Flags & settings

The module is off until the school turns it on. Seats and the test stage per class and year live in `adm_class_plans` (slice 2).

## 10. Jobs / integrations

- **`admissions.erase`**, daily per school after 03:00 IST (platform scheduler, ADR-022): erases the details of applications never admitted whose year ended more than a year ago (§13 (19), (24)–(27)), and deletes `adm_form_codes` older than 30 days. Idempotent; doesn't run while the module is off.

## 11. Dashboard widgets & ⌘K commands

⌘K "Admissions" opens the register (nav). Widgets later.

## 12. Acceptance criteria

- The office records an enquiry for a class of next year; it gets the next number and shows under Enquiry with the counts updated.
- Moves follow §13 (5); a move that isn't allowed is refused and changes nothing.
- A teacher or parent can't see or change applications; another school's applications are never visible.
- The audit log has each create, edit and move without names or numbers.

## 13. Rules decided (product owner, 2026-12-11)

1. **Applying:** a **public online form** per school (a link or QR code; the parent's mobile verified by a code; a consent tick) **and** the office entering walk-ins and calls. The school switches the public form on.
2. **Stages chosen by the school:** Enquiry → Applied → (Test / interview, which the school turns on per class) → Offered → Admitted, or Waitlisted, Rejected, Withdrawn.
3. **Seats per class:** an offer beyond a class's seats for the year is **blocked unless the principal approves**; the rest go on the waitlist.
4. **Fees:** an optional **form fee** paid when applying (at the counter, or online on the public form through the school's payment gateway), and the **admission fee raised as a due** when the child is admitted (the fee rules in `fees.md §13`).

Applied in slice 1 (2026-12-11):

5. Moves: Enquiry → Applied, Rejected, Withdrawn · Applied → Test / interview, Offered, Waitlisted, Rejected, Withdrawn · Test / interview → Offered, Waitlisted, Rejected, Withdrawn · Waitlisted → Offered, Rejected, Withdrawn · Offered → Waitlisted, Withdrawn · Rejected and Withdrawn → Applied (reopened, with a note). Admitted only by making the student (slice 3).
6. Applications are for a year from the current one on and a class of that year, so next year's classes must exist (year rollover) before taking applications for them.
7. Numbers run per school and year from A-0001 and never change.

Decided 2026-12-11 for the online form (slice 4) and erasure (slice 5):

17. **Consent:** the school's own wording, with a default (`I agree that {school} may use these details to process this admission and to contact me about it.`). The exact wording shown and the time are stored with each online application.
18. **Fields:** required class, child's name, date of birth, gender, parent's name, relation and mobile (checked by an SMS code); optional email, previous school and a note. Everything else is collected on admission.
19. **Erasure:** child and parent details of applications that never became students (rejected, withdrawn, or still open) are erased one year after their admission year ends; the number, class, stage and dates stay for counts (slice 5).
20. **Limits:** codes 3 per mobile and 10 per address an hour, valid 10 minutes, 3 tries; up to 3 online applications per mobile a year; the same child (name), mobile and class only once.

Decided 2026-12-12 for the form fee (slices 6–7; product owner):

28. **Form fee amount** per class and year, set by the principal beside the seats (blank = no form fee).
29. **Receipt:** taken at the fee counter with a receipt from the school's yearly fee receipt series, recorded against the application (not a student), counted in the collector's day book and the collection report. Non-refundable.
30. **Online form with a fee:** pay to send. The application arrives only once the online payment through the school's gateway succeeds; a failed or abandoned payment sends nothing (slice 7).
31. **Admission fee:** no change. The class's one-time fee heads (admission fee) are charged in the child's first installment when the accountant raises dues, as for any new student (`fees.md §13`, slice 4 rules).

Decided 2026-12-12 for the online form fee (slice 7; product owner):

36. **No live gateway:** an application for a class with a form fee is sent as before, and the parent is told to pay the form fee at the school office (taken at the counter, slice 6).
37. **Convenience fee:** the school's online convenience fee rule for fees (Fees → Online payments) also applies to the online form fee; the parent sees it before paying.

Applied in slice 7 (2026-12-12):

38. The application is made only after the money is confirmed with the gateway (never on the browser's word), with the form's id, so a receipt points at it from the start. The parent's confirm, a status check and the `fees.form_fee.paid` event all make it at most once.
39. The application number is given when it arrives, so the online receipt says "Admission form fee (online) · class, year" without a number; the register links them.
40. The code and the limits are checked when sending; repeats are counted against applications, not forms waiting for their fee. A paid form always arrives, even if the limits would refuse it by then.
41. One gateway order per form; a closed checkout can be reopened. Forms never paid for are deleted after 30 days. Cancelling an online form fee receipt refunds the parent through the gateway like any online receipt (a wrong receipt, not a refund request).

Applied in slice 6 (2026-12-12):

32. Form fees are taken only in modes that count at once (cash, UPI, card), so there's no waiting cheque for an application; online comes with slice 7.
33. The receipt uses the receipt series of the **application's** academic year (fees numbers each receipt by its year), so next year's forms are numbered in next year's series.
34. Taking it needs `admissions:application:write` and `fees:payment:collect` (the office), and an open application. The receipt keeps the parent's name as "received from" and the application number and class, never the child's name, so it survives erasure (§13 (19)).
35. Fees off: form fees can't be taken and the sheet shows no receipt.

Applied in slice 5 (2026-12-12):

24. "A year after the year ends": the run erases applications of years whose end date is more than a year before today (IST); a 29 February counts back to 28 February.
25. Erased: child first and last name, date of birth, gender, previous school; parent name, relation, mobile, email; the note and the last move's note. Kept: number, year, class, stage, source, consent wording and time, who moved it last and when, created and changed dates, and `erased_at`.
26. Erased applications can't be changed, moved or admitted (409); the register shows Details erased. Audit logs and notifications already hold no names, so nothing else is erased.
27. One audit entry per school and run (`admissions.application.erase`, no actor) with the count per year; none when nothing was erased.

Applied in slice 4:

21. The form is for one year at a time (this year or a later one), with all that year's classes. It closes by itself (404) when the module is off, the form is off or the year has ended.
22. Online applications arrive as Applied, source Online form; the office and principal get an in-app note with the number and class only. The audit has no actor and no names.
23. Code SMS go through the school's SMS setup (as sign-in codes). Unlike sign-in, a code request answers 429 over the limits and 503 when SMS can't be sent, since a code here reveals nothing about who is registered.

Applied in slice 3 (decided 2026-12-11):

12. An offered child for a later year is **admitted now** into that year's section (product owner's choice): the student exists from today, placed only in that year, so this year's registers, attendance and fees don't include them; the Students list shows "joins <year>".
13. The student is made from the application's child and parent (main contact, relation, mobile, email); gender and date of birth are confirmed on admitting. The rest is completed on the student's profile.
14. Same rules as the Admit form: admission number (blank = next in the series), sibling linking by the parent's name and mobile, audit `students.student.admit`, event `students.student.admitted`.
15. Admitted is final and reached only by admitting; it keeps its seat. The application keeps the student's id.
16. Admitting needs `admissions:application:write` and `students:student:manage`.

Applied in slice 2 (2026-12-11):

8. The principal sets each class's seats for the year (`admissions:seats:manage`); blank means no limit. Seats can be set below the offers already made: the register shows the class as over.
9. Offers count against the seats (Admitted joins them in slice 3). When they're all taken an offer is refused with a reason; the principal approves by making the offer beyond the seats, which the audit log marks. Waitlisted applications don't take a seat.
10. An offered application can't change into a class with no seats left; waitlist it first or add seats.
11. Test / interview is off for a class until the principal turns it on; without it the move isn't offered or allowed. Applications already at the test stage can still move on when it's turned off.

## 14. Changelog

- 0.8.0 — RTE seats per class within its seats and RTE applications (with the `rte` module on); admitting one puts the student on the RTE register (`rte.md` slice 2).
- 0.7.0 — slice 7: form fee paid on the online form (pay to send), office fallback without a gateway.
- 0.6.0 — slice 6: admission form fee per class, taken at the counter with a fees receipt.
- 0.5.0 — slice 5: nightly erasure of applications never admitted a year after their year ends; old form codes deleted.
- 0.4.0 — slice 4: public online form with SMS code, school consent, limits; Online form card.
- 0.3.0 — slice 3: admit an offered application as a student (current or later year), Admitted stage.
- 0.2.0 — slice 2: seats per class with the principal's override, Test / interview per class.
- 0.1.0 — slice 1: office register of enquiries and applications per year and class, stages with notes, counts per stage, audited.
