# Module: `transport` — Transport

- **Status:** Slices 1–4 done
- **Phase:** 7 · **Owner:** EakPustak · **Version:** 0.4.0
- **Group:** campus
- **Depends on:** `students`, `academics`, `core.settings`, `core.rbac` · **Used by:** `fees` (transport fees, slice 3)

## 1. Purpose

Schools that run buses or vans keep routes, stops, timings, vehicles and who rides where in registers, and work out each child's transport fee by hand. This module keeps the school's routes with their stops and times, its vehicles with the driver and attendant, and the fare rule the school uses, so that the office knows who is on which bus, the accountant charges the right transport fee, and parents know their child's stop and times.

## 2. Users & stories

- As the **transport in-charge**, I want to keep the routes with their stops in order and the pickup / drop time at each, and which vehicle runs each route, so that everyone works from one list.
- As the **transport in-charge**, I want each vehicle's number, seats, driver and attendant with phone numbers, so that I can reach them and see when a bus is full.
- As the **principal or accountant**, I want to choose how transport is charged (a fare per stop, one fare per route, or the same for everyone) and set the fares, so that the fees match the school's rule.
- As the **transport in-charge or office**, I want to put each student on a route and stop from a day, move them or stop them, and be stopped when a vehicle is full, so that the bus list is right and nobody is promised a seat that isn't there.
- As the **principal**, I want to add a student beyond the seats when there's a good reason, so that a sibling or a hardship case isn't turned away.
- Later: charge their transport fee by whole months through fees (slice 3), and show parents their child's route, stop and times (slice 4).

## 3. Scope

**In (slice 1, routes, stops, vehicles, fares):**

- **Vehicles:** registration number (unique), kind (bus / van / other), seats, driver and attendant (name, phone), active, note.
- **Routes:** name (unique), the vehicle that runs it, active, note; **stops** in order, each with a pickup time and a drop time.
- **Fare rule** (school setting, `transport:fare:manage`): **per stop** (each stop has a monthly fare), **per route** (each route has one monthly fare) or **flat** (one monthly fare for everyone). Fares are monthly, in paise. Only the fares the chosen rule uses are shown and required.
- New system role **Transport in-charge** (`transport_incharge`).
- Transport page (`/transport`): routes with their stops, times, vehicle and fare; vehicles; fare rule.

**In (slice 2, riders):**

- **Riders:** a student on a route and one stop (both ways) from a first day, in the academic year that day falls in. **Change** moves them to another route or stop from a day (the old record ends the day before; on the record's own first day it is corrected in place). **Stop** ends it after a last day, with an optional reason. Records end, never deleted.
- **Seats:** a route's vehicle seats are the limit on the most students riding on any day; full blocks, and the principal (`transport:seats:override`) can add beyond the seats with a reason (marked **Over seats**). A route without a vehicle has no limit.
- A route with riders today or later can't be switched off; a stop anyone has ridden from can't be removed (rename it instead).
- Riders tab (`/transport/riders`): route chips with riding / seats, riding now or later vs ended, year picker, Add rider / Change / Stop. Route cards show how many ride today.

**In (slice 3, transport fees through fees):**

- The accountant marks one monthly fee head **Charged by Transport** (`fees_heads.source = 'transport'`); it never goes in a class structure and must be placed for all 12 months in the installment plan like any head. Its n-th charge is the year's n-th month, so each installment covers the months its charges stand for.
- **Raising an installment** adds, for each rider, a Transport line per fare for the installment's months they ride (fare under the school's rule, month rule §13 (6)), and a **"Transport (earlier months)"** line for months of earlier installments they rode but weren't charged (started late). Each month charged is recorded once (`fees_transport_months`), so nothing is charged twice.
- A rider whose stop / route has no fare is skipped ("Their transport stop or route has no fare yet") and raised once it's set. Leavers aren't charged months after leaving.
- Concessions on the transport head and the installment's late fine apply as on any head. With Transport switched off, nothing from it is raised.
- Transport's public API: `transportRideMonths(db, year, studentIds?)`, `transportYearMonths(startDate)`; fees is `optionalWith: ['transport']`.

**In (slice 4, parent card):**

- Parent home **School bus** card for each child who rides (`transport:child:read`, own children): stop and route, pickup and drop times, vehicle kind and number, the attendant's name and phone (tap to call); never the driver. Shows a coming change ("From … : new route · stop"), a first day still ahead, or the last day. Children not on the bus get no card. Open records count only within their own academic year.

**Out (later):** GPS tracking, vehicle documents and expiry reminders, trip attendance.

## 4. Screens

