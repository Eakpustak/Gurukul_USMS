# Module: `attendance` — Attendance

- **Status:** In progress
- **Phase:** 2 · **Owner:** EakPustak · **Version:** 0.2.0
- **Group:** academics
- **Depends on:** `academics`, `students`, `core.settings`, `core.notifications` (absence alerts) · **Optional with:** `staff` (own-class scoping)

## 1. Purpose

Daily, class-wise attendance a teacher can take on a phone in under 30 seconds (PHASES.md Phase 2 exit). The office sees which sections are done. Past days are never changed silently: corrections need a reason and are audited.

## 2. Users & stories

- As a **teacher**, I open today's attendance, tap my section, press **All present**, mark the two absentees and save, in under 30 seconds.
- As a **class teacher / office staff**, I see which sections are still unmarked today.
- As **office staff / principal**, I correct a past day's attendance with a reason, and the change is in the audit log.
- As a **parent**, I see on my phone whether my child is present today and how the month went.
- As a **parent**, I'm told in the app the same day if my child is marked absent, and told again if that turns out to be a mistake.

## 3. Scope

**In (slice 1):**

- Daily class-wise attendance for school days (school calendar: weekly offs, holidays).
- Five statuses: Present / Absent / Late / Half-day / Leave.
- "All present" and a day overview of sections.
- Same-day editing by whoever may mark; past-day amendments by `attendance:session:amend` with a reason.
- Event `attendance.marked` for notifications.

**In (slice 2, parents):**

- Parent home card per child: today's mark (or "not taken yet" / why the school is closed) and a month calendar of school days with counts. Teacher notes stay internal.
- Absence alerts (flag `attendance.absence-alerts`, default off): in-app notification to the child's parents with an app login when the child is marked **absent** today; a follow-up to the same parents if a later save that day clears it. Past-day amendments never alert. SMS/WhatsApp wait on a provider and consent (PRD §12 Q6).

**Out (for now):** period-wise attendance, parent leave requests and approval, reports, percentages and streaks, correction requests from teachers, device/QR (`attendance.devices`), offline write queue.

## 4. Screens

| Screen                                    | Role(s)                                   | Notes                                                                                                                                                             |
| ----------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Attendance · day (`/attendance`)          | teacher (own sections), office, principal | Date picker (defaults to today); each section with marked/unmarked and counts; sections without students say so and don't count; closed days explain why.         |
| Attendance · section sheet                | same                                      | Roster by roll no.; tap = present ↔ absent, menu for late / half-day / leave; **All present**; sticky Save with counts.                                           |
| Parent home · Attendance card (`/family`) | parent                                    | Today's mark, month calendar (Mon-first; status letter + label, not colour alone), previous/next month, counts. Contributed through the client `childCards` slot. |

Mobile-first: one column, 44 px+ tap targets, sticky footer. Empty, loading and error states. Honours reduced motion.

## 5. Data

- **`att_sessions`**: `id`, `school_id`, `section_id` → sections, `academic_year_id` → academic_years, `date` (date), `marked_by`, `submitted_at`, `updated_by`, `updated_at`, `created_at`. Unique `(section_id, date)`. One session per section per day; periods come later as an additive column.
- **`att_records`**: `school_id`, `session_id` → att_sessions (cascade), `student_id` → students, `date` (copied from the session for student timelines), `status` (enum `AttendanceStatus`: present | absent | late | half_day | leave), `note` (≤ 200 chars, optional). PK `(session_id, student_id)`. Index `(student_id, date)`.
- Both tables have `school_id` + RLS (ADR-020).

## 6. API

All routes need sign-in; module off → `403 MODULE_DISABLED`.

| Method & path                                              | Permission                                                      | Notes                                                                                                                                                                                                    |
| ---------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/attendance/day?date=YYYY-MM-DD`               | `attendance:session:read` (own-class → own sections)            | `{ date, open, closedReason?, sections: [{ sectionId, classLabel, sectionName, students, marked: null \| { submittedAt, counts } }] }`                                                                   |
| `GET /api/v1/attendance/sections/:sectionId/:date`         | `attendance:session:read`                                       | Roster (active enrolments, by roll no.) with each student's status (null if not yet marked) and `canEdit` / `needsReason`.                                                                               |
| `PUT /api/v1/attendance/sections/:sectionId/:date`         | `attendance:session:mark`; past days `attendance:session:amend` | Body `{ records: [{ studentId, status, note? }], reason? }`. Every rostered student exactly once. Audited.                                                                                               |
| `GET /api/v1/attendance/children/:studentId?month=YYYY-MM` | `attendance:child:read` (own-children)                          | `{ studentId, month, today, todayStatus: { open, closed, status }, days: [{ date, status }], counts }`. Days = school days of the month up to today (plus any marked day). Not the caller's child → 404. |

Errors:

- `409 CONFLICT`: the date isn't a school day, is in the future, or is outside the section's year.
- `400 VALIDATION_ERROR`: a student is missing, not in the section, or listed twice.
- `403 FORBIDDEN`: section outside own-class, or a past day without amend.
- `404 NOT_FOUND`: unknown section, or (parent view) a student who isn't the caller's child.

"Today" is the school's local date (IST until schools get a time zone).

## 7. Permissions

| Key                        | Meaning                                      | Defaults                                                        |
| -------------------------- | -------------------------------------------- | --------------------------------------------------------------- |
| `attendance:session:read`  | View attendance                              | principal, admin_staff: all · teacher, class_teacher: own-class |
| `attendance:session:mark`  | Take or change today's attendance            | admin_staff: all · teacher, class_teacher: own-class            |
| `attendance:session:amend` | Change a past day (reason required, audited) | admin_staff, principal: all                                     |
| `attendance:child:read`    | See your own children's attendance           | parent: own-children                                            |

Super Admin has everything. Defaults match RBAC.md §3; existing roles receive them once at boot.

## 8. Events

**Publishes:** `attendance.marked` `{ sessionId, sectionId, date, absentStudentIds, clearedStudents: [{ studentId, status }], amended }` after each save (`clearedStudents` = absent before this save, not now). **Subscribes:** `attendance.marked` (its own) → absence alerts via `core.notifications.notify`, de-duplicated per child per day (`attendance.absent:<studentId>:<date>`), so outbox redelivery and re-saves don't repeat them. Uses `students.parentLogins` / `isGuardianOf` and `core.notifications.recipientsOf`.

## 9. Flags & settings

| Flag/Setting                | Default | Meaning                                                                                         |
| --------------------------- | ------- | ----------------------------------------------------------------------------------------------- |
| `attendance.absence-alerts` | off     | In-app alert to parents when their child is marked absent today (and a follow-up if corrected). |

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
- [ ] A parent sees only their own children's attendance; staff can't use the parent route.
- [ ] With the flag on, a parent is told once per day of an absence; a correction is sent only to parents who were told; past-day amendments send nothing.

## 13. Risks / open questions

- Late counts as present, Half-day as ½ and Leave as excused for percentages. To be confirmed when reports arrive.
- School time zone: assumed IST; add a per-school setting before onboarding schools outside India.
- Students admitted mid-year appear from their enrolment on; past sessions don't list them until amended.
