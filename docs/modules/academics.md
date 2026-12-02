# Module: `academics` — Classes & sections

- **Status:** In progress (Phase 1, slices 2–3)
- **Phase:** 1 · **Version:** 0.1.0
- **Group:** academics · **On by default** (nearly every module depends on it)
- **Depends on:** `core.settings` · **Used by (planned):** `students`, `attendance`, `fees`, `exams`, `timetable`, `homework`

## 1. Purpose

The class ladder for each academic year — Nursery, LKG, UKG, Classes 1–12, with Science / Commerce / Arts streams in 11–12 — the sections inside each class, and the subjects each class studies. Board-agnostic: CBSE, CISCE (ICSE/ISC) and state-board schools share one model; the board only changes the starter subject list. Students, attendance, fees and exams all hang off a section.

## 2. Users & stories

- As a **Super Admin**, I tick exactly the classes my school runs (no fixed Nursery → 12), give each its own number of sections, and add custom names like Play Group or Bridge course.
- As a **Teacher / Accountant / Principal**, I can see the class list.

## 3. Scope

**In (0.2.0):** classes per academic year (name, optional stream, ladder order), sections (name, optional seats), quick setup, search; subject catalog (code, name, scholastic/co-scholastic), class ↔ subject links with an optional (elective) flag, board starters (CBSE, CISCE, State board).
**Next slices:** class teacher and subject teachers (need `staff`), year rollover (copy classes + subjects to next year), block deleting classes/sections/subjects that have students or marks.

## 4. Screens

| Screen                 | Role(s)                                                                              | Notes                                                                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Subjects (`/subjects`) | Same as Classes                                                                      | Catalog with search, type filter and how many classes take each subject. The board-starter panel (shown automatically when empty) preselects the school profile's board.                         |
| Classes (`/classes`)   | Read: Teacher, Class Teacher, Accountant, Principal, Admin Staff · Edit: Super Admin | Grouped by stage (Pre-primary, Primary 1–5, Middle 6–8, Secondary 9–10, Senior secondary 11–12). Quick setup panel shows automatically when the year has no classes. Search matches "8-B" style. |

## 5. Data (shared kernel, plain table names)

- `classes` — `academic_year_id` (FK → `academic_years`, restrict), `name` ("Nursery", "8"), `stream` (`science`/`commerce`/`arts`/null, DB check), `sort_order` (Nursery 0, LKG 1, UKG 2, Class n = n+2). Unique `(academic_year_id, name, stream)` **NULLS NOT DISTINCT** (needs Postgres ≥ 15).
- `subjects` — `code` (unique, upper-case), `name` (unique ignoring case — expression index), `kind` (`scholastic`/`co_scholastic`, DB check). School-wide, not per year.
- `class_subjects` — `class_id` (FK cascade), `subject_id` (FK cascade), `is_optional`. Unique `(class_id, subject_id)`.
- `school_profile.board` (`cbse`/`icse`/`state`/`other`, DB check) and `board_name` live in `core.settings`.
- `sections` — `class_id` (FK → `classes`, cascade), `name` (stored upper-case), `capacity` (null or > 0). Unique `(class_id, name)`.

## 6. API (prefix `/api/v1/academics`)

