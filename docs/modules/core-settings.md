# Module: `core.settings` — School settings

- **Status:** In progress (slice 1 of Phase 1)
- **Phase:** 1 · **Version:** 0.5.0
- **Group:** core (locked, always on)
- **Depends on:** `core.rbac`, `core.audit` · **Used by:** `core.modules` (bootstrap), and every module that needs the current year

## 1. Purpose

The school's master settings: its profile (name, address, affiliation, UDISE+, contact) and its academic years. Every other module reads "the current academic year" from here instead of hard-coding dates.

## 2. Users & stories

- As a **Super Admin**, I set the school's details once so receipts, ID cards and report cards print them correctly.
- As a **Super Admin**, I add the academic year and switch to the next one at rollover, so classes, attendance and fees follow automatically.
- As a **Principal / Admin Staff**, I can see the profile and years but not change them.

## 3. Scope

**In (0.1.0):** school profile, academic years (create, edit, make current), current year in bootstrap, live refresh over SSE.
**Done since:** numbering formats (0.2.0), school calendar — terms, working week, holidays (0.3.0), setup guide for new schools (0.4.0).
**Done since:** fee receipt numbering (series `receipt`, default `{AY}/{SEQ:6}` restarting yearly; shown when the fees module is on).
**Done since:** school logo (0.5.0): one image for every document the school prints. Uploaded under Settings → School profile, or in Exams → Grading → Report card, which sets the same one.
**Next slices:** roll numbering, events calendar (FR-C-03) — now its own module `events` (`docs/modules/events.md`).
**Out:** multi-campus.

## 4. Screens

| Screen                        | Role(s)                                                            | Notes                                                                                                                                                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settings (`/settings`, `g s`) | Super Admin edits; Principal, Admin Staff read                     | Academic years list + add/edit dialog, school profile form.                                                                                                                                                                                                           |
| Calendar (`/calendar`, `g c`) | Admin Staff/Super Admin edit; Principal, Accountant, Teachers read | Summary (school days, holiday days, current term), working week (tap a day; 1st–5th Saturdays), terms, holidays by month with add/edit/remove and "Add national holidays", year-at-a-glance grid. Reached from the sidebar and from each year in Settings (`?year=`). |
| Setup guide (dashboard)       | Anyone with `settings:profile:manage` (Super Admin)                | "Get your school ready": the setup steps of the enabled modules in order, each with Start/Open to its page and Skip / Undo; progress bar; Hide. Gone when every step is done or hidden. Replaces the old "Set up your academic year" nudge.                           |
| Settings → Setup guide        | Same                                                               | Progress and Show on / Hide from dashboard.                                                                                                                                                                                                                           |

## 5. Data

- `school_profile` — single row (`singleton` unique). Created from `SCHOOL_NAME` on boot/seed; never overwritten afterwards.
- `school_profile.logo_file_id` — the logo (PNG / JPG ≤ 2 MB in `core.files`; PDFs embed nothing else). Migration `school_logo` moved it here from `exam_settings`.
- `school_profile.setup_hidden_at`, `setup_marked text[]` — setup guide hidden from the dashboard, and the steps marked done by hand.
- `academic_years` — `label` unique, `start_date`/`end_date` (`date`), `is_current`. DB guarantees: at most one current year (partial unique index), `end_date > start_date` (check constraint). Service guarantees: no overlapping years, length ≤ 18 months.

## 5a. School calendar (0.3.0)

