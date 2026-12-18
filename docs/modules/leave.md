# Module: `leave` — Staff leave

- **Status:** Beta (slice 2)
- **Phase:** 5 · **Version:** 0.2.0
- **Group:** people
- **Depends on:** `staff`, `core.settings`, `core.notifications`, `core.rbac` · **Optional with:** `timetable` (periods to cover)

## 1. Purpose

Staff ask for leave in the app instead of on paper; the principal approves or declines it; everyone can see how many days of each kind they have left this year. The school sets its own leave types and days. Leave beyond what's left can still be approved, and those days are marked **without pay** for payroll later (Phase 8). Student leave (parents asking for a child) is part of `attendance`, not this module.

## 2. Users & stories

- As a **teacher or other staff member**, I want to ask for leave from my phone and see my balance, so I don't have to go to the office.
- As the **principal**, I want one list of leave waiting for me, with each person's balance, so I can decide quickly and fairly.
- As the **office**, I want to set up the school's leave types and ask for leave on behalf of staff who have no app login.
- As the **accountant** (later, payroll), I want to know which approved days were without pay.

## 3. Scope

**In (slice 1):** school leave types with whole days per academic year (starter set Casual 12, Sick 10, Earned 15), rename, change days, stop offering a type; staff ask for leave for a day range or a half day (first / second half); weekly offs and holidays inside the range aren't counted; no overlapping leave; the principal is told, approves (with an optional note) or declines (with a reason); days beyond the type's balance are marked without pay at approval; the person (with a login) is told; cancelling waiting leave (the person, whoever asked for it, the office) and approved leave (the principal; the days go back); balances per type this year (allowed, taken, without pay, waiting, left); **Staff leave** page with **My leave**, **All staff** and **Leave types**.
**In (slice 2):** **Periods to cover** on each waiting or approved leave: every school day with the teacher's periods from the timetable version in effect that day (half days list the whole day's periods, marked as a half); **Who's away** tab for the principal and office: school days of a month with someone on leave (approved or waiting), and a day's people with their periods. Without the Timetable module the days show without periods.
**Next:** substitution (timetable v2: assign a substitute to each period). **Out (for now):** carry-over of unused days, pro-rata days for joiners, per-person allowances, attaching medical certificates, payroll deductions (Phase 8).

## 4. Screens

| Screen               | Role(s)                       | Notes                                                                                                       |
| -------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Staff leave `/leave` | all staff with a staff record | **My leave**: balance cards per type, own leave with status; **Ask for leave**                              |
| All staff tab        | principal, office             | Filter by status (principal starts on Waiting) and person; person's balance; Approve / Decline / Cancel     |
| Who's away tab       | principal, office             | Month of school days with leave (½ half day, ? waiting); a day shows each person and their periods to cover |
| Periods to cover     | whoever sees the leave        | Disclosure on each waiting / approved leave, per school day                                                 |
| Leave types tab      | principal, office             | Starters, days a year per type (saved on leaving the box), Offered switch, add a type                       |
| Ask for leave        | staff; office for anyone      | Whose (office), type, from / to, full or half day, reason (only the person, principal and office see it)    |

## 5. Data

`lv_types` (school_id + RLS): `name` (2–40, unique per school ignoring case), `days_per_year` (0–365), `active`, `created_by`, `updated_by`, timestamps.

