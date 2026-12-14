# Module: `hostel` — Hostel

- **Status:** Slices 1–4 done (rooms and beds, stays and fees, night roll-call, outings)
- **Phase:** 7 · **Owner:** EakPustak · **Version:** 0.4.0
- **Group:** campus
- **Depends on:** `students`, `academics`, `core.settings`, `core.rbac`, `core.notifications` · **Optional with:** `visitors` (pickup list at hand-over). `fees` reads it (hostel head).

## 1. Purpose

Boarding for schools with a hostel: which child sleeps in which bed, the monthly hostel fee through Fees, the warden's night roll-call, and outings and home visits that parents ask for and the warden approves. Mess / food is out of scope.

## 2. Users & stories

- As the **warden**, I want every block, room and bed with who has it, so I can give a free bed in a moment.
- As the **accountant**, I want each room type's monthly fee charged with the fee installments, like the bus fee.
- As the **warden**, I want to take the night roll-call per block, and the principal and parents told at once when a child is missing.
- As a **parent**, I want to ask for an outing or home visit in the app, and know when my child leaves and is back.
- As **gate security**, I want to hand a boarder only to someone on their pickup list, and note when they come back.

## 3. Scope

**In (slice 1, rooms and beds):** room types (name; monthly fee set by the accountant or principal), blocks (name; boys / girls / both; in use or not), rooms (number, floor, room type, in use) with beds labelled A, B, C … (more added later; a bed or room is taken out of use only when nobody has it). The Rooms page shows each bed with its boarder (or "from" a coming date) and totals of beds, taken and free.

**In (slice 2, stays and fees):** give a student a bed from a first night (any day of the year); one stay per student at a time and one student per bed; **move** to another bed from a night (the old stay ends the night before); **end** with the last night and a reason. History is kept, never deleted. **Fees:** a fee head marked _Charged by Hostel_ (monthly, one per school, never in class structures). Raising an installment charges each boarder the months it covers that they stayed any night of, at the room type's fee (the type of the bed they had on the 1st, else the first bed in that month), with earlier months not charged yet caught up as "(earlier months)". A boarder whose room type has no fee is skipped ("Their hostel room type has no monthly fee yet"). Concessions on the hostel head apply as on any head.

**In (slice 3, night roll-call):** per block and night (tonight or last night), each boarder with a bed that night is marked Here / Missing / On outing (boarders on an approved outing start as On outing). Saving can be corrected; a boarder newly marked Missing is told once to the principal (`hostel:rollcall:alert`) and to their parents in the app.

**In (slice 4, outings and the parent card):** a parent asks for an **outing** or **home visit** (leaves, back by, reason) for a child with a bed then; the warden approves or refuses; the warden can also enter one (approved at once). Parents are told at each step. At the gate (warden or gate security) the child is **handed over** only to someone on the pickup list (guardians, plus the Visitors pickup list when Visitors is on); **Back** notes the return; back after the agreed time (or still out past it) is flagged **Late**. One open outing per child. Parent card **Hostel**: block, room, bed, outings with status, Ask / Cancel.

**Out (for now):** mess and food, hostel attendance reports, visitors to boarders, room inspections, gender check of block vs student.

## 4. Screens

| Screen                                | Role(s)                                      | Notes                                                                          |
| ------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------ |
| Rooms (`/hostel`)                     | warden, principal, office, accountant (read) | Room types and fees, blocks → rooms → beds with boarders; add; Give a free bed |
| Boarders (`/hostel/boarders`)         | warden, principal, office, accountant        | Staying tonight / all this year; Move, End                                     |
| Night roll-call (`/hostel/roll-call`) | warden (take), principal (read)              | Block and night; Here / Missing / On outing; Save                              |
| Outings (`/hostel/outings`)           | warden, principal, gate security             | To approve / Today / Out now / All; Approve, Refuse, Hand over, Back; New      |
| Parent card "Hostel"                  | parents                                      | Bed, outings, Ask for an outing or home visit, Cancel                          |

## 5. Data

`hos_room_types(name 1–60 unique per school, monthly_fee_paise null or 1–10,000,000)`; `hos_blocks(name unique, kind boys|girls|mixed, active)`; `hos_rooms(block_id, name 1–30 unique per block, floor, room_type_id, active)`; `hos_beds(room_id, label 1–10 unique per room, active)`.

`hos_stays(year_id, student_id (no FK), bed_id, starts_on, ends_on ≥ starts_on or null, end_reason ≤ 300, created_by, ended_by)`: one open stay per student and year and one open stay per bed (partial unique), overlaps refused under a per-school advisory lock.

`hos_roll_calls(block_id, on_date unique per block, taken_by)`; `hos_roll_call_marks(roll_call_id, student_id unique per roll-call, status present|absent|outing, note ≤ 200, alerted_at)`.

`hos_outings(student_id, kind outing|home, leaves_at, returns_by > leaves_at, reason 3–300, status requested|approved|rejected|cancelled|out|returned, asked_via parent|warden, asked_by, decided_by / decided_at / decision_note, left_at + handed_to (set exactly when out or returned), handed_by, returned_at (exactly when returned), return_noted_by)`.

Fees: `fees_heads.source` may be `hostel` (one per school, monthly); `fees_transport_months.source` (`transport` | `hostel`) keeps each charged month once per source.

All: school_id + RLS, `DELETE` revoked.

## 6. API