- `academic_years.weekly_off int[]` (0 = Sun … 6 = Sat, default `{0}`) and `off_saturdays int[]` (1st–5th Saturday of the month, e.g. `{2,4}`). DB checks keep values in range.
- `terms` — `academic_year_id` (cascade), `name`, `start_date`, `end_date`. Service: inside the year, no overlaps, unique names, ≤ 6. Saved as a whole list.
- `holidays` — `academic_year_id` (cascade), `title`, `start_date`, `end_date` (single day = same date), `type` (`national | festival | vacation | closure | other`, DB check). Service: inside the year; same title + start date = duplicate.
- **Re-dating a year** is refused while terms or holidays would fall outside it.
- **"Add national holidays"** adds only the fixed gazetted dates (Republic Day 26 Jan, Independence Day 15 Aug, Gandhi Jayanti 2 Oct) that fall inside the year and aren't there yet. Festivals move every year, so the school enters them.
- Day rules live in `@usms/shared` (`isWeeklyOff`, `closedReason`, `eachDate`) so the page and the API count the same way. A holiday's `schoolDaysOff` doesn't count weekly offs inside it twice.
- **Public API** (for attendance, events, fees): `listAcademicYears(db)` → `[{ id, label, isCurrent }]` newest first; `holidaysBetween(db, from, to)` → holidays overlapping the range; `schoolDay(db, date)` → `{open:true}` or `{open:false, reason: weekly | holiday(title) | no-year}`; `schoolDays(db, from, to)` → open dates.

| Method | Path                                           | Permission                 | Notes                                                       |
| ------ | ---------------------------------------------- | -------------------------- | ----------------------------------------------------------- |
| GET    | `/api/v1/academic-years/:id/calendar`          | `settings:calendar:read`   | Week, terms, holidays, `summary {schoolDays, holidayDays}`. |
| PUT    | `/api/v1/academic-years/:id/week`              | `settings:calendar:manage` | `{weeklyOff, offSaturdays}`; at least one open day.         |
| PUT    | `/api/v1/academic-years/:id/terms`             | `settings:calendar:manage` | `{terms:[{name,startDate,endDate}]}` replaces all.          |
| POST   | `/api/v1/academic-years/:id/holidays`          | `settings:calendar:manage` | `{title, startDate, endDate?, type}`.                       |
| POST   | `/api/v1/academic-years/:id/holidays/national` | `settings:calendar:manage` | Idempotent.                                                 |
| PATCH  | `/api/v1/holidays/:id`                         | `settings:calendar:manage` | Same body as POST.                                          |
| DELETE | `/api/v1/holidays/:id`                         | `settings:calendar:manage` |                                                             |

All return the whole calendar. Audit: `settings.calendar.week|terms`, `settings.holiday.create|national|update|delete`.

## 6. API

| Method       | Path                                 | Permission                | Notes                                                                                                        |
| ------------ | ------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| GET          | `/api/v1/settings/school`            | `settings:profile:read`   |                                                                                                              |
| PATCH        | `/api/v1/settings/school`            | `settings:profile:manage` | Partial. Blank strings clear a field. UDISE+ = 11 digits.                                                    |
| GET          | `/api/v1/settings/logo`              | Signed in                 | `{ url }`, a link that works for 5 minutes, or null. Parents print receipts with it, so no permission.       |
| PUT / DELETE | `/api/v1/settings/logo`              | `settings:profile:manage` | `{ fileName, file }` (base64 PNG / JPG ≤ 2 MB). Audited `settings.logo.set` / `settings.logo.remove`.        |
| GET          | `/api/v1/academic-years`             | `settings:year:read`      | Newest first.                                                                                                |
| POST         | `/api/v1/academic-years`             | `settings:year:manage`    | `{label, startDate, endDate, makeCurrent?}`. The first year becomes current. 409 on overlap/duplicate label. |
| PATCH        | `/api/v1/academic-years/:id`         | `settings:year:manage`    | Overlap-checked against other years.                                                                         |
| POST         | `/api/v1/academic-years/:id/current` | `settings:year:manage`    | Switches the current year atomically.                                                                        |

| GET | `/api/v1/setup` | `settings:profile:manage` | Setup guide: `{ steps: [{key,title,body,path,hash,done,marked,canDo}], done, total, hidden }`. |
| PUT | `/api/v1/setup` | `settings:profile:manage` | `{ hidden? , mark?: {key, done} }`; audited `settings.setup.update`; unknown step 404. |

`GET /system/bootstrap` now returns `settings.school.name` from the profile and `settings.academicYear` (`{id,label}` or `null`).

## 6a. Numbering (0.2.0)

Admission numbers follow a school-defined pattern (receipt and roll numbers will reuse it):

