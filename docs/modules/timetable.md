# Module: `timetable` — Timetable

- **Status:** Slices 1–2 built (off by default)
- **Phase:** 4 (may slide into 5) · **Owner:** EakPustak · **Version:** 0.2.0
- **Group:** academics
- **Depends on:** `academics`, `staff`, `core.settings`

## 1. Purpose

Plan the school week: when each period starts and ends, and which subject and teacher each section has in each period, with clashes caught as the office builds it. Later the same timetable drives today's classes for teachers, the parent and student view, period-wise attendance and substitutions. Slice 1 is the bell: the school's bell schedules, with their periods and breaks for each working day.

## 2. Users & stories

- As the **office / principal** (timetable coordinator), I want to set the school's bell schedules (e.g. Primary and Senior), with periods and breaks and their times, so that every class's week is built on the right bell.
- As the **office**, I want a weekday to have its own periods (e.g. a Saturday half day), and some classes to work fewer days (pre-primary Monday–Friday), so that the bell matches how the school really runs.
- As a **teacher**, I want to see the bell schedules, so that I know when each period is.
- As the **office**, I want to build each section's week period by period (subject and teacher), with combined periods for two sections together and split periods for elective groups, and be stopped when a teacher or class is double-booked, so that the timetable works on the first day.
- As a **teacher**, I want to see any section's week, so that I know who teaches what and when.
- Later: as a **teacher**, see my week and today's classes; as a **parent / student**, see the class timetable.

## 3. Scope

**In (slice 1):** bell schedules (§13 (1)). A schedule has a name, the class names that use it (one schedule per class name, like grade scales; carries over years) and one school default for the rest (the first schedule; the default moves, never disappears, and can't be removed while others exist). It has 1–7 **day plans**, each for chosen weekdays (Monday–Sunday, each weekday in at most one plan) with its **periods and breaks** in time order: name, kind (period / break), start and end (HH:MM, end after start, no overlaps). The weekdays of a schedule's plans are its working days. **Timetable** page (`/timetable`) with a **Bell schedules** tab; audit on every write; live refresh.

**In (slice 2):** each section's **weekly grid** (§13 (2)–(3)), for the current year, on its class's bell (the schedule naming the class, else the default). A cell (weekday × period) holds **lessons**: subject (one the class takes) and teacher (any active staff member, or none yet). A lesson can be **combined**: one lesson for several sections on the same bell (one teacher, one subject, e.g. PE for 6-A + 6-B). A cell can be **split** into 2–6 lessons only when each names its **group** (Hindi group / Sanskrit group). Clashes are refused, by time on the weekday so classes on different bells are compared: a teacher in two overlapping lessons, and a section with overlapping lessons unless every one of them is a group. The grid suggests the section's subject teacher (Staff → subjects); choosing someone else offers **Make them the subject teacher** only when nobody is assigned yet (Staff keeps one subject teacher per section and subject, so the timetable never replaces one; marks entry follows Staff). Once lessons use a bell, its editor refuses to remove a period with lessons, make it a break, take a weekday with lessons off its plan, or move a class with lessons to another bell; a bell with lessons can't be removed. Every cell save audited; live refresh.

**Out (for now):** versions with a start date (slice 3), teacher and room views, workload report, substitutions, auto-generation, period-wise attendance, parent / student view.

## 4. Screens

| Screen                                    | Role(s)                                                    | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Timetable → Bell schedules (`/timetable`) | read: `timetable:bell:read`; edit: `timetable:bell:manage` | One card per schedule (default first, "Default" badge): name, classes as chips (or "Every other class"), each day plan as its weekdays ("Mon–Fri", "Sat") with its periods in a compact list (name, 08:00–08:40; breaks muted) and the day's span. **Add bell schedule** / **Edit** opens an editor: name, classes (chips from the current year's class names; a class used elsewhere shows where), default switch, day plans (weekday toggles; a weekday in another plan is disabled), periods table (name, kind, start, end; **Add period** continues from the last end with the last length; **Add break**), **Add day plan** (copies the first plan's periods). Errors on the row. Remove asks once more. Empty state: "No bell schedule yet", with a **Start from a sample** button (Mon–Fri 8 periods + Sat 5) for managers. 360 px first: cards stack, the periods table scrolls. |
| Timetable → Grid (`/timetable/grid`)      | read: `timetable:grid:read`; edit: `timetable:grid:manage` | Section picker (class-section, current year; remembers the last). No bell for the class → empty state linking to Bell schedules. One table per day plan: rows are its periods and breaks (times on the left), columns its weekdays; a cell shows each lesson's subject code, teacher ("No teacher" muted), group name and "+ 6-B" for combined; breaks span the row muted. Managers tap a cell to edit it: lessons with subject (the class's), teacher (assigned subject teacher first, marked "Subject teacher"), group (only when split), **Combine with** chips (same-bell sections); **Split into groups** adds a lesson; **Clear**. Choosing another teacher where nobody is assigned shows a **Make them the subject teacher** switch. Clash and validation errors on the lesson row. Under 640 px: day tabs and one column.                                                       |
| ⌘K "Bell schedules" · "Timetable grid"    | `timetable:bell:read` · `timetable:grid:read`              | Open the pages.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## 5. Data

