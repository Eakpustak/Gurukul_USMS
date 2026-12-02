# Module: `exams` — Exams & Results

- **Status:** Slices 1–2 built (off by default)
- **Phase:** 4 · **Owner:** EakPustak · **Version:** 0.2.0
- **Group:** academics
- **Depends on:** `academics`, `students`, `core.settings` (who teaches where: `ctx.scopes`, supplied by `staff`)

## 1. Purpose

Run the school's exams inside USMS: plan each exam and its date sheet, enter and approve marks, turn them into results with the school's grading, and print report cards. The product is board-agnostic (PRD §12 Q1): each school sets its own exams, grading and report card. Slice 1 is the plan: exams of a year and, per class, which subjects are written on which day, out of how many marks.

## 2. Users & stories

- As the **office / principal** (exam coordinator), I want to add the year's exams (Unit Test 1, Half-yearly, Annual…) with their dates, so that everyone plans around the same window.
- As the **office**, I want to set each class's date sheet (subject, date, time, duration, max and pass marks), so that teachers know when each paper is and what it is out of.
- As a **teacher**, I want to see the date sheets, so that I can finish the syllabus and set papers in time.
- As a **subject teacher**, I want to enter my subject's marks for the sections I teach on one grid (typing or pasting a column from Excel), with AB / ML / EX for those who missed the paper, so that results don't need a paper register.
- As a **class teacher**, I want to enter marks for any subject of my section, so that I can fill gaps.
- Later: as the **principal**, approve and publish results; as a **parent**, see the date sheet and, after publishing, results and the report card.

## 3. Scope

**In (slice 1):** exams per academic year (name, kind, first and last day); a date sheet per class: for each of the class's subjects at most one paper with date (inside the exam's days), optional start time and duration, max marks (1–1000, whole) and optional pass marks (0 … max); a class can't have two timed papers that overlap; changing the exam's days can't leave papers outside them; removing an exam removes its date sheets (no marks exist yet). Exams page and date sheet editor; audit on every write; live refresh. **Half marks** switch on the Exams page (managers).
**In (slice 2):** marks entry: one mark sheet per paper × section of its class; each student gets marks (0 … max; whole, or halves when the school turns **Half marks** on) or a code **AB / ML / EX** (§13); marks open on the paper's day; save sends only changed rows; who may enter follows §13 (4). A paper with marks can't be dropped from the date sheet nor its max lowered below a mark; an exam with marks can't be removed; date sheet saves update papers in place.
**Out (for now):** paper parts (theory / practical), submit → check → lock (§13 (3)), grade scales, weightage, results, report cards, hall tickets, rooms and invigilators, showing the date sheet to parents, events/calendar entries for exams, co-scholastic grading (next slices; rules in §13).

## 4. Screens

