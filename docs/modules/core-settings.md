# Module: `core.settings` — School settings

- **Status:** In progress (slice 1 of Phase 1)
- **Phase:** 1 · **Version:** 0.1.0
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
**Next slices:** terms, holidays & working days, numbering formats (admission/receipt/roll no.), logo upload (needs `core.files`).
**Out:** multi-campus.

## 4. Screens

| Screen                        | Role(s)                                        | Notes                                                       |
| ----------------------------- | ---------------------------------------------- | ----------------------------------------------------------- |
| Settings (`/settings`, `g s`) | Super Admin edits; Principal, Admin Staff read | Academic years list + add/edit dialog, school profile form. |
| Dashboard nudge               | Anyone with `settings:year:manage`             | "Set up your academic year" while no year is current.       |

## 5. Data

- `school_profile` — single row (`singleton` unique). Created from `SCHOOL_NAME` on boot/seed; never overwritten afterwards.
- `academic_years` — `label` unique, `start_date`/`end_date` (`date`), `is_current`. DB guarantees: at most one current year (partial unique index), `end_date > start_date` (check constraint). Service guarantees: no overlapping years, length ≤ 18 months.

## 6. API

| Method | Path                                 | Permission                | Notes                                                                                                        |
| ------ | ------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| GET    | `/api/v1/settings/school`            | `settings:profile:read`   |                                                                                                              |
| PATCH  | `/api/v1/settings/school`            | `settings:profile:manage` | Partial. Blank strings clear a field. UDISE+ = 11 digits.                                                    |
| GET    | `/api/v1/academic-years`             | `settings:year:read`      | Newest first.                                                                                                |
| POST   | `/api/v1/academic-years`             | `settings:year:manage`    | `{label, startDate, endDate, makeCurrent?}`. The first year becomes current. 409 on overlap/duplicate label. |
| PATCH  | `/api/v1/academic-years/:id`         | `settings:year:manage`    | Overlap-checked against other years.                                                                         |
| POST   | `/api/v1/academic-years/:id/current` | `settings:year:manage`    | Switches the current year atomically.                                                                        |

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
- `PUT /api/v1/settings/numbering/admission` (`settings:profile:manage`) `{pattern, reset, nextValue?}` — `nextValue` continues from a number (e.g. after moving from another system). Audited.
- Tables `number_series` (pattern, reset) and `number_counters` (series, period, last value). Numbers are taken with one atomic `INSERT … ON CONFLICT DO UPDATE … RETURNING`, so simultaneous admissions never share a number; numbers already in use (typed by hand or imported) are skipped. Public API: `peekNumber`, `takeNumber`, `currentYearContext`.

## 7. Permissions

| Permission                | Super Admin | Principal | Admin Staff |
| ------------------------- | ----------- | --------- | ----------- |
| `settings:profile:read`   | ✓           | ✓         | ✓           |
| `settings:profile:manage` | ✓           |           |             |
| `settings:year:read`      | ✓           | ✓         | ✓           |
| `settings:year:manage`    | ✓           |           |             |

> Seeded role grants only apply to **new** installations: `seedSystemRoles` never overwrites roles that already exist. On an existing server, grant the read permissions to Principal / Admin Staff from **Roles**.

## 8. Events

**Publishes:** `settings.profile.updated {fields}`, `settings.year.current_changed {id, previousId}` (outbox). SSE: `settings.changed` → clients refetch bootstrap and settings.
**Subscribes:** —

## 9. Flags & settings

None.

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