Tables prefix `tt_` (migration `tt_bell_schedules`, slice 1). Every table has `school_id` + RLS (ADR-020).

- **`tt_bell_schedules`**: `id`, `school_id`, `name` (2–40, unique per school on `lower(name)`), `class_names text[]` (a name in one schedule only: service, under an advisory lock), `is_default` (at most one per school: partial unique index), audit columns.
- **`tt_day_plans`**: `id`, `school_id`, `schedule_id` (cascade), `weekdays smallint[]` (1 = Monday … 7 = Sunday, non-empty, values 1–7: DB check; disjoint within a schedule: service), `position`.
- **`tt_periods`**: `id`, `school_id`, `plan_id` (cascade), `position` (0-based, time order), `name` (1–30), `kind` (`period` | `break`: DB check), `start_min`, `end_min` (minutes after midnight, 0–1439, `end_min > start_min`: DB check; no overlaps within a plan: service). Periods keep their `id` when edited (sent back with the plan), so the grid (slice 2) can point at them; a period used by the grid will not be removable.

- **`tt_lessons`** (migration `tt_lessons`, slice 2): `id`, `school_id`, `academic_year_id` (→ academic_years restrict), `weekday` (1–7: DB check), `period_id` (→ `tt_periods` restrict; its plan's weekdays include `weekday`, kind `period`: service), `subject_id` (→ subjects restrict), `staff_id` (→ staff restrict, null = no teacher yet), `group_name` (1–30, null = whole section), audit columns; index `(academic_year_id, weekday)`, `period_id`, `staff_id`.
- **`tt_lesson_sections`**: `id`, `school_id`, `lesson_id` (cascade), `section_id` (→ sections cascade); unique `(lesson_id, section_id)`, index `section_id`. Two or more rows = combined.

## 6. API

| Endpoint                                      | Permission              | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/timetable/bell-schedules`        | `timetable:bell:read`   | `{ data: BellSchedule[] (default first, then name), classNames (current year, ladder order), canManage }`. BellSchedule: `{ id, name, classNames, isDefault, days: number[] (working days, sorted), plans: [{ id, weekdays, periods: [{ id, name, kind, start, end }] }], updatedAt }`.                                                                                                                                                                                                                                                                                     |
| `POST /api/v1/timetable/bell-schedules`       | `timetable:bell:manage` | `{ name, classNames?, isDefault?, plans: [{ id?, weekdays, periods: [{ id?, name, kind, start, end }] }] }` → 201. 1–7 plans; a weekday in two plans → 400 on `plans.i.weekdays`; 1–16 periods per plan, at least one of kind `period`; end not after start → 400 on `plans.i.periods.j.end`; overlapping or out of order → 400 on `plans.i.periods.j.start`; a name twice in a plan → 400 on `…name`; a class name another schedule uses → 400 on `classNames`; name taken (any case) → 400 on `name`. The first schedule is the default. Audited `timetable.bell.create`. |
| `PUT /api/v1/timetable/bell-schedules/:id`    | `timetable:bell:manage` | Same body; plans and periods with an `id` of this schedule are updated in place, others added, missing ones removed (an unknown `id` → 400). Turning the default off → 400 on `isDefault`. Same again → no-op (no audit). Audited `timetable.bell.update` with before / after.                                                                                                                                                                                                                                                                                              |
| `DELETE /api/v1/timetable/bell-schedules/:id` | `timetable:bell:manage` | The default while others exist → 409. Audited `timetable.bell.delete`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

| `GET /api/v1/timetable/sections/:sectionId/grid` | `timetable:grid:read` | `{ section: { id, label, classId, className, yearId }, sections: [{ id, label, scheduleId }] (the year's, ladder order), schedule: BellSchedule \| null, subjects: [{ id, code, name, teacher: { id, name } \| null }], teachers: [{ id, name, designation }] (active staff), lessons: [{ id, weekday, periodId, subject: { id, code, name }, teacher, group, sections: [{ id, label }] }], canManage }`. Unknown section → 404. |
| `PUT /api/v1/timetable/sections/:sectionId/cells` | `timetable:grid:manage` | `{ weekday, periodId, lessons: [{ id?, subjectId, teacherId, group, sectionIds, makeSubjectTeacher? }] }` (0–6 lessons; `sectionIds` includes this section) replaces this section's cell. A lesson of the cell left out loses this section (deleted when it has no other). Period not of the section's bell, a break, or not on that weekday → 400 on `periodId`; a section not on the same bell or of another year → 400 on `lessons.i.sectionIds`; a subject a section's class doesn't take → 400 on `lessons.i.subjectId`; former staff → 400 on `lessons.i.teacherId`; 2+ lessons without groups or a group twice → 400 on `lessons.i.group`; **teacher clash** → 400 on `lessons.i.teacherId` ("Meena teaches 7-B MATH then (Mon 09:25–10:05)"); **section clash** → 400 on `lessons.i.sectionIds` ("6-B has ENG then"); `makeSubjectTeacher` when the section already has one → 409. Returns the grid. Same again → no-op (no audit). Audited `timetable.cell.set` (before / after lessons; a subject teacher made also audited `staff.teaching.add`). |

Unknown id → 404. Live refresh: SSE `timetable.changed`.

## 7. Permissions

| Permission              | Meaning                               | Default roles                                        |
| ----------------------- | ------------------------------------- | ---------------------------------------------------- |
| `timetable:bell:read`   | See the bell schedules                | principal, admin staff, teacher, class teacher (all) |
| `timetable:bell:manage` | Add, change and remove bell schedules | principal, admin staff (all)                         |
| `timetable:grid:read`   | See any section's weekly grid         | principal, admin staff, teacher, class teacher (all) |
| `timetable:grid:manage` | Build the weekly grid                 | principal, admin staff (all)                         |

## 8. Events

**Publishes:** none yet (SSE `timetable.changed` for live refresh). **Subscribes:** none.

## 9. Flags & settings

None in slice 1. The module is off by default.

## 10. Jobs / integrations

None.

## 11. Dashboard widgets & ⌘K commands

⌘K "Bell schedules", "Timetable grid". Widgets later (teacher "Today's classes").

## 12. Acceptance criteria

- [x] Slice 1: teachers read, only office / principal change; the first schedule is the default and the default moves but can't be switched off or removed while others exist; a class name in one schedule only; names unique in any case; a weekday in one plan only; periods in time order without overlaps, end after start, at least one period, names unique in a plan; editing keeps period ids, adds and removes the rest, an unknown id → 400; the same again changes nothing; every write audited; module off → 403 `MODULE_DISABLED`, schedules kept.
- [x] Slice 2: teachers read any grid, only office / principal change it; a lesson on the class's bell only (period of its plan, not a break); subjects of the class, active staff; combined lessons across same-bell sections and the change shows in each; split cells need groups; a teacher in two places at once and a double-booked section are refused, also across bells by time; leaving a combined lesson out keeps it for the others; make-subject-teacher only when none is assigned; bell edits that would strand lessons → 409; the same save again changes nothing; audited.

## 13. Decisions and open questions

**Decided 2026-12-06** (product owner; rules for the timetable):

1. **Bell schedules per class group and day.** The school keeps several bell schedules, each used by chosen class names (e.g. Primary vs Senior) with one school default; a weekday can have its own periods (e.g. Saturday half day). A schedule's day plans also say which days its classes work.
2. **Clashes are blocked, with combined and split periods.** A teacher in two places at once is refused, unless the office marks the period as combined (e.g. PE for 6-A + 6-B together). A section has one subject per period, unless the period is an elective / group split (Hindi / Sanskrit at the same time). Clashes are by time, so classes on different bells are compared by their periods' times. (Slice 2.)
3. **Teachers: suggest the assigned subject teacher, allow any.** The grid suggests the teacher already assigned that subject in that section (Staff → subjects) but any teacher can be chosen; choosing someone else asks whether to make them that section's subject teacher too, so marks entry access stays in step. (Slice 2.)
4. **Versions with a start date.** The office drafts a new timetable version and publishes it from a date; the old one stays for history (for period-wise attendance and substitutions on past days). (Slice 3.)

Applied in slice 2 (2026-12-06): Staff keeps one subject teacher per section and subject, so (3) offers **Make them the subject teacher** only when nobody is assigned; when someone else is, the lesson keeps its teacher and marks entry stays with the subject teacher.

Still open (before the slices that need them):

1. **Summer / winter timings**: a bell schedule's times change for part of the year. Edit in place (history shows today's times) or keep dated bell versions with the timetable versions?
2. **Rooms**: needed in the first grid, or later (labs, shared rooms)?

## 14. Changelog

- 0.1.0 — slice 1: bell schedules (class groups, day plans with periods and breaks, default schedule).
- 0.2.0 — slice 2: weekly grid per section with combined and split periods, teacher and section clash checks, subject teacher suggestion.