| Screen                            | Role(s)                                                                                   | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exams (`/exams`)                  | `exams:exam:read` (principal, office, teachers, class teachers)                           | Year picker (current year first). Exams by first day: name, kind, days, how many classes have a date sheet and papers. **Add exam** / edit (name, kind, first and last day) and **Remove** (asks once more) for managers. Empty, loading and error states.                                                                                                                                                                                                                                                                                                                             |
| Date sheet (`/exams/:id`)         | read: same; edit: `exams:exam:manage` (principal, office)                                 | Class picker (with "n papers" per class). For the chosen class, one row per subject it takes: date (limited to the exam's days), start time, duration (minutes), max marks, pass marks; leave the date empty to have no paper. **Set the same max / pass marks for every row**. Save replaces the class's date sheet; errors show on their row. Read-only for teachers.                                                                                                                                                                                                                |
| Marks (`/exams/:id/marks?sheet=`) | `exams:marks:enter` (own-class: subjects and sections taught; class teacher: own section) | **Enter marks** on the date sheet. Sheet picker grouped by class and section (entered / students). Grid by roll no.: one cell per student, takes a number or AB / ML / EX (any case); Enter / ↓ / ↑ move between rows; a column pasted from Excel fills down. Live hints: error under the cell, Absent / Medical / Exempt and **Below pass** badges. Footer: n of m entered, unsaved changes, **Save marks**. Before the paper's day: read-only notice. Students who left the section after marking show last, read-only. Empty state when the user teaches nothing on the date sheet. |

## 5. Data

- **`exam_exams`** (migration `exam_datesheet`): `id`, `school_id`, `academic_year_id` (FK academic years, restrict), `name` (2–60; unique per year, any case), `kind` (`unit_test | term | final | other`, DB check), `starts_on`, `ends_on` (date; ends ≥ starts, ≤ 62 days, inside the year: service), `created_by`, `updated_by`, `created_at`, `updated_at`. Index `(school_id, academic_year_id, starts_on)`. RLS.
- **`exam_papers`**: `id`, `school_id`, `exam_id` (cascade), `class_id` (FK classes, cascade), `subject_id` (FK subjects, restrict), `date`, `start_time` (`HH:MM`, school local time, nullable), `duration_min` (15–480, nullable), `max_marks` (1–1000), `pass_marks` (0 … max_marks, nullable), audit columns. Unique `(exam_id, class_id, subject_id)`; index `(class_id, date)`. RLS.
- **`exam_marks`** (migration `exam_marks`, slice 2): `id`, `school_id`, `paper_id` (FK papers, **restrict**), `student_id` (FK students, restrict), `section_id` (FK sections, restrict: the sheet the mark belongs to), `marks` numeric(5,1) (0–1000 in steps of 0.5; ≤ the paper's max: service), `code` (`AB | ML | EX`), exactly one of marks / code (DB checks), audit columns. Unique `(paper_id, student_id)`; indexes `(paper_id, section_id)`, `student_id`, `section_id`. RLS.
- **`exam_settings`** (one row per school; missing = defaults): `half_marks` (default false), `updated_by`, `updated_at`. RLS.

## 6. API

All routes need sign-in; module off → `403 MODULE_DISABLED`.

| Method & path                                                 | Permission          | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/exams?yearId=`                                   | `exams:exam:read`   | `{ year, years, data: Exam[] (by first day), canManage }`. Default: current year; unknown year → 404. Exam: `{ id, name, kind, startsOn, endsOn, classes, papers }`.                                                                                                                                                                                                                                                                                                               |
| `POST /api/v1/exams`                                          | `exams:exam:manage` | `{ yearId, name, kind, startsOn, endsOn }` → 201 Exam. Days outside the year, `endsOn < startsOn` or > 62 days → 400; same name in the year (any case) → 400 on `name`.                                                                                                                                                                                                                                                                                                            |
| `GET /api/v1/exams/:id`                                       | `exams:exam:read`   | `{ exam, year, classes: [{ id, label, subjects: [{ id, code, name, isOptional }], papers: Paper[] }], canManage }`. Paper: `{ id, subjectId, date, startTime, durationMin, maxMarks, passMarks }`.                                                                                                                                                                                                                                                                                 |
| `PATCH /api/v1/exams/:id`                                     | `exams:exam:manage` | Any of name, kind, startsOn, endsOn. New days that would leave papers outside → 409 naming how many.                                                                                                                                                                                                                                                                                                                                                                               |
| `DELETE /api/v1/exams/:id`                                    | `exams:exam:manage` | Removes the exam and its date sheets; any marks entered → 409.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `PUT /api/v1/exams/:id/classes/:classId/papers`               | `exams:exam:manage` | `{ papers: [{ subjectId, date, startTime?, durationMin?, maxMarks, passMarks? }] }` replaces the class's date sheet (empty = none). Class not in the exam's year → 404; subject twice or not taken by the class, date outside the exam, pass > max, overlapping timed papers → 400 with the row's path. Same set again → no-op (no audit). Papers are updated in place (marks stay); leaving out a paper with marks → 409; max below an entered mark → 400 on `papers.i.maxMarks`. |
| `GET /api/v1/exams/settings`                                  | `exams:exam:read`   | `{ halfMarks, canManage }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `PUT /api/v1/exams/settings`                                  | `exams:exam:manage` | `{ halfMarks }`. Turning halves off while any mark has a half → 409 naming how many. Audited.                                                                                                                                                                                                                                                                                                                                                                                      |
| `GET /api/v1/exams/:id/mark-sheets`                           | `exams:marks:enter` | `{ exam, data: [{ paperId, subject, classId, classLabel, sectionId, sectionName, date, maxMarks, students, entered }] }`: sheets the caller may enter, by class, section, date.                                                                                                                                                                                                                                                                                                    |
| `GET /api/v1/exams/papers/:paperId/sections/:sectionId/marks` | `exams:marks:enter` | `{ exam, sheet, passMarks, halfMarks, open, rows: [{ studentId, name, admissionNo, rollNo, inSection, marks, code }] }`. Section not of the paper's class → 404; outside the caller's subjects / sections → 403.                                                                                                                                                                                                                                                                   |
| `PUT /api/v1/exams/papers/:paperId/sections/:sectionId/marks` | `exams:marks:enter` | `{ marks: [{ studentId, marks, code }] }` (1–200 changed rows; both null clears). Before the paper's day → 409; student not in the section, listed twice, over max, a half when whole marks only, marks and a code → 400 on `marks.i.*`. Changed rows audited once (`exams.marks.update`, before/after per student); nothing changed → no audit.                                                                                                                                   |

## 7. Permissions

| Key                 | Meaning                                                                                               | Default roles                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `exams:exam:read`   | See exams and date sheets                                                                             | super admin, principal, admin staff, teacher, class teacher (all)             |
| `exams:exam:manage` | Add, change and remove exams and date sheets                                                          | super admin, principal, admin staff                                           |
| `exams:marks:enter` | Enter marks (own-class: subject teacher of that subject and section, or class teacher of the section) | super admin, principal, admin staff (all); teacher, class teacher (own-class) |

## 8. Events

**Publishes:** none yet (SSE `exams.changed` for live refresh, also on marks and settings). **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                    |
| ------------ | ------- | -------------------------- |
| module       | off     | The whole module (toggle). |

## 10. Jobs / integrations

None.

## 11. Dashboard widgets & ⌘K commands

None yet. Nav: **Exams** (`/exams`).

## 12. Acceptance criteria

- [x] Office adds Half-yearly (2 weeks) for the current year; a second "half-yearly" in the same year is refused.
- [x] Office sets Class 6's date sheet: five subjects, a date each inside the exam, max 80, pass 27; a subject Class 6 doesn't take, a date outside the exam, pass > max or two overlapping timed papers are refused with the row named.
- [x] Moving the exam's days so that a paper falls outside is refused until the paper is moved.
- [x] Teachers see exams and date sheets but can't change them; accountants and parents can't see them.
- [x] Every write is audited; saving the same date sheet again changes nothing.
- [x] Module off → 403 (toggle contract test).
- [x] Slice 2: a maths teacher of 6-A sees only 6-A Maths; the class teacher of 6-B every 6-B subject; other teachers nothing; accountants 403.
- [x] Marks open on the paper's day; 35, AB and 40 saved and audited once; the same again changes nothing; over max, halves with whole marks only, a 6-B student on the 6-A sheet and marks + code are refused on the row; clearing a row removes the mark.
- [x] Half marks: the office turns them on, 32.5 saves; turning them off while a half exists → 409.
- [x] A paper with marks can't leave the date sheet nor drop its max below a mark; other edits keep the paper and its marks; an exam with marks can't be removed.

## 13. Decisions and open questions

**Decided 2026-12-02** (product owner; rules for marks entry):

1. **Marks: a school setting, and papers can have parts.** Whole or half marks (e.g. 32.5) is a per-school setting, default whole. A paper can be split into parts (theory, practical, internal…), each with its own max marks; the paper's marks are the parts added up (parts: a later slice).
2. **Missed papers: codes AB / ML / EX.** **AB** absent: counts as 0 and fails the paper. **ML** medical: left out of the total and percentage. **EX** exempt (not taken): left out too. Codes show on the grid and on the report card.
3. **Approval: subject teacher → class teacher → principal.** The subject teacher enters and submits a section's marks; the class teacher checks the whole section; the principal locks. A change after locking needs the principal to unlock with a reason, audited (a later slice).
4. **Who enters: own subject and section.** A subject teacher enters marks only for the subjects and sections they teach (staff assignments); a class teacher also for every subject of their own section; principal and office for everyone.

Still open (before the slices that need them; PRD §12 Q1: grading is decided with `exams`):

1. **Grading scale**: marks → grade bands per school (e.g. CBSE A1–E, state board divisions), one scale for the school or per class group (primary vs secondary)? Grade on each subject, on the total, or both?
2. **Pass rule**: per subject (pass marks) and/or overall %, grace marks, compartment / re-exam (how AB / ML / EX count: decided above).
3. ~~Marks~~: decided above.
4. **Weightage**: how exams add up to a term or year result (e.g. UT 10 % + Half-yearly 30 % + Annual 60 %), and best-of rules for unit tests.
5. **Publishing**: who publishes results, and can published results be corrected (with audit)? (Locking: decided above.)
6. **Report card**: layout per board, bilingual (PRD §12 Q4), co-scholastic areas and their grading, attendance on the card, rank shown or not, teacher remarks.
7. **Parents**: see the date sheet as soon as it's set or when published? Results only after publishing (RBAC.md §3).

## 14. Changelog

- 0.1.0 — slice 1: exams per year and class date sheets.
- 0.2.0 — slice 2: marks entry grid (AB / ML / EX, half marks setting, own subject + section).
