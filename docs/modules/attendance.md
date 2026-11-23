# Module: `attendance` — Attendance

- **Status:** In progress
- **Phase:** 2 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** academics
- **Depends on:** `academics`, `students`, `core.settings` · **Optional with:** `staff` (own-class scoping), `core.notifications` (parent alerts, later)

## 1. Purpose

Daily, class-wise attendance a teacher can take on a phone in under 30 seconds (PHASES.md Phase 2 exit). The office sees which sections are done. Past days are never changed silently: corrections need a reason and are audited.

## 2. Users & stories

- As a **teacher**, I open today's attendance, tap my section, press **All present**, mark the two absentees and save, in under 30 seconds.
- As a **class teacher / office staff**, I see which sections are still unmarked today.
- As **office staff / principal**, I correct a past day's attendance with a reason, and the change is in the audit log.
- As a **parent** (later, `core.notifications`), I'm told the same day if my child is absent.

## 3. Scope

**In (slice 1):**

- Daily class-wise attendance for school days (school calendar: weekly offs, holidays).
- Five statuses: Present / Absent / Late / Half-day / Leave.
- "All present" and a day overview of sections.
- Same-day editing by whoever may mark; past-day amendments by `attendance:session:amend` with a reason.
- Event `attendance.marked` for notifications.

**Out (for now):** period-wise attendance, parent leave requests and approval, reports, percentages and streaks, correction requests from teachers, device/QR (`attendance.devices`), offline write queue.

## 4. Screens

| Screen                           | Role(s)                                   | Notes                                                                                                                                                     |
| -------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Attendance · day (`/attendance`) | teacher (own sections), office, principal | Date picker (defaults to today); each section with marked/unmarked and counts; sections without students say so and don't count; closed days explain why. |
| Attendance · section sheet       | same                                      | Roster by roll no.; tap = present ↔ absent, menu for late / half-day / leave; **All present**; sticky Save with counts.                                   |

Mobile-first: one column, 44 px+ tap targets, sticky footer. Empty, loading and error states. Honours reduced motion.

## 5. Data

- **`att_sessions`**: `id`, `school_id`, `section_id` → sections, `academic_year_id` → academic_years, `date` (date), `marked_by`, `submitted_at`, `updated_by`, `updated_at`, `created_at`. Unique `(section_id, date)`. One session per section per day; periods come later as an additive column.
- **`att_records`**: `school_id`, `session_id` → att_sessions (cascade), `student_id` → students, `date` (copied from the session for student timelines), `status` (enum `AttendanceStatus`: present | absent | late | half_day | leave), `note` (≤ 200 chars, optional). PK `(session_id, student_id)`. Index `(student_id, date)`.
- Both tables have `school_id` + RLS (ADR-020).

## 6. API

All routes need sign-in; module off → `403 MODULE_DISABLED`.

| Method & path                                      | Permission                                                      | Notes                                                                                                                                  |
| -------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/attendance/day?date=YYYY-MM-DD`       | `attendance:session:read` (own-class → own sections)            | `{ date, open, closedReason?, sections: [{ sectionId, classLabel, sectionName, students, marked: null \| { submittedAt, counts } }] }` |
| `GET /api/v1/attendance/sections/:sectionId/:date` | `attendance:session:read`                                       | Roster (active enrolments, by roll no.) with each student's status (null if not yet marked) and `canEdit` / `needsReason`.             |
| `PUT /api/v1/attendance/sections/:sectionId/:date` | `attendance:session:mark`; past days `attendance:session:amend` | Body `{ records: [{ studentId, status, note? }], reason? }`. Every rostered student exactly once. Audited.                             |

Errors:

- `409 CONFLICT`: the date isn't a school day, is in the future, or is outside the section's year.
- `400 VALIDATION_ERROR`: a student is missing, not in the section, or listed twice.
- `403 FORBIDDEN`: section outside own-class, or a past day without amend.
- `404 NOT_FOUND`: unknown section.

"Today" is the school's local date (IST until schools get a time zone).

## 7. Permissions

| Key                        | Meaning                                      | Defaults                                                        |
| -------------------------- | -------------------------------------------- | --------------------------------------------------------------- |
| `attendance:session:read`  | View attendance                              | principal, admin_staff: all · teacher, class_teacher: own-class |
| `attendance:session:mark`  | Take or change today's attendance            | admin_staff: all · teacher, class_teacher: own-class            |
| `attendance:session:amend` | Change a past day (reason required, audited) | admin_staff, principal: all                                     |

Super Admin has everything. Defaults match RBAC.md §3; existing roles receive them once at boot.

## 8. Events

**Publishes:** `attendance.marked` `{ sessionId, sectionId, date, absentStudentIds, amended }` after each save, for parent alerts (`core.notifications`, later). **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting | Default | Meaning |
| ------------ | ------- | ------- |
| (none yet)   |         |         |

## 10. Jobs / integrations

None in slice 1.

## 11. Dashboard widgets & ⌘K commands

Sidebar entry + `g t` (`g a` is the audit log); ⌘K "Take today's attendance". Widgets come with the teacher dashboard.

## 12. Acceptance criteria

- [ ] A teacher marks a 40-student section in ≤ 3 taps when everyone is present.
- [ ] Teachers only see and mark their own sections; office sees all.
- [ ] Closed days (weekly off, holiday, no academic year) and future dates are refused, with the reason.
- [ ] A past day can only be changed with `amend` and a reason; the audit entry holds the reason and the changed statuses (student ids, no names).
- [ ] Students who left aren't on the roster; the PUT must match the roster exactly.
- [ ] Toggle contract: module off hides routes and the sidebar entry.
- [ ] Two schools never see each other's attendance (ADR-020).

## 13. Risks / open questions

- Late counts as present, Half-day as ½ and Leave as excused for percentages. To be confirmed when reports arrive.
- School time zone: assumed IST; add a per-school setting before onboarding schools outside India.
- Students admitted mid-year appear from their enrolment on; past sessions don't list them until amended.