| Endpoint                                                                    | Permission                                           | Notes                                                      |
| --------------------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------- |
| `GET /api/v1/hostel/setup`                                                  | `hostel:setup:read`                                  | Room types, blocks → rooms → beds with occupant, totals    |
| `POST /room-types` · `PUT /room-types/:id`                                  | `hostel:setup:manage`                                | Name                                                       |
| `PUT /room-types/:id/fee`                                                   | `hostel:fee:manage`                                  | `{ monthlyFeePaise \| null }`                              |
| `POST /blocks` · `PUT /blocks/:id`                                          | `hostel:setup:manage`                                | `{ name, kind, active? }`                                  |
| `POST /rooms` · `PUT /rooms/:id` · `POST /rooms/:id/beds` · `PUT /beds/:id` | `hostel:setup:manage`                                | Room with `beds` count; switching off needs nobody staying |
| `GET /stays?view=now\|all&yearId=`                                          | `hostel:stay:read`                                   |                                                            |
| `POST /stays` · `POST /stays/:id/move` · `POST /stays/:id/end`              | `hostel:stay:manage`                                 | 409 when the bed or student is taken                       |
| `GET /roll-call?blockId=&date=` · `PUT /roll-call`                          | `hostel:rollcall:read\|take` · `take`                | Tonight or last night only                                 |
| `GET /outings?view=waiting\|today\|out\|all`                                | `hostel:outing:read`                                 | `counts { waiting, out, late }`                            |
| `POST /outings`                                                             | `hostel:outing:approve` or `:request` (own children) | Warden → approved; parent → requested; 409 one open        |
| `POST /outings/:id/decide` · `/cancel` · `/out` · `/back`                   | approve · approve or asker · gate · gate             | `out` body `{ handedTo }` from the pickup list (400 else)  |
| `GET /children/:studentId`                                                  | `hostel:child:read` (own children)                   | `{ stay, outings }`                                        |

## 7. Permissions

| Permission              | Meaning                         | Default roles                            |
| ----------------------- | ------------------------------- | ---------------------------------------- |
| `hostel:setup:read`     | Blocks, rooms, beds, room types | Warden, principal, office, accountant    |
| `hostel:setup:manage`   | Change them                     | Warden, principal                        |
| `hostel:fee:manage`     | Room type monthly fee           | Principal, accountant                    |
| `hostel:stay:read`      | Who has which bed               | Warden, principal, office, accountant    |
| `hostel:stay:manage`    | Give, move, end beds            | Warden, principal                        |
| `hostel:rollcall:read`  | See roll-calls                  | Warden, principal                        |
| `hostel:rollcall:take`  | Take the roll-call              | Warden                                   |
| `hostel:rollcall:alert` | Told when a boarder is missing  | Principal                                |
| `hostel:outing:read`    | See outings                     | Warden, principal, office, gate security |
| `hostel:outing:approve` | Enter, approve, refuse          | Warden, principal                        |
| `hostel:outing:gate`    | Hand over and note the return   | Warden, gate security                    |
| `hostel:child:read`     | Parents: room and outings       | Parent (own children)                    |
| `hostel:outing:request` | Parents: ask for an outing      | Parent (own children)                    |

New system role **Warden** (`warden`): the permissions above plus calendar, classes, students, notices and events to read, and their own leave.

## 8. Events

**Publishes:** none. **Subscribes:** none. **Public API:** `hostelStayMonths(db, year, studentIds?)` (months each boarder stays with the room type's fee, for fees), `hostelYearMonths(startDate)`. **Uses:** visitors `pickupPeople` (optional), students `studentsInYear` / `studentWithGuardians` / `parentLogins` / `isGuardianOf`.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                     |
| ------------ | ------- | --------------------------- |
| module       | off     | The school turns Hostel on. |

## 10. Jobs / integrations

None. Notifications: `hostel.rollcall.absent` (principal, parents), `hostel.outing.requested` (wardens), `hostel.outing.approved|rejected|out|returned` (parents).

## 11. Dashboard widgets & ⌘K commands

⌘K: **Hostel rooms and beds**, **Hostel night roll-call**, **Hostel outings**.

## 12. Acceptance criteria

- [x] The warden adds room types, a block and rooms with beds; a room number used in the block is refused; only the accountant or principal sets the fee; totals count beds, taken and free.
- [x] One student per bed and one bed per student; a move ends the old stay the night before; ending keeps history; the office reads but can't change.
- [x] One _Charged by Hostel_ head; it can't go in a class structure; raising Term 1 charges a boarder from the 1st four months at ₹3,000 and one who joined mid-month-2 and left in month 4 three months; a room type without a fee is skipped with its reason.
- [x] The roll-call lists tonight's boarders of the block; only the warden saves; a non-boarder is refused; a missing boarder is told to the principal once, even when saved again.
- [x] A parent asks for an outing for their own child only, once at a time; the warden approves; the gate hands over only to the pickup list; back past the time is Late; parents are told at each step; the parent card shows the bed and the outing.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-14)

1. **Rooms and beds:** hostel blocks → rooms → beds; a bed is given per student per year from a first night to a last night (like transport riders). New **Warden** role. Mess / food is out of scope.
2. **Fees:** a monthly hostel fee per room type, raised with each fee installment through a fees head _Charged by Hostel_, like transport: a month counts in full if the child stays any night of it.
3. **Outings:** a parent asks in the parent app, or the warden enters it; the warden approves.
4. **Night roll-call:** by the warden per block; boarders missing are flagged to the principal and the parents.
5. The gate hands the child over only to people on the child's pickup list; the return time is recorded and a late return is flagged.

Chosen with slices 1–4 (2026-12-14), within the above:

6. A move or a change of room type counts from the next month (the month's first night decides), as for transport.
7. The roll-call can be taken or corrected for tonight and last night only; a child is flagged once per roll-call.
8. One open outing (asked, approved or out) per child; parents can cancel what they asked until the child leaves.
9. Late = back after the agreed time, or still out past it.

## 14. Changelog

- 0.4.0 — slices 1–4: rooms and beds, stays and hostel fees through fees, night roll-call with alerts, outings with gate hand-over, parent card, Warden role.
