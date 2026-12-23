# Module: `service-book` — Service book

- **Status:** Complete: slice 1 done (book per staff member from the staff record, payroll salary changes and written lines; disciplinary by the principal; strike out with reason; staff read their own)
- **Phase:** 8 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** people
- **Depends on:** `staff`, `core.settings`, `core.rbac` · **Optional with:** `payroll` (salary changes) · **Used by:** —

## 1. Purpose

The school's service record for each staff member, as schools keep in a paper service book: joining, posts and promotions, increments, qualifications, trainings, awards, disciplinary entries and relieving. One place for the principal, and each person can see their own.

## 2. Users & stories

- As the **office**, I want to write promotions, trainings and qualifications with their order numbers.
- As the **principal**, I want to record disciplinary matters that only I can write.
- As a **teacher**, I want to see my own record.

## 3. Scope

**In:** book per staff member (current and former); lines from the staff record (Joined with designation; Relieved on the leaving date) and from payroll (each salary from its month: first "Salary set", then increments / changes with old → new gross a month and the note); written lines of kind post, qualification, training, award, disciplinary, other with date (not in the future), what (2–120), details (≤ 1000), order / letter no. (≤ 60); strike out with a reason (3–300), never edited or deleted; staff list with written-line counts; My service book read only.

**Out (for now):** attachments (orders as files), leave history in the book (it's in Staff leave), printing the book (carried from the Phase 8 exit check), staff asking for corrections in the app, confidential entries hidden from the person.

## 4. Screens

| Screen                               | Role(s)                | Notes                                                 |
| ------------------------------------ | ---------------------- | ----------------------------------------------------- |
| Service books (`/service-book`)      | principal, office      | Staff list with search; timeline; + Entry; strike out |
| My service book (`/service-book/me`) | every staff role (own) | The same timeline, read only                          |

## 5. Data

`sb_entries(staff_id, kind post|qualification|training|award|disciplinary|other, on_date, title 2–120, details ≤ 1000, order_ref ≤ 60, created_by/at, struck_by/at, struck_reason 3–300 when struck)`. Joining / relieving are read from `staff`, salary changes from `pay_salaries` via payroll `salaryChanges`; nothing is copied. School id + RLS; `DELETE` revoked.

## 6. API

| Method & path                                  | Permission                                                        | Notes                                            |
| ---------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------ |
| `GET /api/v1/service-book/staff`               | `service-book:book:read`                                          | Current staff first, then those who left; counts |
| `GET /api/v1/service-book/staff/:id`           | `service-book:book:read`                                          | The book: staff facts + lines oldest first       |
| `GET /api/v1/service-book/me`                  | `service-book:book:own`                                           | Own book, `canWrite: false`                      |
| `POST /api/v1/service-book/staff/:id/entries`  | `service-book:entry:write` (+ `disciplinary:write` for that kind) | 201 `{ id }`; future date 400                    |
| `POST /api/v1/service-book/entries/:id/strike` | `service-book:entry:write` (+ `disciplinary:write`)               | `{ reason }`; struck already 409                 |

## 7. Permissions

| Key                               | Meaning                    | Default roles                 |
| --------------------------------- | -------------------------- | ----------------------------- |
| `service-book:book:read`          | See every book             | Principal, admin staff        |
| `service-book:entry:write`        | Write and strike out lines | Principal, admin staff        |
| `service-book:disciplinary:write` | Disciplinary lines         | Principal                     |
| `service-book:book:own`           | One's own book             | Every staff role (own record) |

## 8. Events

None. Audit `service-book.entry.add` (a disciplinary line's text is not copied into the audit log) and `service-book.entry.strike`. Public APIs used: staff `allStaffCards`, `staffServiceFacts`; payroll `salaryChanges`.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                           |
| ------------ | ------- | --------------------------------- |
| module       | off     | The school turns Service book on. |

## 10. Jobs / integrations

None.

## 11. Dashboard widgets & ⌘K commands

⌘K: **Service books**, **My service book**.

## 12. Acceptance criteria

- [x] Joining from the staff record and salary changes from payroll, oldest first; the accountant can't open books.
- [x] Office writes posts, trainings, awards; only the principal writes disciplinary; no future dates; disciplinary text kept out of the audit log.
- [x] Wrong lines struck out with a reason, never deleted; disciplinary ones by the principal only; twice is 409.
- [x] Staff see their own book only, read only; Relieved shows once they leave.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-18)

1. The book holds joining, posts and promotions, increments (from payroll salary history), qualifications and trainings, awards and disciplinary entries, and relieving.
2. Principal and office see and write every book; each staff member sees their own, read only.
3. Disciplinary entries are written by the principal only.

Chosen with slice 1 (2026-12-18), within the above:

4. Joining, relieving and increments are read live from the staff record and payroll, not copied, so the book always agrees with them.
5. Lines are never edited or deleted: a wrong one is struck out with a reason (disciplinary ones by the principal) and written again.
6. A person's own book shows every line, disciplinary ones included (the full book, as decided in (2)).
7. A disciplinary line's text stays out of the audit log; the log records that one was written.

## 14. Changelog

- 0.1.0 — slice 1: books, written lines, strike out, own book.