| Method         | Path                    | Permission               | Notes                                                                                                                                                                                 |
| -------------- | ----------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET            | `/classes?yearId=`      | `academics:class:read`   | Current year by default. `{ year: null, data: [] }` when no year is set.                                                                                                              |
| POST           | `/classes`              | `academics:class:manage` | `{name, stream?, sortOrder?, yearId?}`. "class 8" is stored as "8". 409 on duplicate; 409 if there's no current year.                                                                 |
| POST           | `/classes/quick-setup`  | `academics:class:manage` | `{classes: [{name, stream, sections?}], sections (default), yearId?}` → `{created, skipped}`. Idempotent. One audit entry.                                                            |
| PATCH          | `/classes/:id`          | `academics:class:manage` | Rename, change stream or order.                                                                                                                                                       |
| DELETE         | `/classes/:id`          | `academics:class:manage` | Deletes the class and its sections, and its fee structure if `fees` set one (cascade). 204.                                                                                           |
| POST           | `/classes/:id/sections` | `academics:class:manage` | `{name, capacity?}`. 409 on duplicate name.                                                                                                                                           |
| PATCH / DELETE | `/sections/:id`         | `academics:class:manage` |                                                                                                                                                                                       |
| GET            | `/subjects?yearId=`     | `academics:class:read`   | With `classCount` for the year.                                                                                                                                                       |
| POST           | `/subjects`             | `academics:class:manage` | `{code, name, kind}`. 409 if the code or name exists.                                                                                                                                 |
| POST           | `/subjects/starter`     | `academics:class:manage` | `{board: cbse/icse/state, yearId?}` → `{subjectsCreated, subjectsReused, links}`. Reuses subjects with the same code or name; never removes anything. 409 if the year has no classes. |
| PATCH / DELETE | `/subjects/:id`         | `academics:class:manage` | Delete also unlinks it from classes.                                                                                                                                                  |
| PUT            | `/classes/:id/subjects` | `academics:class:manage` | `{subjects: [{subjectId, isOptional}]}` replaces the class's list.                                                                                                                    |

`GET /classes` includes each class's `subjects`.

## 7. Permissions

| Permission               | Default roles (new installs)                                                  |
| ------------------------ | ----------------------------------------------------------------------------- |
| `academics:class:read`   | Principal, Admin Staff, Accountant, Teacher, Class Teacher (Super Admin: all) |
| `academics:class:manage` | Super Admin                                                                   |

Existing installations keep their role grants: add `academics:class:read` to roles from **Roles**.

**Public API** (`academics/index.ts`): `getSectionPlacement`, `listYearClasses`, `sectionSubjects`, `getClass(db, classId)` → `{ id, label, sortOrder, yearId }` (fees). `listYearClasses` also returns each class's `subjects` (`{ id, code, name, isOptional }`, by code) for exam date sheets.

## 8. Events

**Publishes:** `academics.classes.created {yearId, count}` (quick setup). SSE `academics.changed` → open pages refresh.

## 9. Flags & settings

None yet.

## 11. Dashboard widgets & ⌘K commands

⌘K: "Set up classes and sections".

## 12. Acceptance criteria

- [x] Quick setup creates Nursery → 12 with streams in 11–12 and chosen sections, in ladder order; rerunning skips existing classes.
- [x] Duplicate classes ("class 8" vs "8") and sections are rejected with clear messages.
- [x] Every write is audited; delete records what was removed.
- [x] Teacher can read, not edit; Parent can't read.
- [x] Toggle contract: off → 403 `MODULE_DISABLED`, on → 200.
- [x] CBSE starter links Physics/Chemistry/Maths (optional Biology) to Class 11 Science, Accountancy to Commerce, and nothing stream-specific to unstreamed 11–12; rerunning adds nothing.
- [x] Duplicate subject codes/names are rejected; class subject changes are audited.

## 13. Risks / open questions

- Board starters are typical lists, not official syllabi; boards change subject codes and combinations, so schools edit them.
- Grading schemes per board come with `exams` (Phase 4).
- Deleting a class is allowed while no students exist; the `students` module must block it once enrolments reference sections.

## 14. Changelog

- 0.1.0 — classes, sections, quick setup.
- 0.2.0 — subjects, class subjects, board starters (CBSE, CISCE, State board).
- 0.3.0 — `POST /academics/rollover {fromYearId?, toYearId}`: copy classes, sections, seats and subject links into a later year (idempotent, forward only, audited). UI: Classes → Copy to next year.
- 0.2.1 — flexible setup: pick any classes and streams, sections per class; class names like Play Group / KG / Sr. KG and Roman numerals (VIII) sort into the right stage; stage picker for custom names.
