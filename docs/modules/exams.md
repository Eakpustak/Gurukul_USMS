# Module: `exams` — Exams & Results

- **Status:** Slice 1 built (off by default)
- **Phase:** 4 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** academics
- **Depends on:** `academics`, `core.settings`

## 1. Purpose

Run the school's exams inside USMS: plan each exam and its date sheet, enter and approve marks, turn them into results with the school's grading, and print report cards. The product is board-agnostic (PRD §12 Q1): each school sets its own exams, grading and report card. Slice 1 is the plan: exams of a year and, per class, which subjects are written on which day, out of how many marks.

## 2. Users & stories

- As the **office / principal** (exam coordinator), I want to add the year's exams (Unit Test 1, Half-yearly, Annual…) with their dates, so that everyone plans around the same window.
- As the **office**, I want to set each class's date sheet (subject, date, time, duration, max and pass marks), so that teachers know when each paper is and what it is out of.
- As a **teacher**, I want to see the date sheets, so that I can finish the syllabus and set papers in time.
- Later: as a **teacher**, enter marks for my subject; as the **principal**, approve and publish results; as a **parent**, see the date sheet and, after publishing, results and the report card.

## 3. Scope

**In (slice 1):** exams per academic year (name, kind, first and last day); a date sheet per class: for each of the class's subjects at most one paper with date (inside the exam's days), optional start time and duration, max marks (1–1000, whole) and optional pass marks (0 … max); a class can't have two timed papers that overlap; changing the exam's days can't leave papers outside them; removing an exam removes its date sheets (no marks exist yet). Exams page and date sheet editor; audit on every write; live refresh.
**Out (for now):** marks entry, grade scales, weightage, results, report cards, hall tickets, rooms and invigilators, showing the date sheet to parents, events/calendar entries for exams, co-scholastic grading (next slices; rules in §13).

## 4. Screens

| Screen                    | Role(s)                                                         | Notes                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exams (`/exams`)          | `exams:exam:read` (principal, office, teachers, class teachers) | Year picker (current year first). Exams by first day: name, kind, days, how many classes have a date sheet and papers. **Add exam** / edit (name, kind, first and last day) and **Remove** (asks once more) for managers. Empty, loading and error states.                                                                                                              |
| Date sheet (`/exams/:id`) | read: same; edit: `exams:exam:manage` (principal, office)       | Class picker (with "n papers" per class). For the chosen class, one row per subject it takes: date (limited to the exam's days), start time, duration (minutes), max marks, pass marks; leave the date empty to have no paper. **Set the same max / pass marks for every row**. Save replaces the class's date sheet; errors show on their row. Read-only for teachers. |

## 5. Data

- **`exam_exams`** (migration `exam_datesheet`): `id`, `school_id`, `academic_year_id` (FK academic years, restrict), `name` (2–60; unique per year, any case), `kind` (`unit_test | term | final | other`, DB check), `starts_on`, `ends_on` (date; ends ≥ starts, ≤ 62 days, inside the year: service), `created_by`, `updated_by`, `created_at`, `updated_at`. Index `(school_id, academic_year_id, starts_on)`. RLS.
- **`exam_papers`**: `id`, `school_id`, `exam_id` (cascade), `class_id` (FK classes, cascade), `subject_id` (FK subjects, restrict), `date`, `start_time` (`HH:MM`, school local time, nullable), `duration_min` (15–480, nullable), `max_marks` (1–1000), `pass_marks` (0 … max_marks, nullable), audit columns. Unique `(exam_id, class_id, subject_id)`; index `(class_id, date)`. RLS.
- Marks are whole numbers for now; whether halves are allowed is open (§13).

## 6. API

All routes need sign-in; module off → `403 MODULE_DISABLED`.

| Method & path                                   | Permission          | Notes                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/exams?yearId=`                     | `exams:exam:read`   | `{ year, years, data: Exam[] (by first day), canManage }`. Default: current year; unknown year → 404. Exam: `{ id, name, kind, startsOn, endsOn, classes, papers }`.                                                                                                                                                                       |
| `POST /api/v1/exams`                            | `exams:exam:manage` | `{ yearId, name, kind, startsOn, endsOn }` → 201 Exam. Days outside the year, `endsOn < startsOn` or > 62 days → 400; same name in the year (any case) → 400 on `name`.                                                                                                                                                                    |
| `GET /api/v1/exams/:id`                         | `exams:exam:read`   | `{ exam, year, classes: [{ id, label, subjects: [{ id, code, name, isOptional }], papers: Paper[] }], canManage }`. Paper: `{ id, subjectId, date, startTime, durationMin, maxMarks, passMarks }`.                                                                                                                                         |
| `PATCH /api/v1/exams/:id`                       | `exams:exam:manage` | Any of name, kind, startsOn, endsOn. New days that would leave papers outside → 409 naming how many.                                                                                                                                                                                                                                       |
| `DELETE /api/v1/exams/:id`                      | `exams:exam:manage` | Removes the exam and its date sheets.                                                                                                                                                                                                                                                                                                      |
| `PUT /api/v1/exams/:id/classes/:classId/papers` | `exams:exam:manage` | `{ papers: [{ subjectId, date, startTime?, durationMin?, maxMarks, passMarks? }] }` replaces the class's date sheet (empty = none). Class not in the exam's year → 404; subject twice or not taken by the class, date outside the exam, pass > max, overlapping timed papers → 400 with the row's path. Same set again → no-op (no audit). |

## 7. Permissions

| Key                 | Meaning                                      | Default roles                                                     |
| ------------------- | -------------------------------------------- | ----------------------------------------------------------------- |
| `exams:exam:read`   | See exams and date sheets                    | super admin, principal, admin staff, teacher, class teacher (all) |
| `exams:exam:manage` | Add, change and remove exams and date sheets | super admin, principal, admin staff                               |

## 8. Events

**Publishes:** none yet (SSE `exams.changed` for live refresh). **Subscribes:** none.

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

## 13. Risks / open questions

To decide with the product owner before the slices that need them (PRD §12 Q1: grading is decided with `exams`):

1. **Grading scale**: marks → grade bands per school (e.g. CBSE A1–E, state board divisions), one scale for the school or per class group (primary vs secondary)? Grade on each subject, on the total, or both?
2. **Pass rule**: per subject (pass marks) and/or overall %, grace marks, compartment / re-exam, how absent and medical-absent count.
3. **Marks**: whole numbers only, or halves (e.g. 32.5)? Theory + practical / internal split per paper?
4. **Weightage**: how exams add up to a term or year result (e.g. UT 10 % + Half-yearly 30 % + Annual 60 %), and best-of rules for unit tests.
5. **Approval**: who locks marks (subject teacher submits → class teacher → principal?), who publishes, and can published results be corrected (with audit)?
6. **Report card**: layout per board, bilingual (PRD §12 Q4), co-scholastic areas and their grading, attendance on the card, rank shown or not, teacher remarks.
7. **Parents**: see the date sheet as soon as it's set or when published? Results only after publishing (RBAC.md §3).

## 14. Changelog

- 0.1.0 — slice 1: exams per year and class date sheets.
