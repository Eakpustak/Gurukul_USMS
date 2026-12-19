# Module: `events` — Events

- **Status:** Slice 2 built (off by default)
- **Phase:** 2 · **Owner:** EakPustak · **Version:** 0.2.0
- **Group:** engagement
- **Depends on:** `academics`, `students`, `core.settings`, `core.notifications`, `core.rbac`

## 1. Purpose

One place for the school's dated happenings: PTMs, exam weeks, sports and cultural days, trips and staff meetings. They sit next to the holidays already in the school calendar, so staff and parents can see what's coming without asking the office. Holidays (days the school is closed) stay in `core.settings`; events never close the school or change attendance.

## 2. Users & stories

- As **office staff / principal**, I want to add, change and remove events, so that everyone sees the same dates.
- As a **teacher**, I want to see this month's events (including staff-only ones like staff meetings), so that I can plan lessons around them.
- As **office staff**, I want a PTM for Class 8 only to reach Class 8 parents, and to tell them in the app when I add or move it.
- As a **parent**, I want to see what's coming up in the next weeks on my home screen, so that I don't miss a PTM or a trip.

## 3. Scope

**In (slice 1):** events with title, kind, audience (staff and parents / staff only), one or more days (≤ 31), optional times, place and details; month agenda page with holidays merged in; parent home **Coming up** card; audit on every write; live refresh.
**In (slice 2):** audience **chosen classes** (sections of the current year; all staff see it, parents only for their children's sections now); **Tell them now** on save sends one bell notification to the audience.
**Out (for now):** email/SMS, RSVP or registration, attachments and photos, iCal feed, recurring events, a staff dashboard widget.

## 4. Screens

| Screen                     | Role(s)                                         | Notes                                                                                                                                                                                                                                                                                                       |
| -------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Events (`/events`, `g e`)  | Everyone with `events:event:read`               | Month agenda (`?month=YYYY-MM`, previous/next/this month): days with holidays first (dashed, "Holiday"), then all-day events, then by start time; kind, "Staff only", time, place, details. A multi-day item shows on its first day in the month with "till …". Empty, loading and error states.            |
| Add / change event (sheet) | `events:event:manage` (office staff, principal) | Title, kind, who sees it (staff and parents / staff only / chosen classes with a class-or-section picker), start/end date, start/end time, where, details. Same validation as the API before sending. **Tell them now** / **Tell them about the change** (off by default). **Remove event** asks once more. |
| Parent home: Coming up     | Parent (`events:event:read`, own-children)      | Next 30 days, up to four items (events for everyone + holidays), link to the calendar. Same for every child.                                                                                                                                                                                                |

## 5. Data

- **`evt_events`** (migrations `school_events`, `event_audiences`): `id`, `school_id`, `title` (3–120), `description` (≤ 1000, free text, never audited), `location` (≤ 120), `category` (`ptm | exam | sports | cultural | trip | meeting | celebration | other`, DB check), `audience` (`everyone | staff | sections`, DB check), `audience_sections` (uuid[]; 1–100 exactly when audience = sections, DB check), `start_date`, `end_date` (date; end ≥ start, ≤ 31 days), `start_time`, `end_time` (`HH:MM` text, school local time; end time needs a start time; null = all day), `created_by`, `updated_by`, `created_at`, `updated_at`. Index `(school_id, start_date)`. RLS (ADR-020).
- No FK to academic years: events are dated facts, and a year can be re-dated without touching them.

## 6. API

All routes need sign-in; module off → `403 MODULE_DISABLED`.

| Method & path                  | Permission            | Notes                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/events?from=&to=` | `events:event:read`   | `{ from, to, today, events: Event[], holidays: [{ id, title, startDate, endDate, type }], canManage }`. Items overlapping the range. Default: today + 30 days (one side given: a 31-day window). Range > 93 days or `to < from` → 400. Parents (scope own-children) get events for everyone plus section events for their children's current sections; section labels they see are only their own children's. |
| `GET /api/v1/events/audiences` | `events:event:manage` | `{ yearLabel, classes: [{ classLabel, sections: [{ id, name }] }] }`, current year.                                                                                                                                                                                                                                                                                                                           |
| `GET /api/v1/events/:id`       | `events:event:read`   | An event not meant for the parent (staff-only, other sections) is 404.                                                                                                                                                                                                                                                                                                                                        |
| `POST /api/v1/events`          | `events:event:manage` | Body `{ title, category?, audience?, audienceSections?, notify?, startDate, endDate?, startTime?, endTime?, location?, description? }` → 201. Bad dates/times, a section audience without sections, or sections not of the current year → 400 (an edit may keep the sections the event already had).                                                                                                          |
| `PUT /api/v1/events/:id`       | `events:event:manage` | Whole event (same body).                                                                                                                                                                                                                                                                                                                                                                                      |
| `DELETE /api/v1/events/:id`    | `events:event:manage` | `{ ok: true }`.                                                                                                                                                                                                                                                                                                                                                                                               |

`Event` = `{ id, title, description, location, category, audience, audienceSections: [{ sectionId, label }], startDate, endDate, startTime, endTime, updatedAt }`. Audit actions `events.event.create|update|delete` keep title, kind, audience, sections, dates, times and how many were told; never the description.

**Telling people** (`notify: true` on POST/PUT): one in-app notification per save (type `events.event.announced`, "New event: …" / "Event changed: …", date and time in the body, link to the month), inside the saving transaction, never to the person saving. Audience: staff only → staff logins that may read events; everyone → those staff and parent logins; chosen classes → parent logins of children in those sections now and the sections' class teachers. SSE `events.changed { id }`.

## 7. Permissions

| Key                   | Meaning                       | Defaults                                                                                                     |
| --------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `events:event:read`   | See the school's events       | principal, admin_staff, accountant, teacher, class_teacher: all · parent: own-children (events for everyone) |
| `events:event:manage` | Add, change and remove events | principal, admin_staff                                                                                       |

Super Admin has everything. Existing roles receive the defaults once at boot.

## 8. Events

**Publishes:** none yet (planned `events.event.published` for announcements). **Subscribes:** none.

## 9. Flags & settings

None.

## 10. Jobs / integrations

None. Reads holidays through `core.settings` public API `holidaysBetween(db, from, to)`.

## 11. Dashboard widgets & ⌘K commands

Sidebar **Events** (`g e`); ⌘K "School events". Parent home card `events.upcoming`. No dashboard widget yet.

## 12. Acceptance criteria

- [x] Office adds a one-day PTM with times; it shows on the month page and on a parent's Coming up card.
- [x] A staff-only meeting shows to teachers, never to parents (list or by id).
- [x] Holidays from the school calendar appear alongside events, read-only.
- [x] Bad dates and times are refused with field errors; writes are audited without the description.
- [x] Module off → 403 `MODULE_DISABLED`.
- [x] A Class 8-A PTM reaches 8-A parents and class teacher, not 8-B parents; told only when asked.

## 13. Risks / open questions

- Email/SMS reminders wait on a provider (PRD §12 Q6).
- A section event of a past year keeps its sections; parents of last year's class no longer see it (children moved on).

## 14. Changelog

- 0.1.0 — slice 1: events CRUD, month agenda with holidays, parent Coming up card.
- 0.2.0 — slice 2: chosen-class audiences, tell the audience in the app on save.
- 0.3.0 — published exams and the signed-in teacher's own substitutions show by themselves (`source`: event / exam / substitution); changed in their own pages.