`lv_requests` (school_id + RLS): `academic_year_id` → academic_years (the year of the first day; leave can't run past its end), `staff_id` → staff, `type_id` → lv_types, `from_date`, `to_date`, `half_day` (`first` / `second`, one day only), `halves` (school days asked for, in half days), `unpaid_halves` (of those, beyond the balance at approval), `reason` (≤ 500; may be about health: never copied into audit, logs or notifications), `status` (`pending` / `approved` / `declined` / `cancelled`), `applied_by`, `decided_by`, `decided_at`, `decision_note` (≤ 300), `cancelled_by`, `cancelled_at`, timestamps. Never deleted. Changes for one person run one at a time (advisory lock) so overlaps and balances stay right.

Prisma models are `StaffLeaveType` / `StaffLeave` (attendance already has `LeaveRequest` for student leave); shared exports are prefixed `STAFF_LEAVE_*` / `StaffLeave*` for the same reason.

## 6. API

| Method | Path                                 | Permission              | Notes                                                                                                                               |
| ------ | ------------------------------------ | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/v1/leave/options`              | `leave:request:read`    | Your staff record, whose leave you see, what you may do, the types                                                                  |
| GET    | `/api/v1/leave/types`                | `leave:request:read`    |                                                                                                                                     |
| POST   | `/api/v1/leave/types`                | `leave:type:manage`     | `{ name, daysPerYear }`                                                                                                             |
| POST   | `/api/v1/leave/types/starters`       | `leave:type:manage`     | Adds Casual / Sick / Earned leave not there yet                                                                                     |
| PATCH  | `/api/v1/leave/types/:id`            | `leave:type:manage`     | `{ name?, daysPerYear?, active? }`                                                                                                  |
| GET    | `/api/v1/leave/requests`             | `leave:request:read`    | `staffId`, `status`; staff: their own only                                                                                          |
| GET    | `/api/v1/leave/balance`              | `leave:request:read`    | `staffId` (default: you); this academic year                                                                                        |
| POST   | `/api/v1/leave/requests`             | `leave:request:apply`   | `{ staffId?, typeId, fromDate, toDate, halfDay?, reason? }`; principal told                                                         |
| POST   | `/api/v1/leave/requests/:id/approve` | `leave:request:approve` | `{ note? }`; without-pay days worked out here; never your own                                                                       |
| POST   | `/api/v1/leave/requests/:id/decline` | `leave:request:approve` | `{ note }` (required)                                                                                                               |
| POST   | `/api/v1/leave/requests/:id/cancel`  | `leave:request:read`    | `{ note? }`; waiting: the person / who asked / office; approved: the principal                                                      |
| GET    | `/api/v1/leave/requests/:id/periods` | `leave:request:read`    | Each school day of the leave with the teacher's periods (timetable in effect that day); `timetable: false` while that module is off |
| GET    | `/api/v1/leave/day?date`             | `leave:request:read`    | Principal / office: who's away (approved or waiting) and their periods                                                              |
| GET    | `/api/v1/leave/month?month=YYYY-MM`  | `leave:request:read`    | Principal / office: school days of the month with leave                                                                             |

Errors: `403` someone else's leave without office reach, deciding your own leave, cancelling approved leave as staff; `400` a range with no school days, past the end of the year, a half day over more than one day, an inactive type, a duplicate type name; `409` overlapping leave, deciding twice, cancelling closed leave; `404` leave you can't see.

## 7. Permissions

- `leave:request:read` — Principal, Admin Staff: all. Teacher, Class Teacher, Accountant: own record.
- `leave:request:apply` — Principal, Admin Staff: all (anyone's leave). Teacher, Class Teacher, Accountant: own record.
- `leave:request:approve` — Principal: all. Nobody decides their own leave (the school owner decides the principal's).
- `leave:type:manage` — Principal, Admin Staff.

## 8. Events

**Publishes:** none (in-app notifications `leave.request.created` to principals, `leave.request.approved|declined|cancelled` to the person). **Subscribes:** none. **Reads:** `timetable.teacherLessonsOn` (only while Timetable is on). **Public API:** `approvedLeaveOn` (timetable substitutes); `unpaidLeaveHalves(from, to)` (payroll run: a leave's unpaid half-days are its last school days, counted in the range they fall in).

## 9. Flags & settings

| Flag/Setting     | Default | Meaning                            |
| ---------------- | ------- | ---------------------------------- |
| (module) `leave` | off     | The school turns it on in Modules. |

Leave types and their days are the school's settings (Leave types tab).

## 10. Jobs / integrations

None. School days come from the school calendar (`core.settings` `schoolDays`: weekly offs and holidays).

## 11. Dashboard widgets & ⌘K commands

⌘K "Staff leave", "Leave requests to decide" (principal). Widgets later (leave waiting, who's away today).

## 12. Acceptance criteria

- [x] The office adds the starter types (once) and its own; duplicate names are refused; teachers can't change types.
- [x] A teacher asks for their own leave only; weekly offs and holidays aren't counted; overlapping leave is refused, but two halves of one day can both be asked; a Sunday-only range is refused; a half day covers one day only.
- [x] The office asks for staff without a login; the principal is told, without the reason.
- [x] Teachers see only their own leave and balance; reasons are seen only by the person and approvers / office.
- [x] Only the principal decides, never their own leave; approving beyond the balance marks the extra days without pay; declining needs a reason; the person is told.
- [x] Waiting leave is cancelled by the person; approved leave only by the principal, and its days go back to the balance.
- [x] Slice 2: a leave lists each school day with the teacher's periods from the version in effect; principal / office see who's away on a day and in a month, staff get 403; with Timetable off the days show without periods.
- [x] Every change is audited without the reason; toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-09)

1. **Leave types:** school-defined types with days per academic year (starters Casual 12, Sick 10, Earned 15). Leave beyond the balance is allowed but marked **without pay** for payroll later.
2. **Approval:** staff ask; the **principal** approves or declines with a reason. The office can ask on behalf of staff without app access.
3. **Half days and unused leave:** full or half days; weekly offs and holidays inside a range aren't counted; unused leave lapses at year end (carry-over can be a later setting).
4. **Substitution:** slice 2 shows which timetable periods a teacher's approved leave leaves uncovered; assigning substitutes comes with timetable v2.

Slice 1 choices (change if the product owner prefers otherwise):

5. Nobody decides their own leave; the school owner account decides the principal's.
6. Without-pay days are worked out once, at approval, against the type's days left this year; cancelling approved leave gives its days back but doesn't redo other leave.
7. Staff can't cancel approved leave themselves (they ask the principal); they cancel waiting leave.
8. Leave belongs to the academic year of its first day and can't run past that year's end; past days can be asked for (for example after a sick day).
9. Joiners get the full days (no pro-rata) and every person gets the same days per type.
10. Slice 2: waiting leave counts as away too (marked), so the principal sees the whole picture before deciding; a half day lists the whole day's periods (bells don't say which half a period is in).
11. Who's away is for the principal and office only; staff see the periods of their own leave.

## 14. Changelog

- 0.2.0 — slice 2: periods to cover per leave from the timetable (optional), Who's away by month and day.
- 0.1.0 — slice 1: leave types with days a year, asking for full / half days (school days only), principal approves / declines, without-pay days beyond the balance, cancelling, balances, Staff leave page.
