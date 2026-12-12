# Module: `certificates` — Certificates

- **Status:** In progress (slice 1)
- **Phase:** 6 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** lifecycle
- **Depends on:** `students`, `academics`, `core.settings`, `core.notifications`, `core.rbac` · **Optional with:** —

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

**Out (for now):** Transfer Certificate (slice 2, with the fee check §13 (3)), Fee certificate, custom templates, parents asking for certificates, signature images and the school seal, RTE / scholarship tracking.

## 4. Screens

| Screen                            | Role(s)                                                 | Notes                                                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Certificates (`/certificates`)    | `certificates:certificate:read` (principal, office)     | Tabs **To approve** (count), **Issued**, **All**; type filter; search. Table: number (or "Requested"), type, student, purpose / conduct, status, when, by. **New certificate** (`certificates:certificate:request`). |
| New certificate (dialog)          | request                                                 | Type; student (search, left students too for Character); Bonafide: purpose; Character: conduct + remark. Shows the details that will print (class, parent, dates) before sending.                                    |
| Certificate sheet                 | read; **Issue** / **Decline** / **Cancel** with approve | The details as they will print or were printed; status history; **Print** when issued.                                                                                                                               |
| Print (`/certificates/:id/print`) | read                                                    | A4: school header, title, number and date, the certificate text, signature line "Principal", QR code with the verify link. Issued only; a cancelled one prints with CANCELLED across it.                             |
| Verify (`/verify/:code`, public)  | anyone                                                  | Valid (green) or Cancelled (red) or Not found; the minimal details (§13 (4)). Mobile-first.                                                                                                                          |

## 5. Data

- **`cer_certificates`** (RLS): `id`, `school_id`, `academic_year_id` → `academic_years` (the year it is for / issued in), `student_id` (students; no FK across modules), `type` (bonafide | character; check), `status` (requested | issued | declined | cancelled; check), `purpose` (bonafide, required; check), `conduct` (excellent | very_good | good | satisfactory; character, required; check), `remark`, `seq` and `number` (`BC/2026-27/0001`, `CC/2026-27/0001`: per school, type and year; set exactly when issued or cancelled), `verify_code` (random, unique; set when issued), `content` (jsonb snapshot of what prints, @pii; set when issued), `requested_by`, `requested_at`, `decided_by`, `decided_at`, `decline_reason` (check: declined ⇔ set), `cancelled_by`, `cancelled_at`, `cancel_reason` (check: cancelled ⇔ set), timestamps. Unique (school, number), (verify_code). Indexes (school, status), (school, student_id).

## 6. API

| Method & path                                     | Permission | Notes                                                                                                                                                           |
| ------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/certificates?status&type&q`          | read       | `{ data: Certificate[], counts: { requested, issued, all }, canRequest, canApprove }`. Toggle-contract probe.                                                   |
| `GET /api/v1/certificates/preview?studentId&type` | request    | What would print now (`CertificateContent`); 409 when the student can't have it (Bonafide: not enrolled and active this year).                                  |
| `POST /api/v1/certificates`                       | request    | `{ studentId, type, purpose?, conduct?, remark? }` → 201 `Certificate` (Requested; the principal's own `issueNow: true` issues it at once).                     |
| `GET /api/v1/certificates/:id`                    | read       | `Certificate` with `content` (issued: the frozen copy; requested: as it would print now).                                                                       |
| `POST /api/v1/certificates/:id/issue`             | approve    | Requested → Issued: number, verify code, content frozen. 409 otherwise.                                                                                         |
| `POST /api/v1/certificates/:id/decline`           | approve    | `{ reason }`; Requested → Declined.                                                                                                                             |
| `POST /api/v1/certificates/:id/cancel`            | approve    | `{ reason }`; Issued → Cancelled.                                                                                                                               |
| `GET /api/v1/certificates/verify/:code`           | none       | Public (school from the address): `{ school, type, number, issuedOn, status: valid \| cancelled, student: "Aarav M." }`; 404 for an unknown code. Rate-limited. |

## 7. Permissions

`certificates:certificate:read` and `certificates:certificate:request`: principal and office (`admin_staff`). `certificates:certificate:approve` (issue, decline, cancel): principal. Super Admin has all. Teachers, accountants and parents have none. The verify page needs no sign-in.

## 8. Events

None.

## 9. Flags & settings

The module is off until the school turns it on.

## 10. Jobs / integrations

None. Uses the students public API `certificateStudent`.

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

Applied in slice 1 (2026-12-12):

5. Numbers run per school, type and academic year (`BC/2026-27/0001`, `CC/…`), given on issuing, never reused (a cancelled certificate keeps its number).
6. What prints is frozen when issued; later changes to the student's record don't change it. A requested certificate shows the details as they are now.
7. Bonafide: only for a student enrolled and active in the current year, with a purpose. Character: any student with an enrolment, current or left; the period runs from the admission date to the leaving date (or "till date").
8. The principal may issue a certificate they prepared themselves in one step; anyone else's request waits for the principal.
9. The verify code is random (not the number), so certificates can't be listed by guessing.
10. The parent named is the primary guardian when they are the father or mother, else the father, else the mother, else the primary guardian ("ward of").
