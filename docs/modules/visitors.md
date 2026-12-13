# Module: `visitors` — Visitors

- **Status:** In progress (slice 1)
- **Phase:** 7 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** campus
- **Depends on:** `core.settings`, `core.rbac`, `core.files` · **Optional with:** —

## 1. Purpose

A gate register for the school: who came in, why, whom they met, and when they left. It replaces the paper register at the gate. Later slices add gate passes for children who leave early or are collected by someone, and the automatic erasure of visitors' details after a year.

## 2. Users & stories

- As **gate security**, I want to check a visitor in on my phone in a few taps (name, phone, purpose, whom to meet, a photo) and check them out when they leave, so the register is complete without paper.
- As the **office**, I want to see who is inside the school right now and look up any day's visitors.
- As the **principal**, I want the same view and an audit of every change.

## 3. Scope

**In (slice 1, visitor register):**

- Check in: name, mobile, purpose (from a list, plus a note), whom they meet, number of people, ID shown (type and only the **last 4 digits**: never a full Aadhaar or ID number), optional photo taken at the gate (JPG/PNG/WebP ≤ 2 MB).
- A visit number per school and day (`#1`, `#2`, …) to write on a paper badge.
- Check out (time of leaving); corrections to the details while the visitor is still inside.
- The day's register: inside now first, then left; any earlier day; search by name, mobile or number.
- New role **Gate security** (`gate_security`): the visitor register only.

**Out (next slices):** slice 2: each child's authorised pickup list and gate passes for children leaving early (office/principal approve anyone not on the list with a reason; parents told in the app); slice 3: daily erasure of visitors' personal details one year after the visit. Later: a visitor's slip print, pre-booked visitors, staff told when their visitor arrives.

## 4. Screens

| Screen                 | Role(s)                          | Notes                                                                                                         |
| ---------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Visitors (`/visitors`) | gate security, office, principal | Day picker, Inside now / Left counts, search; **Check in** dialog (phone camera for the photo); **Check out** |

## 5. Data

`vis_visits`: `visit_date` (school day, IST), `number` (unique per school + day), `name`, `phone`, `purpose`, `purpose_note`, `to_meet`, `people` (1–50), `id_type` (nullable), `id_last4` (exactly 4 letters/digits, nullable; both or neither), `photo_file_id` (core.files, owner `visitor_visit`), `in_at`, `out_at` (null while inside, after `in_at`), `created_by`, `out_by`. Personal columns are `@pii`. `DELETE` revoked; rows are erased in place by slice 3. RLS per school.

## 6. API

| Endpoint                        | Permission              | Notes                                                                                         |
| ------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------- |
| `GET /api/v1/visitors?date=&q=` | `visitors:visit:read`   | `{ date, inside, left, visits[] }`; date defaults to today (IST); inside first, newest first. |
| `POST /api/v1/visitors`         | `visitors:visit:record` | Check in (today, now). Optional `photo: { file (base64), fileName }`. 201 with the visit.     |
| `PATCH /api/v1/visitors/:id`    | `visitors:visit:record` | Correct name, phone, purpose, note, whom, people, ID while inside; 409 once checked out.      |
| `POST /api/v1/visitors/:id/out` | `visitors:visit:record` | Check out now; 409 if already out.                                                            |

Audit: `visitors.visit.in|update|out` with the visit number and purpose only (no name, phone or ID).

## 7. Permissions

| Permission              | Meaning                                    | Default roles                                  |
| ----------------------- | ------------------------------------------ | ---------------------------------------------- |
| `visitors:visit:read`   | See the visitor register                   | principal, office (admin staff), gate security |
| `visitors:visit:record` | Check visitors in and out, correct details | principal, office (admin staff), gate security |

## 8. Events

**Publishes:** none yet. **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                                  |
| ------------ | ------- | ---------------------------------------- |
| module       | off     | The school turns Visitors on in Modules. |

## 10. Jobs / integrations

None in slice 1 (erasure job in slice 3).

## 11. Dashboard widgets & ⌘K commands

⌘K: **Visitors**, **Check in a visitor**.

## 12. Acceptance criteria

- [x] Gate security checks a visitor in with a photo and checks them out; numbers run per day.
- [x] Only the last 4 digits of an ID are accepted and stored.
- [x] Details can be corrected only while the visitor is inside; check-out twice is refused.
- [x] Teachers and parents can't see the register.

## 13. Risks / open questions

Decided 2026-12-13 by the product owner:

1. **Who records:** a new **Gate security** role logs visitors (and, from slice 2, gate passes) on a phone-first screen; the office can too; the principal sees everything.
2. **What is recorded:** name, mobile, purpose, whom to meet, number of people, in/out time, an optional photo, and the ID type with only its last 4 digits, never a full Aadhaar or ID number.
3. **Children leaving (slice 2):** each child has people allowed to collect them (guardians, plus others the office adds). Anyone else needs the office or principal to approve with a reason. The gate issues a gate pass and the parents are told in the app.
4. **Retention (slice 3):** visitors' personal details (name, mobile, photo, ID digits) are erased automatically one year after the visit; counts stay. Children's gate passes stay with the student's record.

## Changelog

- 0.1.0 — slice 1: visitor register (check in with photo, check out, day register), Gate security role.
