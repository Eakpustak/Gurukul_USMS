# Module: `students` — Students

- **Status:** In progress (Phase 1, slice 4)
- **Phase:** 1 · **Version:** 0.4.0
- **Group:** lifecycle · **On by default**
- **Depends on:** `academics`, `core.settings` · **Used by (planned):** `attendance`, `fees`, `exams`, `communication`, `data-tools`

## 1. Purpose

The student register: who is in the school, their parents and guardians, and which section they're in this year. Every later module (attendance, fees, exams, messages) works off this.

## 2. Users & stories

- As **Admin Staff**, I admit a student in one flow — details, parents, class — and the next admission number is suggested.
- As **Admin Staff**, when a parent's mobile is already on file, I link the new child as a sibling instead of typing the parent again.
- As **Admin Staff**, I find any student by name, admission no. or a parent's phone, and filter by class, section and status.
- As **Admin Staff**, I move a student to another section, fix their details, and mark them as left or graduated without losing their record.
- As an **Accountant / Principal**, I can look students up but not change them.

## 3. Scope

**In (0.1.0):** student profile, guardians (shared between siblings), current-year enrolment (section + roll no.), search/filter/paging, admission wizard, profile page, left/graduated/re-admit.
**Done since:** bulk import (`data-tools`), promotion to next year (0.2.0).
**Done since:** documents & photo, ID cards, own-class access, ⌘K search provider (`ctx.search`), import handler (`ctx.imports`).
**Done since:** correction requests (0.4.0), parent app access (0.5.0).
**Later (not decided yet):** guardian relationship verification beyond the office turning the parent app on: which guardian may see which child, pay fees or pick up, verified contact channels, and restricted access where a court order or custody paper says so (`FEATURES.md` P1 guardian relationship controls). Needs the product owner's rules before a slice (privacy, PRD §12).
**Out:** fees, attendance (own modules).

## 4. Screens

Tabs under the header (`StudentsTabs`): Register, Corrections (with the number waiting), ID cards, Promote, each only for people who may open it. Admitting, importing and one student's profile are pages under the register, with a way back.

| Screen                                | Role(s)                                  | Notes                                                                                                                                        |
| ------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Students (`/students`)                | Read: Principal, Admin Staff, Accountant | Search (name / adm. no. / parent phone), class → section → status filters, 25 per page. Empty states send you to Settings/Classes if needed. |
| Admit a student (`/students/new`, ⌘K) | Admin Staff, Super Admin                 | 3 steps: Student · Parents & guardians · Class & admission. Validated with the same Zod schema as the API. Sibling suggestion by mobile.     |
| Student profile (`/students/:id`)     | Read roles; edits for managers           | Details, guardians (primary, siblings, call/email links), class history; edit, change section, mark left / re-admit.                         |

## 5. Data (shared kernel)