| Screen                       | Role(s)                                                                     | Notes                                                                                                                                                                                                                                                            |
| ---------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Riders (`/transport/riders`) | `transport:route:read`; changes `transport:route:manage`                    | Riders per year: student, class, route · stop with times, from, until (with the reason or "Moved to …"); filter by route; **Add rider**, **Change**, **Stop**; seats full → principal adds with a reason.                                                        |
| Transport (`/transport`)     | `transport:route:read` (principal, office, accountant, transport in-charge) | Routes: name, vehicle, stops with pickup / drop times (and fare per stop or route under that rule), **Add route**, **Change**, **Stops** (add, reorder, remove). Vehicles: number, kind, seats, driver, attendant, **Add vehicle**. Fare rule card (**Change**). |

## 5. Data

- `tra_settings`: one row per school: `fare_basis` stop|route|flat (default stop), `flat_fare_paise`. RLS.
- `tra_vehicles`: `number` (unique per school, case- and space-insensitive), `kind` bus|van|other, `seats` 1–100, `driver_name`, `driver_phone`, `attendant_name`, `attendant_phone`, `active`, `note`. DELETE revoked (switched off instead). RLS.
- `tra_routes`: `name` (unique per school, case-insensitive), `vehicle_id` → `tra_vehicles` (null), `fare_paise` (route rule), `active`, `note`. DELETE revoked. RLS.
- `tra_stops`: `route_id` → `tra_routes`, `name`, `position` (0…, unique per route, deferrable), `pickup_time` / `drop_time` HH:MM, `fare_paise` (stop rule). RLS. A stop is removed by saving the route's stops without it, refused once any student has ridden from it.
- `tra_riders` (slice 2): `year_id`, `student_id`, `route_id` → `tra_routes`, `stop_id` → `tra_stops`, `starts_on`, `ends_on` (last day; null while riding), `end_reason`, `over_seats_reason` (principal's reason when beyond the seats), `created_by`, `ended_by`. Check `ends_on ≥ starts_on`; one open record per student and year (partial unique); overlaps refused by the service. DELETE revoked. RLS.

Fares: 1–₹1,00,000 a month.

## 6. API

| Endpoint                                    | Permission                            | Notes                                                                                                                                                                                     |
| ------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/transport`                     | `transport:route:read`                | `{ settings: { fareBasis, flatFarePaise }, routes: [{ …, vehicle, stops }], vehicles, canManage, canFares }`.                                                                             |
| `PUT /api/v1/transport/settings`            | `transport:fare:manage`               | `{ fareBasis, flatFarePaise? }` (flat needs a fare).                                                                                                                                      |
| `POST /api/v1/transport/vehicles`           | `transport:route:manage`              | `{ number, kind, seats, driverName?, driverPhone?, attendantName?, attendantPhone?, note? }` → 201; 400 on a duplicate number.                                                            |
| `PATCH /api/v1/transport/vehicles/:id`      | `transport:route:manage`              | Same fields, plus `active`.                                                                                                                                                               |
| `POST /api/v1/transport/routes`             | `transport:route:manage`              | `{ name, vehicleId?, note? }` → 201.                                                                                                                                                      |
| `PATCH /api/v1/transport/routes/:id`        | `transport:route:manage`              | `{ name?, vehicleId?, note?, active? }`.                                                                                                                                                  |
| `PUT /api/v1/transport/routes/:id/stops`    | `transport:route:manage`              | `{ stops: [{ id?, name, pickupTime, dropTime }] }` in order; ids keep existing stops; at most 60.                                                                                         |
| `GET /api/v1/transport/riders`              | `transport:route:read`                | `?yearId&routeId&show=now                                                                                                                                                                 | ended`→`{ year, years, data: [rider], routes: [{ id, name, seats, riders, stops }], canManage, canOverride }`. |
| `POST /api/v1/transport/riders`             | `transport:route:manage`              | `{ studentId, routeId, stopId, startsOn, overSeatsReason? }` → 201; 409 `reason: seats_full` with `seats`, `taken`; reason only by `transport:seats:override`.                            |
| `POST /api/v1/transport/riders/:id/change`  | `transport:route:manage`              | `{ on, routeId, stopId, overSeatsReason? }` → the new record (or the same one corrected on its first day).                                                                                |
| `POST /api/v1/transport/riders/:id/end`     | `transport:route:manage`              | `{ on, reason? }`: last day riding.                                                                                                                                                       |
| `GET /api/v1/transport/children/:studentId` | `transport:child:read` (own children) | `{ now, next }`: each `{ routeName, stopName, pickupTime, dropTime, startsOn, endsOn, vehicleNumber, vehicleKind, attendantName, attendantPhone }` or null; 404 for someone else's child. |
| `PUT /api/v1/transport/fares`               | `transport:fare:manage`               | `{ routes: [{ routeId, farePaise }], stops: [{ stopId, farePaise }] }` (null clears).                                                                                                     |

## 7. Permissions

| Key                        | Meaning                                                              | Default roles                                          |
| -------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------ |
| `transport:route:read`     | See routes, stops, vehicles and fares                                | principal, admin_staff, accountant, transport_incharge |
| `transport:route:manage`   | Keep routes, stops and vehicles                                      | principal, admin_staff, transport_incharge             |
| `transport:fare:manage`    | Choose the fare rule and set fares                                   | principal, accountant                                  |
| `transport:child:read`     | Parents: their own child's route, stop, times, vehicle and attendant | parent (own-children)                                  |
| `transport:seats:override` | Add a student beyond a vehicle's seats, with a reason                | principal                                              |

## 8. Events

**Publishes:** none yet. **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting | Default  | Meaning                                   |
| ------------ | -------- | ----------------------------------------- |
| Fare rule    | Per stop | How the monthly transport fare is decided |

## 10. Jobs / integrations

None.

## 11. Dashboard widgets & ⌘K commands

⌘K "Transport routes", "Transport riders".

## 12. Acceptance criteria

- [x] Routes keep their stops in order with pickup and drop times; saving the list keeps existing stops' ids.
- [x] Vehicle numbers and route names are unique per school; vehicles and routes are switched off, never deleted.
- [x] The fare rule decides which fares are asked for; flat needs a fare.
- [x] A student rides one route and stop at a time per year; a change ends one record the day before the next starts.
- [x] A full vehicle blocks; only the principal adds beyond the seats, with a reason kept on the record.
- [x] Routes with riders can't be switched off; stops ridden from can't be removed.
- [x] A parent sees their own child's route, stop, times, vehicle and attendant phone, never the driver; other children are 404.

## 13. Rules decided (product owner, 2026-12-12)

1. **Fare rule is the school's choice:** a monthly fare per stop, one per route, or one flat fare for everyone (`fare_basis`).
2. **Changes in the year by whole months:** a month counts if the child rides any day of it, from the start month to the end month; a change of stop uses the new fare from the next month. Dues already raised aren't touched; the accountant reduces them if needed. (Slice 3.)
3. **Parents see** their child's route, stop, pickup / drop times, the vehicle number and the attendant's phone; not the driver's personal details. Live GPS later. (Slice 4.)
4. **Transport in-charge** is a new role that keeps routes, stops, vehicles and (slice 2) who rides; the office can too; the principal sees everything; the accountant sees fares and sets them with the principal.

5. **Seats:** a full vehicle blocks adding a rider; the principal can add beyond the seats with a reason (decided 2026-12-13).
6. **Months for charging:** the month a student starts is charged in full, and so is the month of the last day; after a change of route or stop the old fare applies for the rest of that month and the new fare from the next month. So each month is charged at the record riding at its start, or the first record starting in it (decided 2026-12-13; used by slice 3).
7. **One stop both ways:** a student has one stop for pickup and drop; the fare follows that stop (decided 2026-12-13).
8. Records belong to the academic year their first day is in; next year's riders are added again (copying forward is a later step).
9. A student who leaves school keeps their record until the office stops it; transport isn't charged for months after the leaving date.
10. **Billing with each installment** (decided 2026-12-13): the school's monthly Transport head goes in the installment plan; one bill, one receipt, the installment's due date.
11. **Late starts** (decided 2026-12-13): months ridden in an installment already raised are added to the next installment raised as "Transport (earlier months)", no approval step. Months after the last installment can't be caught up.
12. **Fines and concessions** (decided 2026-12-13): the same as other fees: a concession on the Transport head applies to each month's fare; late fines run on the installment.
13. Months already charged are fixed: stopping or moving later doesn't change them (the accountant reduces the due through Charges & reductions if needed).
14. A month's fare is the fare set when the installment is raised; changing fares later affects only months raised afterwards.

## 14. Changelog

- 0.4.0 — slice 4: parent School bus card (`transport:child:read`).
- 0.3.0 — slice 3: transport fees raised with each installment through the fees transport head, earlier months caught up once.
- 0.2.0 — slice 2: riders per year with add / change / stop, vehicle seats with the principal's override, riding counts on route cards.
- 0.1.0 — slice 1: routes with stops and times, vehicles with driver and attendant, the school's fare rule and fares, Transport in-charge role.
