# Module: `certificates` — Certificates

- **Status:** In progress (slices 1–3)
- **Phase:** 6 · **Owner:** EakPustak · **Version:** 0.3.0
- **Group:** lifecycle
- **Depends on:** `students`, `academics`, `core.settings`, `core.notifications`, `core.rbac` · **Optional with:** `fees` (dues on a TC, fee certificates), `attendance` (days on a TC)

## 1. Purpose

Schools write Bonafide, Character and Transfer certificates by hand or in a word processor, copy the details from the register, and keep no record of what they issued. This module makes them from the student's record, keeps a numbered register of every certificate, has the principal approve each one, and prints it with a QR code anyone can scan to check it is genuine and still valid.

## 2. Users & stories

- As the **office**, I want to prepare a Bonafide certificate for a student's bank account or passport from their record, so that nothing is typed by hand.
- As the **principal**, I want to approve every certificate before it gets a number and can be printed, so that nothing goes out in the school's name without me.
- As a **bank, embassy or school** receiving a certificate, I want to scan its QR code and see that the school issued it and hasn't cancelled it, without seeing the child's private details.

## 3. Scope

**In (slice 1, Bonafide and Character):**

- **Bonafide certificate** for a student enrolled in the current year: name, parent, date of birth, admission no., class and section, academic year, and the **purpose** (e.g. "Opening a bank account").
- **Character certificate** for any student, current or left: the period studied (admitted on → left on, or "till date"), class last studied, and **conduct** (Excellent, Very good, Good, Satisfactory) with an optional remark.
- **Flow:** the office (or principal) prepares it → **Requested**; the principal **Issues** it (a number and a verification code are given and the details are frozen as printed) or **Declines** it with a reason; the principal can **Cancel** an issued one with a reason (it stays in the register, the QR shows it cancelled). A certificate prepared by the principal can be issued straight away.
- **Register** (`/certificates`): tabs To approve / Issued / All, filter by type, search by student or number; **Print** an issued one (A4, browser print / Save as PDF) with the school's name, address, signature line and the QR.
- **Verify** (`/verify/:code`, public): school, certificate type and number, issue date, valid or cancelled, and the student's first name with the surname's initial. Nothing else (§13 (4)).

**In (slice 2, Transfer Certificate and duplicates):**

- **Transfer certificate** for a student studying here or who has left: the office enters the **leaving date**, the date the parent applied, the reason, the last exam and result, whether failed, promotion (and to which class), nationality, fee concession, NCC / Scout / Guide, games, conduct and remarks. The app fills in the rest from its records: father's and mother's names, category, first admission date and class, date of birth in figures and words, class last studied, subjects of that class, working days and days present this year up to the leaving date (attendance), fees paid up to (the last installment paid in full), APAAR ID and PEN. Where the app has no attendance or fees, the office types those.
- **Fees owed by the leaving date** (§13 (13)) show on the request; the principal's **Issue** is refused while anything is owed, unless they give a reason (kept on the TC and in the audit log). Issuing marks an active student **Left** on the leaving date (their enrolment too). One TC waiting or issued per student; a cancelled one can be replaced.
- **Duplicate copy** of any issued certificate (principal, with a reason): prints marked DUPLICATE with the same number and the copy's date; copies are numbered and listed on the certificate.
- Print: the TC prints as the usual numbered table with signature lines for the class teacher, the checker and the principal, and the QR.

**In (slice 3, Fee certificate):**

- **Fee certificate** for any student with fees in the app: the office picks the **period** (a financial year, April to March, by default; or an academic year) and ticks which fee heads are **tuition fees** (heads named "tuition" come ticked). It states the money received in the period: receipts still paid (cancelled receipts and uncleared cheques left out) across every academic year in it, split by fee head as in the collection report, with other charges, late fines and money paid in advance apart, the total, the tuition total, online convenience charges as a note (not school fees), and the receipt numbers. Refused when nothing was received in the period or fees aren't kept in the app. Numbered `FC/<year>/0001`; same request / issue flow and QR.

**Out (for now):** custom templates, parents asking for certificates, signature images and the school seal, RTE / scholarship tracking.

## 4. Screens

