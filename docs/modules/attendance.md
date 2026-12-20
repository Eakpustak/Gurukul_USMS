# Module: `attendance` — Attendance

- **Status:** In progress
- **Phase:** 2 · **Owner:** EakPustak · **Version:** 0.9.0
- **Group:** academics
- **Depends on:** `academics`, `students`, `core.settings`, `core.notifications` (absence alerts), `core.rbac` (correction reviewers) · **Optional with:** `staff` (own-class scoping), `visitors` (Left early beside a child on the register, from gate passes, 0.9.0)

## 1. Purpose

Daily, class-wise attendance a teacher can take on a phone in under 30 seconds (PHASES.md Phase 2 exit). The office sees which sections are done. Past days are never changed silently: corrections need a reason and are audited.

## 2. Users & stories

- As a **teacher**, I open today's attendance, tap my section, press **All present**, mark the two absentees and save, in under 30 seconds.
- As a **class teacher / office staff**, I see which sections are still unmarked today.
- As **office staff / principal**, I correct a past day's attendance with a reason, and the change is in the audit log.
- As a **parent**, I see on my phone whether my child is present today and how the month went.
- As a **parent**, I'm told in the app the same day if my child is marked absent, and told again if that turns out to be a mistake.
- As the **principal**, I see the month for the whole school: % per section, which sections missed days, and who is below 75 %.
- As a **teacher**, I notice I marked a child wrongly last week; I ask the office to correct it with a reason, and I'm told when they decide.
- As a **class teacher / office staff**, I open a student's profile and see their whole academic year: % month by month and the days they were away.
- As a **class teacher / office staff**, I open a section's month, see each student's % with low attendance flagged, and download it as CSV.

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

**In (P1 slice 1, leave requests):**

- A parent asks for leave for their own child: from/to dates (start at most 7 days back, end at most 90 days ahead, at most 30 days in one request, at least one school day), and a reason (3–500 chars).
- The child's class teacher(s) get a notification (child's first name, class and dates only). Reviewers: class teachers for their own sections (`own-class`), office staff and principal for all. They approve or decline with an optional note (≤ 300) shown to the parent; the parent is notified.
- The parent can withdraw a request while it is waiting. A waiting or approved request blocks overlapping requests; a declined or withdrawn one doesn't.
- Approved days: the register shows **On leave** and **All present** marks those students Leave (a teacher can still change it); already saved marks are never overwritten. No absence alert is sent for a child on approved leave.
- Reason and note are personal (may mention health): never in audit, logs or notifications.

**In (P1 slice 2, monthly register):**

