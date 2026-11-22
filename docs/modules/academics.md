# Module: `academics` — Classes & sections

- **Status:** In progress (Phase 1, slice 2)
- **Phase:** 1 · **Version:** 0.1.0
- **Group:** academics · **On by default** (nearly every module depends on it)
- **Depends on:** `core.settings` · **Used by (planned):** `students`, `attendance`, `fees`, `exams`, `timetable`, `homework`

## 1. Purpose

The class ladder for each academic year — Nursery, LKG, UKG, Classes 1–12, with Science / Commerce / Arts streams in 11–12 — and the sections inside each class. Students, attendance, fees and exams all hang off a section.

## 2. Users & stories

- As a **Super Admin**, I set up all classes for the year in one click and adjust what's different (drop UKG, add section C, set seats).
- As a **Teacher / Accountant / Principal**, I can see the class list.

## 3. Scope

**In (0.1.0):** classes per academic year (name, optional stream, ladder order), sections (name, optional seats), quick setup, search.
**Next slices:** subjects + class-subject mapping, class teacher on a section (needs `staff`), year rollover (copy classes to next year), block deleting a class/section that has students (with `students`).

## 4. Screens

| Screen               | Role(s)                                                                              | Notes                                                                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Classes (`/classes`) | Read: Teacher, Class Teacher, Accountant, Principal, Admin Staff · Edit: Super Admin | Grouped by stage (Pre-primary, Primary 1–5, Middle 6–8, Secondary 9–10, Senior secondary 11–12). Quick setup panel shows automatically when the year has no classes. Search matches "8-B" style. |

## 5. Data (shared kernel, plain table names)

- `classes` — `academic_year_id` (FK → `academic_years`, restrict), `name` ("Nursery", "8"), `stream` (`science`/`commerce`/`arts`/null, DB check), `sort_order` (Nursery 0, LKG 1, UKG 2, Class n = n+2). Unique `(academic_year_id, name, stream)` **NULLS NOT DISTINCT** (needs Postgres ≥ 15).
- `sections` — `class_id` (FK → `classes`, cascade), `name` (stored upper-case), `capacity` (null or > 0). Unique `(class_id, name)`.

## 6. API (prefix `/api/v1/academics`)

| Method         | Path                    | Permission               | Notes                                                                                                                 |
| -------------- | ----------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| GET            | `/classes?yearId=`      | `academics:class:read`   | Current year by default. `{ year: null, data: [] }` when no year is set.                                              |
| POST           | `/classes`              | `academics:class:manage` | `{name, stream?, sortOrder?, yearId?}`. "class 8" is stored as "8". 409 on duplicate; 409 if there's no current year. |
| POST           | `/classes/quick-setup`  | `academics:class:manage` | `{classes: [{name, stream}], sections: ["A","B"], yearId?}` → `{created, skipped}`. Idempotent. One audit entry.      |
| PATCH          | `/classes/:id`          | `academics:class:manage` | Rename, change stream or order.                                                                                       |
| DELETE         | `/classes/:id`          | `academics:class:manage` | Deletes the class and its sections. 204.                                                                              |
| POST           | `/classes/:id/sections` | `academics:class:manage` | `{name, capacity?}`. 409 on duplicate name.                                                                           |
| PATCH / DELETE | `/sections/:id`         | `academics:class:manage` |                                                                                                                       |

## 7. Permissions

| Permission               | Default roles (new installs)                                                  |
| ------------------------ | ----------------------------------------------------------------------------- |
| `academics:class:read`   | Principal, Admin Staff, Accountant, Teacher, Class Teacher (Super Admin: all) |
| `academics:class:manage` | Super Admin                                                                   |

Existing installations keep their role grants: add `academics:class:read` to roles from **Roles**.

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

## 13. Risks / open questions

- Board and grading (PRD §12 Q1) affect subjects, the next slice.
- Deleting a class is allowed while no students exist; the `students` module must block it once enrolments reference sections.

## 14. Changelog

- 0.1.0 — classes, sections, quick setup.