| Screen                            | Role(s)                                                 | Notes                                                                                                                                                                                                                                     |
| --------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Certificates (`/certificates`)    | `certificates:certificate:read` (principal, office)     | Tabs **To approve** (count), **Issued**, **All**; type filter; search. Table: number (or "Requested"), type, student, purpose / conduct, status, when, by. **New certificate** (`certificates:certificate:request`).                      |
| New certificate (dialog)          | request                                                 | Type; student (search, left students too for Character); Bonafide: purpose; Character: conduct + remark. Shows the details that will print (class, parent, dates) before sending.                                                         |
| Certificate sheet                 | read; **Issue** / **Decline** / **Cancel** with approve | The details as they will print or were printed; status history; **Print** when issued.                                                                                                                                                    |
| Print (`/certificates/:id/print`) | read                                                    | A4: school header, title, number and date, the certificate text, signature line "Principal", QR code with the verify link. Issued only; a cancelled one prints with CANCELLED across it.                                                  |
| TC fields (New certificate)       | request                                                 | Leaving date, applied on, reason, last exam, failed, promotion, nationality, concession, NCC, games; days present and "paid up to" only when the app has none. Fees owed listed; the principal's reason for **Issue now** with fees owed. |
| Duplicate copy (sheet)            | approve                                                 | Reason → copy n; each copy prints with DUPLICATE (`/certificates/:id/print?copy=n`).                                                                                                                                                      |
| Verify (`/verify/:code`, public)  | anyone                                                  | Valid (green) or Cancelled (red) or Not found; the minimal details (§13 (4)). Mobile-first.                                                                                                                                               |

## 5. Data

- **`cer_certificates`** (RLS): `id`, `school_id`, `academic_year_id` → `academic_years` (the year it is for / issued in), `student_id` (students; no FK across modules), `type` (bonafide | character; check), `status` (requested | issued | declined | cancelled; check), `purpose` (bonafide, required; check), `conduct` (excellent | very_good | good | satisfactory; character, required; check), `remark`, `seq` and `number` (`BC/2026-27/0001`, `CC/2026-27/0001`: per school, type and year; set exactly when issued or cancelled), `verify_code` (random, unique; set when issued), `content` (jsonb snapshot of what prints, @pii; set when issued), `requested_by`, `requested_at`, `decided_by`, `decided_at`, `decline_reason` (check: declined ⇔ set), `cancelled_by`, `cancelled_at`, `cancel_reason` (check: cancelled ⇔ set), timestamps. Unique (school, number), (verify_code). Indexes (school, status), (school, student_id).

