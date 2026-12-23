# Module: `staff-attendance` — Staff attendance

- **Status:** Complete: slice 1 done (daily register by the office, leave filled in, month per person, CSV)
- **Phase:** 8 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** people
- **Depends on:** `staff`, `core.settings`, `core.rbac` · **Optional with:** `leave` (approved leave fills in) · **Used by:** —

## 1. Purpose

A daily record of which staff came, came late, came for half a day or didn't, kept by the office, so the principal has a monthly picture. It never changes pay (payroll cuts pay only for leave without pay, `payroll.md §13`).

## 2. Users & stories

- As the **office**, I want to mark staff each morning in a minute, with "Rest present".
- As the **principal**, I want each person's month: late days, absences, leave, days nobody marked.

## 3. Scope

**In:** register per school day for active staff: present / late / half day / absent with an optional note (≤ 120); approved leave from the Leave module shown on the day (whole-day leave can't be marked; half-day leave can); corrections any time, audited with what changed; closed days (weekly off, holiday, outside the year) can't be marked; no future days; month per person with counts, leave days (½ for half-day leave) and school days not marked; CSV.

**Out (for now):** staff marking themselves (app / biometric / location; carried from the Phase 8 exit check), in/out times, pay effect, late rules (e.g. three lates = half day), staff seeing their own record.

## 4. Screens

| Screen                                 | Role(s)           | Notes                                          |
| -------------------------------------- | ----------------- | ---------------------------------------------- |
| Staff attendance (`/staff-attendance`) | office, principal | Day register (P / L / ½ / A, note), Month, CSV |

## 5. Data

`sta_marks(staff_id, date, mark present|absent|half_day|late, note ≤ 120, marked_by, updated_at)`, one per staff member and date (unique). Approved leave isn't copied in: it's read from `lv_requests` through the Leave public API `approvedLeaveOn`. School id + RLS; `DELETE` revoked.

## 6. API

| Method & path                                                         | Permission                       | Notes                                                                                                  |
| --------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/staff-attendance/day?date=`                              | `staff-attendance:register:read` | Active staff with mark, note, leave; `closed`; last saved by                                           |
| `PUT /api/v1/staff-attendance/day`                                    | `staff-attendance:register:mark` | `{ date, marks: [{ staffId, mark, note? }] }`; 409 closed day; 400 future / not active / leave all day |
| `GET /api/v1/staff-attendance/month?month=` · `GET /month.csv?month=` | `staff-attendance:register:read` | Per person: present, late, halfDay, absent, leave, notMarked                                           |

## 7. Permissions

| Key                              | Meaning                 | Default roles          |
| -------------------------------- | ----------------------- | ---------------------- |
| `staff-attendance:register:read` | See the register, month | Principal, admin staff |
| `staff-attendance:register:mark` | Mark and correct        | Principal, admin staff |

## 8. Events

None. Audit `staff-attendance.day.mark` (first save of a day) / `staff-attendance.day.update` (with the marks before). Live update `staff-attendance.changed`.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                               |
| ------------ | ------- | ------------------------------------- |
| module       | off     | The school turns Staff attendance on. |

## 10. Jobs / integrations

None.

## 11. Dashboard widgets & ⌘K commands

⌘K: **Staff attendance**.

## 12. Acceptance criteria

- [x] The day shows active staff with approved leave; only principal and office see it.
- [x] Whole-day leave can't be marked; marks save with notes; a correction is audited with the earlier mark.
- [x] Half-day leave can be marked; no future days, closed days or staff who left.
- [x] The month counts per person with leave and days not marked; CSV.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-18)

1. The office (or principal) marks a daily staff register: present / absent / half day / late.
2. Approved leave fills in by itself.
3. It is a record and monthly report only: no pay effect (pay is cut only by leave without pay).

Chosen with slice 1 (2026-12-18), within the above:

4. Whole-day approved leave can't be overwritten by a mark; half-day leave is shown and the other half marked.
5. Days can be corrected later without a reason; every change is in the audit log with the earlier mark.
6. "Not marked" counts school days so far with neither a mark nor whole-day leave; leave counts ½ for a half day.

## 14. Changelog

- 0.1.0 — slice 1: day register, leave filled in, month, CSV.