| Token               | Gives                        | Example       |
| ------------------- | ---------------------------- | ------------- |
| `{SEQ}` / `{SEQ:4}` | running number / zero-padded | `7` / `0007`  |
| `{YYYY}` / `{YY}`   | academic year's start year   | `2026` / `26` |
| `{AY}`              | academic year label          | `2026-27`     |

Literal text: letters, digits, `-`, `/`. Max 30 characters. **Restart:** never, or every academic year (then the pattern must contain a year token). Presets: `1, 2, 3` (default), `ADM-0001`, `2026-1`, `ST-2026-0001`, `2026/001`.

- `GET /api/v1/settings/numbering` (`settings:profile:read`) → pattern, reset, next value, preview.
- `PUT /api/v1/settings/numbering/:key` (`admission` or `receipt`; `settings:profile:manage`) `{pattern, reset, nextValue?}` — `nextValue` continues from a number (e.g. after moving from another system). Audited.
- Tables `number_series` (pattern, reset) and `number_counters` (series, period, last value). Numbers are taken with one atomic `INSERT … ON CONFLICT DO UPDATE … RETURNING`, so simultaneous admissions never share a number; numbers already in use (typed by hand or imported) are skipped. Public API: `peekNumber`, `takeNumber`, `currentYearContext`.

## 7. Permissions

| Permission                 | Super Admin                                 | Principal | Admin Staff |
| -------------------------- | ------------------------------------------- | --------- | ----------- |
| `settings:profile:read`    | ✓                                           | ✓         | ✓           |
| `settings:profile:manage`  | ✓                                           |           |             |
| `settings:year:read`       | ✓                                           | ✓         | ✓           |
| `settings:year:manage`     | ✓                                           |           |             |
| `settings:calendar:read`   | ✓ (also Accountant, Teacher, Class Teacher) | ✓         | ✓           |
| `settings:calendar:manage` | ✓                                           |           | ✓           |

> Existing installations get the default grants of **new** permissions automatically on the next boot (see RBAC.md §2, "New permissions"). Grants an admin changed for older permissions are left alone.

## 8. Events

**Publishes:** `settings.profile.updated {fields}`, `settings.year.current_changed {id, previousId}` (outbox). SSE: `settings.changed` → clients refetch bootstrap and settings.
**Subscribes:** —

## 9. Flags & settings

None.

## 10a. Setup guide (0.4.0)

Modules register steps with `ctx.setup.step({ key, moduleKey, order, title, body, path, hash?, permission?, done(db) })` in their routes, like search providers. Only steps of enabled modules show. `done` answers yes/no from the module's own repo inside the school. The platform console also uses it (as `done/total`) through `setupProgress`. A step is done when its data says so or when it was marked done by hand. Steps today:

| Order | Key          | Module        | Done when                                 |
| ----- | ------------ | ------------- | ----------------------------------------- |
| 10    | profile      | core.settings | profile has an address and a phone        |
| 20    | year         | core.settings | a current academic year exists            |
| 30    | classes      | academics     | a class of the current year has a section |
| 40    | subjects     | academics     | a class of the current year has subjects  |
| 50    | staff        | staff         | an active staff member exists             |
| 60    | staff-access | staff         | an active staff member has a login        |
| 70    | students     | students      | an active student exists                  |
| 80    | modules      | core.modules  | someone at the school turned a module on  |

## 11. Dashboard widgets & ⌘K commands

Settings appears in ⌘K and the admin nav (`g s`).

## 12. Acceptance criteria

- [x] First academic year becomes current; switching leaves exactly one current year.
- [x] Overlapping dates, duplicate labels and end-before-start are rejected with clear messages.
- [x] Every write is audited with before/after.
- [x] Principal can read but not edit; Teacher can't read.
- [x] Bootstrap carries the school name and current year; changes appear live.

## 13. Risks / open questions

- Board, class range and streams (PRD §12 Q1, Q3) shape the next slice (`academics`), not this one.
- `settings.changed` is broadcast on the instance that handled the write only (single instance today).

## 14. Changelog

- 0.1.0 — school profile and academic years.
- 0.2.0 — admission number formats with auto-increment (numbering).
- 0.4.0 — setup guide for new schools (steps from modules, dashboard card, Settings row, console progress).
- 0.5.0 — one school logo on every document (Settings → School profile).
