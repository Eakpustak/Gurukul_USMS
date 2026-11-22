# Module: `students` — Students

- **Status:** In progress (Phase 1, slice 4)
- **Phase:** 1 · **Version:** 0.1.0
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
**Next slices:** parent logins, correction requests.
**Out:** fees, attendance (own modules).

## 4. Screens

| Screen                                | Role(s)                                  | Notes                                                                                                                                        |
| ------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Students (`/students`)                | Read: Principal, Admin Staff, Accountant | Search (name / adm. no. / parent phone), class → section → status filters, 25 per page. Empty states send you to Settings/Classes if needed. |
| Admit a student (`/students/new`, ⌘K) | Admin Staff, Super Admin                 | 3 steps: Student · Parents & guardians · Class & admission. Validated with the same Zod schema as the API. Sibling suggestion by mobile.     |
| Student profile (`/students/:id`)     | Read roles; edits for managers           | Details, guardians (primary, siblings, call/email links), class history; edit, change section, mark left / re-admit.                         |

## 5. Data (shared kernel)

- `students` — `admission_no` (unique), names, `gender`, `dob`, `blood_group`, `category`, `aadhaar_last4` (**last 4 digits only**, DB check), `apaar_id` (unique), `udise_pen` (unique), `address`, `previous_school`, `status` (`active`/`left`/`graduated`), `admitted_on`, `left_on`. PII columns tagged `/// @pii`.
- `guardians` — `name`, `phone` (10-digit Indian mobile), `email`, `occupation`, `user_id` (future parent login). Shared between siblings.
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

| Permission                | Default roles (new installs)          |
| ------------------------- | ------------------------------------- |
| `students:student:read`   | Principal, Admin Staff, Accountant    |
| `students:student:manage` | Admin Staff (Super Admin: everything) |

Teachers and class teachers get `students:student:read` with scope **own-class** (new installs): only students of sections they are class teacher of this year; others are 404. `GET /students` returns `scope: {kind: 'all' | 'own-class', sections}` so the UI can say "Your class: Class 8-A". Dashboard tile "Students" shows their class count (or the school total for office staff). Existing installations keep their role grants; grant these from **Roles**.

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
- 0.2.0 — promotion to the next year (preview with suggestions, promote / repeat / left / graduated, renumbering).