- Slice 2 (migration `transfer_certificates`): `cer_certificates.type` adds `tc` (number `TC/<year>/0001`); `details` (jsonb, @pii: the office's TC fields), `left_on` (check: tc ⇔ `left_on` and `details`), `dues_paise` (TCs: owed when issued) and `dues_override_reason` (only with `dues_paise` > 0); `conduct` required for character and tc. Partial unique index: one TC requested or issued per student. **`cer_copies`** (RLS, no update or delete): `certificate_id`, `copy_no` (unique per certificate), `reason`, `issued_by`, `issued_at`.

- Slice 3 (migration `fee_certificates`): `type` adds `fee`; `details` holds `{ period: { kind, label, from, to }, tuitionHeadIds }` (check: tc and fee ⇔ `details`; tc ⇔ `left_on`). What printed (`content.fee`) is frozen on issue like the rest.

## 6. API

| Method & path                                                            | Permission | Notes                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------ | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/certificates?status&type&q`                                 | read       | `{ data: Certificate[], counts: { requested, issued, all }, canRequest, canApprove }`. Toggle-contract probe.                                                                                                                                      |
| `GET /api/v1/certificates/preview?studentId&type&leftOn&fy&periodYearId` | request    | `{ content, dues }`: what would print now; a TC with its records and the fees owed by `leftOn`; a fee certificate for the financial year `fy` or academic year `periodYearId` (heads named tuition suggested); 409 when the student can't have it. |
| `POST /api/v1/certificates`                                              | request    | `{ studentId, type, purpose?, conduct?, remark? }` → 201 `Certificate` (Requested; the principal's own `issueNow: true` issues it at once).                                                                                                        |
| `GET /api/v1/certificates/:id`                                           | read       | `Certificate` with `content` (issued: the frozen copy; requested: as it would print now).                                                                                                                                                          |
| `POST /api/v1/certificates/:id/issue`                                    | approve    | `{ duesReason? }`. Requested → Issued: number, verify code, content frozen; a TC marks the student Left. 409 `reason: 'dues_owed'` (`owedPaise`) without a reason when fees are owed.                                                              |
| `POST /api/v1/certificates/:id/copies`                                   | approve    | `{ reason }` → a duplicate copy of an issued certificate (`copies[]`).                                                                                                                                                                             |
| `POST /api/v1/certificates/:id/decline`                                  | approve    | `{ reason }`; Requested → Declined.                                                                                                                                                                                                                |
| `POST /api/v1/certificates/:id/cancel`                                   | approve    | `{ reason }`; Issued → Cancelled.                                                                                                                                                                                                                  |
| `GET /api/v1/certificates/verify/:code`                                  | none       | Public (school from the address): `{ school, type, number, issuedOn, status: valid \| cancelled, student: "Aarav M." }`; 404 for an unknown code. Rate-limited.                                                                                    |

## 7. Permissions

`certificates:certificate:read` and `certificates:certificate:request`: principal and office (`admin_staff`). `certificates:certificate:approve` (issue, decline, cancel): principal. Super Admin has all. Teachers, accountants and parents have none. The verify page needs no sign-in.

## 8. Events

None.

## 9. Flags & settings

The module is off until the school turns it on.

## 10. Jobs / integrations

None. Uses the students public API `certificateStudent` and `markStudentLeft`, academics `sectionSubjects`, and, when on, fees `transferDues` and attendance `attendanceTotals`.

## 11. Dashboard widgets & ⌘K commands

⌘K "Certificates" opens the register. Widgets later.

## 12. Acceptance criteria

- The office prepares a Bonafide certificate for a current student; the principal is told, issues it, and it gets `BC/<year>/0001`; it prints with a QR that opens the verify page showing Valid.
- A change to the student's record after issuing doesn't change the issued certificate.
- Cancelling it makes the verify page say Cancelled; the number is never reused.
- A teacher or parent can't see certificates; the verify page never shows the date of birth, parents or class.
- Every request, issue, decline and cancel is audited without names.

## 13. Rules decided (product owner, 2026-12-12)

1. **Order:** Bonafide and Character first; Transfer Certificate next (it marks the student as left), the Fee certificate after.
2. **Approval:** the office prepares; the principal approves, which gives the number and makes it printable with the signature. Every certificate is audited.
3. **TC and dues:** a TC is refused while the student owes fees, unless the principal issues it anyway with a reason (audited). (Slice 2.)
4. **Verification page:** school, certificate type and number, issue date, valid or cancelled, and the student's name with only the surname's initial. No date of birth, parents or class.

Decided for slice 2 (product owner, 2026-12-12):

11. **TC format:** the usual board layout (CBSE / state style), filled from the record where the app has it (student details, first admission, subjects, attendance, fees paid up to); the office types the rest.
12. **Leaving:** the office enters the leaving date and reason on the TC request; when the principal issues it, the student is marked Left on that date. A student already marked Left can get one too.
13. **Dues check:** what blocks a TC is what was due on or before the leaving date (installments, charges, carried and opening balances) plus running and charged late fines on them; installments due later don't count. The principal can issue anyway with a reason.
14. **Lost TC:** the principal prints a copy marked DUPLICATE with the same number and the copy's date; every copy is recorded and audited. One original only.

Decided for slice 3 (product owner, 2026-12-12):

20. **Fee certificate period:** the financial year (April–March, what the income tax claim needs) by default; the office can choose an academic year instead.
21. **Content:** money actually received in the period (cancelled receipts and uncleared cheques left out), by fee head, with the tuition fee total stated separately (for the section 80C claim) and the receipt numbers; late fines and online convenience fees apart.
22. **Who:** same as the others: the office prepares, the principal issues; numbered `FC/<year>/0001` with the QR.
23. **Parents:** not from the parent app for now; parents ask the office.

Applied in slice 3 (2026-12-12):

24. Which heads are tuition is chosen on each request (heads named "tuition" suggested); the app has no tuition marker on fee heads.
25. A receipt counts in the period it was received (IST), whatever academic year it paid for; its amount is split over heads as in the collection report.
26. Money is read again when the principal issues; nothing received in the period means no certificate. A financial year that hasn't started can't be chosen.

Applied in slice 2 (2026-12-12):

15. A TC can be made for an active, left or graduated student; the leaving date is not before admission and not in the future. A student already left keeps their own leaving date on their record.
16. A TC's records come from the student's last enrolment (its year for attendance and fees, its section for subjects); its number is from the current year's series.
17. Dues are checked again when the principal issues (what the request showed may have changed); the amount owed is kept on the TC.
18. Cancelling a TC doesn't bring the student back; the office reactivates them on their profile if it was a mistake.
19. Duplicates are for any issued certificate, never a cancelled one; the QR and number stay the same.

Applied in slice 1 (2026-12-12):

5. Numbers run per school, type and academic year (`BC/2026-27/0001`, `CC/…`), given on issuing, never reused (a cancelled certificate keeps its number).
6. What prints is frozen when issued; later changes to the student's record don't change it. A requested certificate shows the details as they are now.
7. Bonafide: only for a student enrolled and active in the current year, with a purpose. Character: any student with an enrolment, current or left; the period runs from the admission date to the leaving date (or "till date").
8. The principal may issue a certificate they prepared themselves in one step; anyone else's request waits for the principal.
9. The verify code is random (not the number), so certificates can't be listed by guessing.
10. The parent named is the primary guardian when they are the father or mother, else the father, else the mother, else the primary guardian ("ward of").
