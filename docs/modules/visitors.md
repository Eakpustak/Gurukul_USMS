# Module: `visitors` — Visitors

- **Status:** Slices 1–4 done
- **Phase:** 7 · **Owner:** EakPustak · **Version:** 0.4.0
- **Group:** campus
- **Depends on:** `students`, `core.settings`, `core.rbac`, `core.files`, `core.notifications` · **Optional with:** —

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

**In (slice 2, authorised pickup lists):**

- Each child's list of people who may collect them: every guardian on the student record is on it automatically (edit them on the student's profile); the office adds others (name, relation, mobile, ID type + last 4, note, optional photo) and removes them with a reason.
- Removed people stay in the history with who removed them and why. Every change is audited and the child's parents with the app are told.
- Gate security, the office and the principal can look up any active child's list (to check at the gate); only the office and principal change it.

**In (slice 3, gate passes):**

- A pass for a child leaving before school ends, for today: the child, who collects them (a guardian, someone on the pickup list, or someone else: name, relation, mobile and the last 4 of an ID) and why the child is leaving.
- Gate security **asks**; the office or principal **approves** or **refuses** (with a note) every pass, even for listed people. A pass asked by the office or principal is issued at once. Approvers are told in the app when the gate asks.
- On approval the child's parents are told in the app. The gate then taps **Handed over** when the child leaves; that time is the "left early" time.
- A child has at most one open pass (asked or approved) a day; a pass can be cancelled with a reason until handed over. Passes are for today only: an earlier day's open pass can't be approved or handed over.
- The attendance register shows **Left early 11:40 with Vikram Sharma (Uncle)** beside the child that day; the mark itself doesn't change (attendance `optionalWith: ['visitors']`).
- Passes are kept with the student's record (not erased with visitors' details).

**In (slice 4, erasure):**

- Every day (03:00 IST, platform scheduler) the visitors' **name, mobile, whom they met, note, ID type and last 4, and photo** are erased for visits on or before the same date a year ago. The photo's file is marked deleted, renamed and its bytes removed (`ctx.files.erase`).
- The visit date, number, purpose, number of people and in / out times stay, so counts and the register's numbering are kept. Erased visits show **Details erased** and can't be changed or found by search.
- Gate passes and pickup lists are the student's record and are not erased.
- One audit entry per run with the count only.

**Out (later):** a visitor's slip print, pre-booked visitors, staff told when their visitor arrives, parents asking to add people or asking for a pass from the app, printed gate pass, a retention period the school can choose.

## 4. Screens

| Screen                            | Role(s)                                 | Notes                                                                                                                                                                |
| --------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pickup lists (`/visitors/pickup`) | gate security (view), office, principal | Find a child; guardians and added people with photos; **Add person**, **Remove** with a reason; removed history                                                      |
| Gate passes (`/visitors/passes`)  | gate security, office, principal        | Today's passes: Waiting, Approved, Left, Refused / cancelled; **New gate pass** (child, who collects, reason); **Approve** / **Refuse**; **Handed over**; **Cancel** |
| Visitors (`/visitors`)            | gate security, office, principal        | Day picker, Inside now / Left counts, search; **Check in** dialog (phone camera for the photo); **Check out**                                                        |

## 5. Data

`vis_visits`: `visit_date` (school day, IST), `number` (unique per school + day), `name`, `phone`, `purpose`, `purpose_note`, `to_meet`, `people` (1–50), `id_type` (nullable), `id_last4` (exactly 4 letters/digits, nullable; both or neither), `photo_file_id` (core.files, owner `visitor_visit`), `in_at`, `out_at` (null while inside, after `in_at`), `created_by`, `out_by`. Personal columns are `@pii`. `DELETE` revoked; rows are erased in place by slice 4 (`erased_at`; `name`, `phone`, `to_meet` nullable; checks: details present until erased, all personal columns null once erased). RLS per school.

`vis_pickup_people` (slice 2): `student_id`, `name`, `relation`, `phone`, `id_type` + `id_last4` (both or neither), `note`, `photo_file_id` (owner `visitor_pickup`), `added_by`, `removed_at`, `removed_by`, `remove_reason` (3–200, set with `removed_at`). A mobile at most once on a child's live list (partial unique index). `DELETE` revoked; RLS.