- One section, one month (default this month; months of the section's year up to today): every school day as a column (plus any day that was marked and later closed), each student's mark, counts and %.
- **Attendance %** = (present + late + ½ × half-day) ÷ (present + absent + late + half-day). Leave is excused (not counted either way); unmarked days don't count. One decimal; none until something counts. Confirmed 2026-11-29.
- Students below **75 %** are flagged **Low** (constant `ATTENDANCE_LOW_PERCENT`; a per-school setting can come later).
- Students who left the section keep their marks for that month, listed after the roster as **Left**.
- CSV download built in the browser from the same data (no extra endpoint; cells guarded against spreadsheet formulas, UTF-8 BOM). Read-only, so not audited.

**In (P1 slice 3, correction requests):**

- A teacher who may read but not amend a past day (own sections, `attendance:correction:request`) opens a **marked** past school day and taps **Request a correction**: changes only the marks that are wrong (statuses only, no notes) and gives a reason (3–300). Today is changed directly; an unmarked day is taken by the office.
- Stored with each student's mark at the time (`from`). One waiting request per student per day; no-op changes refused.
- Everyone who may amend past days (office, principal) is notified (section and date, number of marks; no names). They approve, which applies the change as an `attendance.amend` (same audit shape as an office edit, reason = the request's, plus `correctionId`), or decline with a note (required). The teacher is notified either way. If the day's marks changed after the request, it shows as changed and approving is refused (409).
- The teacher can withdraw while it waits. Approved corrections never send absence alerts (amendments don't).

**In (P1 slice 4, month summary):**

- One month of the academic year (default this month): every section the caller may read (teachers: their own) with students on the roll, days marked of school days so far, the month's counts and % (same rule), and how many of its students are below 75 %; school totals.
- The students below 75 % that month, lowest first (at most 100 listed; the total is given), with their current class and a link to the section register. Marks count from every section the student was in that month.

**In (P1 slice 5, student year):**

- One student, one academic year (default: the current year if they are in it, else their latest): every month that has started with school days, days marked, counts and % (same rule); year totals with the below-75 % flag; the days marked anything but present, newest first. Marks from every section the student was in that year count.
- Shown as an **Attendance** panel on the student profile (staff). Own-class readers (teachers) see students placed in their sections that year; anyone else gets 404, so the view never confirms a student outside their classes. Read-only, not audited.

**Out (for now):** period-wise attendance, daily trend reports, low-attendance alerts and streaks, device/QR (`attendance.devices`), offline write queue.

## 4. Screens

Tabs under the header (`AttendanceTabs`): Day, Monthly register, Month summary, Corrections, Leave requests, each only for people who may open it; Corrections and Leave requests show how many wait.

| Screen                                                        | Role(s)                                         | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Attendance · day (`/attendance`)                              | teacher (own sections), office, principal       | Date picker (defaults to today); each section with marked/unmarked and counts; sections without students say so and don't count; closed days explain why.                                                                                                                                                                                                                                                                                                                                                     |
| Attendance · section sheet                                    | same                                            | Roster by roll no.; tap = present ↔ absent, menu for late / half-day / leave; **All present**; sticky Save with counts.                                                                                                                                                                                                                                                                                                                                                                                       |
| Parent home · Attendance card (`/family`)                     | parent                                          | Today's mark, month calendar (Mon-first; status letter + label, not colour alone), previous/next month, counts. Contributed through the client `childCards` slot.                                                                                                                                                                                                                                                                                                                                             |
| Parent home · Leave card (`/family`)                          | parent                                          | **Ask for leave** (dates + reason, bottom sheet), latest three requests with status and the teacher's note, **Withdraw** while waiting.                                                                                                                                                                                                                                                                                                                                                                       |
| Monthly register (`/attendance?tab=register&section=&month=`) | teacher (own sections), office, principal       | Section picker, previous/next month, summary (attended %, days marked of school days, number below 75 %). Phones: one row per student (roll, name, counts, %, **Low**). Tablet+: day grid with the name column fixed while scrolling. **CSV** download.                                                                                                                                                                                                                                                       |
| Student profile · Attendance panel (`/students/$id`)          | teacher (own sections), office, principal       | Year picker when the student has more than one year; headline % with **Below 75%**, days marked of school days, away counts; a bar per month (text % always shown, red below 75 %); **Days away** (date + status letter and label, first 8, **Show all**); link to the section's register for the latest month. Nothing shown when the student isn't in a class the viewer can read. Contributed through the client `studentPanels` slot. Names on the monthly register link to the profile.                  |
| Month summary (`/attendance?tab=summary&month=`)              | principal, office (all sections), teacher (own) | Previous/next month; summary (attended %, students below 75 %, sections marked on every school day); sections with %, a bar (text % always shown), **N low** and **N unmarked** badges, each opening the register; the below-75 % list.                                                                                                                                                                                                                                                                       |
| Corrections (`/attendance?tab=corrections`)                   | teacher (own requests), office, principal       | Waiting / Approved / Not approved / Withdrawn; each: section + date (links to the sheet), changes as roll · name · from → to, reason, who and when, a warning when the day changed since; note + **Approve** / **Don't approve** (note needed), or **Withdraw** for the teacher. Button with the waiting count on the day view. On the sheet of a marked past day the teacher can't change: **Request a correction** (edit chips, reason, **Send request**); a notice when requests for that day are waiting. |
| Leave requests (`/attendance?tab=leave`)                      | class teacher (own sections), office, principal | Waiting (oldest first) / Approved / Not approved; reason, dates, school days; note + **Approve** / **Don't approve**. Button with the waiting count on the day view.                                                                                                                                                                                                                                                                                                                                          |

Mobile-first: one column, 44 px+ tap targets, sticky footer. Empty, loading and error states. Honours reduced motion.

## 5. Data

- **`att_sessions`**: `id`, `school_id`, `section_id` → sections, `academic_year_id` → academic_years, `date` (date), `marked_by`, `submitted_at`, `updated_by`, `updated_at`, `created_at`. Unique `(section_id, date)`. One session per section per day; periods come later as an additive column.
- **`att_records`**: `school_id`, `session_id` → att_sessions (cascade), `student_id` → students, `date` (copied from the session for student timelines), `status` (enum `AttendanceStatus`: present | absent | late | half_day | leave), `note` (≤ 200 chars, optional). PK `(session_id, student_id)`. Index `(student_id, date)`.
- **`att_leave_requests`**: `id`, `school_id`, `student_id` → students, `from_date`, `to_date` (date; to ≥ from, < 30 days apart), `reason` (3–500, `@pii`), `status` (enum `LeaveStatus`: pending | approved | rejected | withdrawn), `requested_by`, `decided_by`, `decided_at` (set when approved/rejected), `decision_note` (≤ 300, `@pii`), `created_at`, `updated_at`. Index `(student_id, from_date)`, `(school_id, status, created_at)`. Migration `leave_requests`.
- **`att_corrections`**: `id`, `school_id`, `session_id` → att_sessions (cascade), `section_id`, `date`, `changes` jsonb `[{ studentId, from, to }]` (1–500, statuses only), `reason` (3–300), `status` (enum `AttendanceCorrectionStatus`: pending | approved | rejected | withdrawn), `requested_by`, `decided_by`, `decided_at`, `decision_note` (≤ 300), `created_at`, `updated_at`. Index `(school_id, status, created_at)`, `(session_id)`. Migration `attendance_corrections`.
- All tables have `school_id` + RLS (ADR-020).

## 6. API

All routes need sign-in; module off → `403 MODULE_DISABLED`.

| Method & path                                                | Permission                                                                 | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/attendance/day?date=YYYY-MM-DD`                 | `attendance:session:read` (own-class → own sections)                       | `{ date, open, closedReason?, sections: [{ sectionId, classLabel, sectionName, students, marked: null \| { submittedAt, counts } }] }`                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET /api/v1/attendance/sections/:sectionId/:date`           | `attendance:session:read`                                                  | Roster (active enrolments, by roll no.) with each student's status (null if not yet marked) and `canEdit` / `needsReason` / `canRequestCorrection` / `pendingCorrections`.                                                                                                                                                                                                                                                                                                                                                      |
| `PUT /api/v1/attendance/sections/:sectionId/:date`           | `attendance:session:mark`; past days `attendance:session:amend`            | Body `{ records: [{ studentId, status, note? }], reason? }`. Every rostered student exactly once. Audited.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `GET /api/v1/attendance/my-class`                            | `attendance:session:read`                                                  | Class-teacher view: sections the caller is **class teacher** of this year (subject sections don't count; office → none). `{ today, open, closed, yearLabel, sections: [{ sectionId, classLabel, sectionName, students, marked, away: [{ studentId, name, rollNo, status }], onLeave: [{ …, toDate }], upcomingLeave: [{ …, fromDate, toDate }] (next 7 days), pendingLeave, year: { markedDays, percent, low: [{ …, percent }] } }], lowPercent }`. Year = start of the academic year to today; students who left are left out. |
| `GET /api/v1/attendance/summary?month=YYYY-MM`               | `attendance:session:read` (own-class → own sections)                       | `{ month, today, yearLabel, firstMonth, lastMonth, schoolDays, sections: [{ sectionId, classLabel, sectionName, sortOrder, students, markedDays, counts, percent, low }], totals: { counts, percent, low }, low: [{ studentId, name, sectionId, classLabel, sectionName, counts, percent }], lowPercent }`. No year for the month, or a month outside it → 409.                                                                                                                                                                 |
| `GET /api/v1/attendance/register/:sectionId?month=YYYY-MM`   | `attendance:session:read` (own-class → own sections)                       | `{ sectionId, classLabel, sectionName, month, today, firstMonth, lastMonth, days: [{ date, marked }], students: [{ studentId, name, admissionNo, rollNo, onRoll, marks[], counts, percent }], totals: { schoolDays, markedDays, counts, percent }, lowPercent }`. `marks` line up with `days`. Month outside the section's year → 409; other section → 403.                                                                                                                                                                     |
| `GET /api/v1/attendance/students/:studentId/year?yearId=`    | `attendance:session:read` (own-class → students in own sections that year) | `{ studentId, name, year: { id, label }, years: [{ id, label }], placement: { sectionId, classLabel, sectionName, rollNo }, today, months: [{ month, schoolDays, markedDays, counts, percent }], totals: { schoolDays, markedDays, counts, percent }, away: [{ date, status }], lowPercent }`. Unknown student, a year they weren't enrolled in, or a student outside the caller's sections → 404. Uses `students.studentYears`.                                                                                                |
| `GET /api/v1/attendance/corrections?status=pending`          | `attendance:session:read`                                                  | Reviewers (amend scope): their sections; everyone: their own. `{ data: [{ id, sectionId, classLabel, sectionName, date, changes: [{ studentId, name, rollNo, from, to, now }], reason, status, requestedBy, requestedAt, decidedBy, decidedAt, decisionNote, stale, canDecide, canWithdraw }], pendingCount }`.                                                                                                                                                                                                                 |
| `POST /api/v1/attendance/corrections`                        | `attendance:correction:request` (own-class)                                | `{ sectionId, date, changes: [{ studentId, to }], reason }` → 201. 409 today/future, closed, unmarked, or a student already waiting; 400 not marked that day / twice / no change; 403 other section. Audited (ids and statuses).                                                                                                                                                                                                                                                                                                |
| `POST /api/v1/attendance/corrections/:id/approve\|reject`    | `attendance:session:amend`                                                 | Body `{ note? }`; reject needs a note (400). Waiting only, and approve refuses a stale request (409). Outside the reviewer's sections → 404.                                                                                                                                                                                                                                                                                                                                                                                    |
| `POST /api/v1/attendance/corrections/:id/withdraw`           | `attendance:correction:request`                                            | The requester only (else 404); waiting only (409).                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `GET /api/v1/attendance/leave-requests/mine?studentId=`      | `attendance:leave:request` (own-children)                                  | The parent's requests for that child, newest first. Not their child → 404.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `POST /api/v1/attendance/leave-requests`                     | `attendance:leave:request`                                                 | `{ studentId, fromDate, toDate, reason }` → 201. 400 outside the date limits; 409 no school days or overlap. Audited (dates only).                                                                                                                                                                                                                                                                                                                                                                                              |
| `POST /api/v1/attendance/leave-requests/:id/withdraw`        | `attendance:leave:request`                                                 | Waiting only (else 409).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `GET /api/v1/attendance/leave-requests?status=pending`       | `attendance:leave:review` (own-class → own sections)                       | `{ data: [{ id, studentId, studentName, classLabel, sectionName, fromDate, toDate, schoolDays, reason, status, requestedBy, requestedAt, decidedBy, decidedAt, decisionNote, canDecide, canWithdraw }] }`.                                                                                                                                                                                                                                                                                                                      |
| `POST /api/v1/attendance/leave-requests/:id/approve\|reject` | `attendance:leave:review`                                                  | Body `{ note? }` (optional). Waiting only (else 409); outside own sections → 404. Audited without note text.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `GET /api/v1/attendance/children/:studentId?month=YYYY-MM`   | `attendance:child:read` (own-children)                                     | `{ studentId, month, today, todayStatus: { open, closed, status }, days: [{ date, status }], counts }`. Days = school days of the month up to today (plus any marked day). Not the caller's child → 404.                                                                                                                                                                                                                                                                                                                        |

Errors:

- `409 CONFLICT`: the date isn't a school day, is in the future, or is outside the section's year.
- `400 VALIDATION_ERROR`: a student is missing, not in the section, or listed twice.
- `403 FORBIDDEN`: section outside own-class, or a past day without amend.
- `404 NOT_FOUND`: unknown section, or (parent view) a student who isn't the caller's child.

"Today" is the school's local date (IST until schools get a time zone).

## 7. Permissions

| Key                             | Meaning                                      | Defaults                                                         |
| ------------------------------- | -------------------------------------------- | ---------------------------------------------------------------- |
| `attendance:session:read`       | View attendance                              | principal, admin_staff: all · teacher, class_teacher: own-class  |
| `attendance:session:mark`       | Take or change today's attendance            | admin_staff: all · teacher, class_teacher: as class teacher only |
| `attendance:session:amend`      | Change a past day (reason required, audited) | admin_staff, principal: all                                      |
| `attendance:child:read`         | See your own children's attendance           | parent: own-children                                             |
| `attendance:leave:request`      | Ask for leave for your own child             | parent: own-children                                             |
| `attendance:leave:review`       | Approve or reject leave requests             | admin_staff, principal: all · class_teacher: own-class           |
| `attendance:correction:request` | Ask the office to correct a past day         | teacher, class_teacher: as class teacher only                    |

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

Sidebar entry + `g t` (`g a` is the audit log); ⌘K "Take today's attendance", "Leave requests", "Attendance register (monthly)", "Attendance summary (month, all sections)", "Attendance corrections". Dashboard tile **Attendance today** (`attendance.today`, 2×1, `attendance:session:read`): sections marked of those with students (own sections for teachers, all for the office), in / absent / on leave over the marked sections, up to four unmarked sections linking straight to their sheet ("Take now" when the caller can mark). Waiting leave requests (reviewers) and corrections (amend) are under **Waiting for you** at the top of the dashboard (`dashboard.ts`). Closed days say why. Built on `GET /attendance/day`; no new endpoint. Tile **My class** (`attendance.my-class`, 2×2, shown only to holders of `attendance:session:read` with **own-class** scope, i.e. teachers): per class-teacher section, today's mark (or **Take attendance**), who is away (absent / late / half-day), on leave today and in the next 7 days, students below 75 % this year (link to the register) and waiting leave requests. Data from `GET /attendance/my-class`.

## 12. Acceptance criteria

- [ ] A teacher marks a 40-student section in ≤ 3 taps when everyone is present.
- [ ] Teachers only see their own sections; only the section's class teacher (or the office) marks it or asks for a correction, subject teachers view (issue #34); office sees all.
- [ ] Closed days (weekly off, holiday, no academic year) and future dates are refused, with the reason.
- [ ] A past day can only be changed with `amend` and a reason; the audit entry holds the reason and the changed statuses (student ids, no names).
- [ ] Students who left aren't on the roster; the PUT must match the roster exactly.
- [ ] Toggle contract: module off hides routes and the sidebar entry.
- [ ] Two schools never see each other's attendance (ADR-020).
- [ ] A parent sees only their own children's attendance; staff can't use the parent route.
- [ ] A parent asks for leave for their own child only; the class teacher is told; reviewers see and decide only their own sections; the parent is told the decision; approved days show On leave and All present marks Leave; reason/note never in audit or notifications.
- [ ] The monthly register shows every school day, each student's % by the rule in §3, flags below 75 %, keeps students who left, and teachers only open their own sections.
- [ ] The month summary shows each visible section's % and days marked, school totals, and the students below 75 % lowest first.
- [ ] A teacher asks to correct a marked past day of their own section; the office is told, approves (register changes, audited as an amendment with the reason) or declines with a note; the teacher is told; a request whose day changed since can't be approved.
- [x] A student's year view gives % by month, totals and days away (newest first); a class teacher sees only their own section's students (others 404); parents get 403.
- [ ] With the flag on, a parent is told once per day of an absence; a correction is sent only to parents who were told; past-day amendments send nothing.

## 13. Risks / open questions

- ~~Late counts as present, Half-day as ½ and Leave as excused for percentages.~~ Confirmed 2026-11-29 (§3, monthly register).
- The 75 % low mark is fixed for now; boards and schools differ, so it may become a setting.
- School time zone: assumed IST; add a per-school setting before onboarding schools outside India.
- Students admitted mid-year appear from their enrolment on; past sessions don't list them until amended.