- `students` — `admission_no` (unique), names, `gender`, `dob`, `blood_group`, `category`, `aadhaar_last4` (**last 4 digits only**, DB check), `apaar_id` (unique), `udise_pen` (unique), `address`, `previous_school`, `status` (`active`/`left`/`graduated`), `admitted_on`, `left_on`. PII columns tagged `/// @pii`.
- `guardians` — `name`, `phone` (10-digit Indian mobile), `email`, `occupation`, `user_id` (their parent-app login, see §8d). Shared between siblings.
- `student_guardians` — `(student_id, guardian_id)` PK, `relation`, `is_primary` (one primary per student: partial unique index).
- `enrollments` — one per student per year: `section_id` (FK **restrict**: sections/classes with students can't be deleted), `roll_no` (unique per section), `status`.

## 6. API (prefix `/api/v1/students`)

| Method         | Path                         | Permission                | Notes                                                                                                                                                               |
| -------------- | ---------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET            | ``                           | `students:student:read`   | `q, classId, sectionId, status (active/left/graduated/all), page, pageSize` → `{data, total, page, pageSize, year}`.                                                |
| POST           | ``                           | `students:student:manage` | Admission `{admissionNo?, admittedOn?, student, guardians[1–4], enrollment{sectionId, rollNo?}}`. Blank admission no. → next number from Settings → Numbering. 201. |
| GET            | `/next-admission-no`         | manage                    | Highest all-digit admission no. + 1.                                                                                                                                |
| GET            | `/guardians?phone=`          | manage                    | Guardians with that mobile and their children (sibling linking).                                                                                                    |
| GET / PATCH    | `/:id`                       | read / manage             | PATCH edits fields or `status`; leaving sets `left_on` and the enrolment status.                                                                                    |
| PUT            | `/:id/enrollment`            | manage                    | Section + roll no. for the current year.                                                                                                                            |
| POST           | `/:id/guardians`             | manage                    | Link existing (`guardianId`) or new guardian. Max 4.                                                                                                                |
| PATCH / DELETE | `/:id/guardians/:guardianId` | manage                    | Edit, `isPrimary: true`, or unlink (409 if it's the last one).                                                                                                      |

Errors: 409 for duplicate admission no. / APAAR / PEN, a taken roll no. ("Roll no. 1 in Class 8-A is already Aarav Sharma's."), no current year, section from another year.

## 7. Permissions

| Permission                   | Default roles (new installs)                          |
| ---------------------------- | ----------------------------------------------------- |
| `students:student:read`      | Principal, Admin Staff, Accountant                    |
| `students:student:manage`    | Admin Staff (Super Admin: everything)                 |
| `students:correction:create` | Admin Staff (all); Teacher, Class Teacher (own-class) |
| `students:correction:review` | Admin Staff, Principal                                |

Teachers and class teachers get `students:student:read` with scope **own-class** (new installs): only students of sections they are class teacher of this year; others are 404. `GET /students` returns `scope: {kind: 'all' | 'own-class', sections}` so the UI can say "Your class: Class 8-A". Dashboard tile "Students" shows their class count (or the school total for office staff). Existing installations keep their role grants; grant these from **Roles**.

**Public API** addition (attendance student year): `studentYears(db, studentId)` → `{ studentId, name, years: [{ yearId, yearLabel, sectionId, classLabel, sectionName, rollNo, status }] }` newest year first, or null.

## 8. Events

**Publishes:** `students.student.admitted {studentId, sectionId, yearId}`. SSE `students.changed`.

## 8a. Promotion (0.2.0)

Year-end flow: add next year in Settings → **Classes → Copy to next year** (academics rollover) → **Students → Promote**, one section at a time → make next year current.

- `GET /students/promotion/preview?sectionId&toYearId` — the section's students with a suggestion each: promote to the next class in the ladder (same section letter when it exists; same stream; after Class 10 the user picks a stream), graduate at the top of the ladder. Students already placed in the target year are shown as done.
- `POST /students/promotion` `{fromYearId, toYearId, items:[{studentId, action: promote|detain|leave|graduate, sectionId?}], renumber}` — all or nothing. Promote must go to a higher class; "Repeat class" (detain) must stay in the same class and stream. Creates the new year's enrolment and marks last year's as `promoted` / `detained` / `left` (history kept). Leave/graduate set the student's status and `left_on`. `renumber` gives the new arrivals roll numbers in name order after the section's last roll no. One `students.promotion` audit entry; event `students.promoted`.

## 8b. Photo, documents and ID cards (0.3.0)

- **Photo:** `PUT /students/:id/photo` `{fileName, file (base64)}` (manage), `DELETE` to remove. The web app resizes to 600 px and re-encodes as JPEG first (drops EXIF/GPS). Readers (incl. own-class teachers) get a signed `photoUrl` in list and profile.
- **Documents:** `POST /students/:id/documents` `{type, title?, fileName, file}` (PDF/JPG/PNG ≤ 5 MB), `DELETE /students/:id/documents/:documentId`. Types: birth certificate, TC, previous marksheet, caste, income, medical, migration, other — **no Aadhaar copy** (we keep only its last 4 digits). `documents` appear on the profile only for `students:student:manage` (office); `null` for teachers.
- **ID cards:** `GET /students/id-cards?sectionId=` (manage) → school name/contact, year + validity, one card per active student (photo link, adm. no., roll, DOB, blood group, primary guardian + phone, address). The web page `/students/id-cards` prints 85.6 × 54 mm cards, 10 per A4, from the browser ("Save as PDF" for a file). QR holds `ADM:<admission no.>` only — no personal data.
- Audit: `students.photo.set/remove`, `students.document.add/remove` with file id, size and hash, never content or names.

## 8c. Correction requests (0.4.0)

People who can't edit a record ask for a change; a reviewer approves or rejects it. Office staff keep editing directly (decision 2026-11-22); they can also **log a parent's request** (phone, letter, at the desk) for the record. Parents will raise requests in the same queue once the parent portal exists.

- **Fields:** student — first/middle/last name, gender, DOB, blood group, category, Aadhaar last 4, APAAR ID, UDISE PEN, address, previous school; guardian — name, mobile, email (shared by siblings).
- **Raise:** `POST /students/:id/corrections` `{changes:[{target:'student', field, to} | {target:'guardian', guardianId, field, to}], reason, requestedByGuardianId?, evidenceDocumentId?}` (`students:correction:create`; own-class teachers get 404 outside their sections). Values are checked with the **same schemas as a direct edit** and stored normalised (e.g. mobile as 10 digits), with the value at the time (`from`). No-op changes, a field twice, and a second open request for the same field are refused.
- **Review:** `GET /students/corrections?status=` (reviewers: all; others: their own; `pendingCount`), `GET /students/:id/corrections` (anyone who can see the student), `POST /students/corrections/:id/decision` `{decision: approve|reject, note}` (`students:correction:review`; reject needs a note), `POST /students/corrections/:id/withdraw` (requester or reviewer).
- **Approval** claims the request atomically (`pending → approved`), then applies it through `update` / `updateGuardian` — the normal edit path, rules and audit. If that fails, the request goes back to pending. It is refused when a field **changed after the request** ("…was changed after this request was made") or a guardian was unlinked.
- **Table** `student_corrections` — `student_id` (cascade), `status` (DB check), `changes` jsonb (`@pii`: from/to values), `reason`, `requested_by`, `requested_by_guardian_id` (set null), `evidence_document_id` (set null), `decided_by/at`, `decision_note`.
- **Audit:** `students.correction.create|approve|reject|withdraw` with field names, guardian-asked and proof flags — never the values. Proof links are shown to reviewers and office staff only.
- **Web:** "Request a correction" on the student page (teachers) / "Log a parent's request" (office); request history card on the profile; `/students/corrections` queue with Waiting/Approved/Rejected/Withdrawn/All tabs, Was → Should be table, warning when the record changed since; "Corrections" link with the waiting count on the Students page; ⌘K "Review correction requests".

## 8d. Parent app access (0.5.0, Phase 2 parent portal slice 1)

- **Turn on** (`POST /students/guardians/:guardianId/access`, `students:guardian:access`, office): creates a login for the guardian with the `parent` role (name, mobile and email from the record) and links it (`guardians.user_id`). How they sign in follows the school's choice (Settings → Parent sign-in, `core.auth`): codes need nothing more; with **email + password** the response carries a one-time `temporaryPassword` (shown once, changed at first sign-in). Email-only schools need a guardian email first (409). The office doing this is how the school vouches for the guardian; signing in proves the phone/email. A mobile or email that belongs to another login is refused (409). Turning it on again re-enables the same login.
- **New password** (`POST …/access/password`): a fresh one-time password (email + password schools only).
- **Turn off** (`POST …/access/revoke`): the login is disabled and every session ends; the link is kept.
- **Mobile, email or name edits** on the guardian (directly or via an approved correction) move the login too; a new number or email ends the old sessions.
- **Profile:** each guardian has `appAccess: none | on | off`; office staff see **Parent app** on/off with a confirmation that names the number and how many children they'll see.
- **Parents** (`students:child:read`, granted to the Parent role with scope own-children): `GET /students/my-children` → `{ guardianName, data: [{ id, name, firstName, admissionNo, relation, classLabel, sectionName, sectionId, rollNo, photoUrl }] }`, only current (active) students linked to **their own guardian record**. Parents get no other student routes (403). Web: `/family` (child switcher + child card, 360 px first; other modules add cards through `childCards`, e.g. attendance, leave and fees); the dashboard sends portal-only users there.
- **Audit:** `students.guardian.access.grant|revoke|password` with ids, methods and a password-issued flag only (no phone, email or password).

## 9. Privacy

- Full Aadhaar is rejected by validation ("only its last 4 digits") and blocked by a DB check.
- Logs redact phone, DOB, email, address and Aadhaar fields.
- The audit log records **what** changed (field names, admission no., placement), never the personal values.

## 12. Acceptance criteria

- [x] Admit with an auto admission no., guardian and section in one transaction; audited without PII.
- [x] Same guardian name + mobile links siblings; the profile shows them.
- [x] Taken roll no., duplicate admission no. and full Aadhaar are rejected with clear messages.
- [x] Search by name, admission no. and parent phone; filter by section; paging.
- [x] Move section; mark left (hidden by default, record kept); re-admit.
- [x] Guardians: add, make primary, remove; the last one can't be removed.
- [x] Sections/classes with students can't be deleted.
- [x] Accountant read-only; Teacher no access; toggle contract passes.

## 14. Changelog

- 0.1.0 — register, guardians, enrolment, admission wizard, profile.
- 0.3.0 — photos, documents, ID cards.
- 0.4.0 — correction requests (raise, review queue, approve applies via the normal edit path).
- 0.5.0 — parent app access (turn on/off per guardian, login follows phone edits) and `GET /my-children`.
- 0.2.0 — promotion to the next year (preview with suggestions, promote / repeat / left / graduated, renumbering).