`vis_gate_passes` (slice 3): `pass_date` (IST), `number` per school + day, `student_id`, `collector_kind` (`guardian` | `listed` | `other`), `guardian_id` / `pickup_person_id` (per kind), snapshot `collector_name`, `collector_relation`, `collector_phone`, `id_type` + `id_last4` (required for `other`), `reason` (3–200), `status` (`requested` | `approved` | `refused` | `left` | `cancelled`), `requested_by`, `decided_by` / `decided_at` / `decision_note` (a refusal needs a note), `left_at` / `handed_by`, `cancelled_by` / `cancel_reason`. One open pass (requested or approved) per student and day (partial unique). `DELETE` revoked; RLS.

## 6. API

| Endpoint                                    | Permission                                              | Notes                                                                                                                                                                                                                                                        |
| ------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/visitors?date=&q=`             | `visitors:visit:read`                                   | `{ date, inside, left, visits[] }`; date defaults to today (IST); inside first, newest first.                                                                                                                                                                |
| `POST /api/v1/visitors`                     | `visitors:visit:record`                                 | Check in (today, now). Optional `photo: { file (base64), fileName }`. 201 with the visit.                                                                                                                                                                    |
| `PATCH /api/v1/visitors/:id`                | `visitors:visit:record`                                 | Correct name, phone, purpose, note, whom, people, ID while inside; 409 once checked out.                                                                                                                                                                     |
| `POST /api/v1/visitors/:id/out`             | `visitors:visit:record`                                 | Check out now; 409 if already out.                                                                                                                                                                                                                           |
| `GET /api/v1/visitors/pickup/students?q=`   | `visitors:pickup:read`                                  | Up to 10 active students by name or admission no., with class.                                                                                                                                                                                               |
| `GET /api/v1/visitors/pickup/:studentId`    | `visitors:pickup:read`                                  | `{ student, guardians, people, removed, canManage }`; 404 for an unknown or inactive student.                                                                                                                                                                |
| `POST /api/v1/visitors/pickup`              | `visitors:pickup:manage`                                | Add a person (`studentId`, `name`, `relation`, `phone`, ID last 4, `note`, `photo`); 409 `already_listed` for a mobile already on the list or a guardian's.                                                                                                  |
| `visitors:pass:read`                        | See gate passes                                         | principal, office (admin staff), gate security                                                                                                                                                                                                               |
| `visitors:pass:request`                     | Ask for a gate pass, hand the child over, cancel        | principal, office (admin staff), gate security                                                                                                                                                                                                               |
| `visitors:pass:approve`                     | Approve or refuse gate passes (and issue them directly) | principal, office (admin staff)                                                                                                                                                                                                                              |
| `POST /api/v1/visitors/pickup/:id/remove`   | `visitors:pickup:manage`                                | `{ reason }`; 409 if already removed.                                                                                                                                                                                                                        |
| `GET /api/v1/visitors/passes?date=`         | `visitors:pass:read`                                    | `{ date, passes[], canRequest, canApprove }`; today by default; waiting first.                                                                                                                                                                               |
| `POST /api/v1/visitors/passes`              | `visitors:pass:request`                                 | `{ studentId, collector, reason }`; collector is a guardian (`guardianId`), a listed person (`personId`) or someone else (name, relation, phone, ID last 4). Issued at once when the caller can approve. 409 `pass_open` if the child already has one today. |
| `POST /api/v1/visitors/passes/:id/approve`  | `visitors:pass:approve`                                 | `{ note? }`; parents told. 409 unless asked today.                                                                                                                                                                                                           |
| `POST /api/v1/visitors/passes/:id/refuse`   | `visitors:pass:approve`                                 | `{ note }`.                                                                                                                                                                                                                                                  |
| `POST /api/v1/visitors/passes/:id/handover` | `visitors:pass:request`                                 | Approved → Left now.                                                                                                                                                                                                                                         |
| `POST /api/v1/visitors/passes/:id/cancel`   | `visitors:pass:request`                                 | `{ reason }` while asked or approved.                                                                                                                                                                                                                        |

Audit: `visitors.visit.in|update|out`, `visitors.pickup.add|remove` (student id and relation only), `visitors.pass.request|approve|refuse|handover|cancel` (student id, number, collector kind), with the visit number and purpose only (no name, phone or ID).

## 7. Permissions

| Permission               | Meaning                                        | Default roles                                  |
| ------------------------ | ---------------------------------------------- | ---------------------------------------------- |
| `visitors:visit:read`    | See the visitor register                       | principal, office (admin staff), gate security |
| `visitors:visit:record`  | Check visitors in and out, correct details     | principal, office (admin staff), gate security |
| `visitors:pickup:read`   | See who may collect a child                    | principal, office (admin staff), gate security |
| `visitors:pickup:manage` | Add and remove people on a child's pickup list | principal, office (admin staff)                |

## 8. Events

**Publishes:** none yet; parents get in-app notices `visitors.pickup.added|removed` and `visitors.pass.approved`; approvers get `visitors.pass.requested`. **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                                  |
| ------------ | ------- | ---------------------------------------- |
| module       | off     | The school turns Visitors on in Modules. |

## 10. Jobs / integrations

Daily job `visitors.erase` (03:00 IST, platform scheduler, once per school and day): erases visitors' personal details a year after the visit (slice 4).

## 11. Dashboard widgets & ⌘K commands

⌘K: **Visitors**, **Check in a visitor**, **Pickup lists**, **Gate passes**.

## 12. Acceptance criteria

- [x] Gate security checks a visitor in with a photo and checks them out; numbers run per day.
- [x] Only the last 4 digits of an ID are accepted and stored.
- [x] Details can be corrected only while the visitor is inside; check-out twice is refused.
- [x] Teachers and parents can't see the register.
- [x] Guardians are on a child's pickup list automatically; the office adds and removes others with a reason; parents are told; gate security can only look.
- [x] A year after a visit, the visitor's name, mobile, whom they met, note, ID digits and photo are erased; counts stay; gate passes and pickup lists are kept.
- [x] The gate asks for a pass, the office approves or refuses it, parents are told on approval, the gate hands the child over; one open pass per child a day; the register shows Left early beside the child.

## 13. Risks / open questions

Decided 2026-12-13 by the product owner:

1. **Who records:** a new **Gate security** role logs visitors (and, from slice 2, gate passes) on a phone-first screen; the office can too; the principal sees everything.
2. **What is recorded:** name, mobile, purpose, whom to meet, number of people, in/out time, an optional photo, and the ID type with only its last 4 digits, never a full Aadhaar or ID number.
3. **Children leaving (slice 2):** each child has people allowed to collect them (guardians, plus others the office adds). Anyone else needs the office or principal to approve with a reason. The gate issues a gate pass and the parents are told in the app.
4. **Retention (slice 4):** visitors' personal details (name, mobile, photo, ID digits) are erased automatically one year after the visit; counts stay. Children's gate passes stay with the student's record.

Decided 2026-12-13 for children leaving (slices 2–3):

5. **Pickup list:** the office keeps it; every guardian on the student record is on it automatically; the office adds others and removes them with a reason; parents are told of each change.
6. **Every gate pass is approved:** the gate asks, the office or principal approves each pass, even when the person is on the list.
7. **Someone not on the list:** the gate enters their name, mobile, relation, last 4 of ID and a reason; the office or principal approves or refuses; parents are told when it's approved. The office can also issue a pass directly with a reason.
8. **Attendance:** a gate pass doesn't change the register; the class teacher sees "Left early at … with …" beside the child that day.

## Changelog

- 0.4.0 — slice 4: daily erasure of visitors' personal details a year after the visit.
- 0.3.0 — slice 3: gate passes (`visitors:pass:read|request|approve`), Left early on the attendance register.
- 0.2.0 — slice 2: authorised pickup lists (`visitors:pickup:read|manage`).
- 0.1.0 — slice 1: visitor register (check in with photo, check out, day register), Gate security role.
