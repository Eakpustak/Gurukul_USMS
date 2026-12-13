# Module: `transport` — Transport

- **Status:** In progress (slice 1)
- **Phase:** 7 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** campus
- **Depends on:** `students`, `academics`, `core.settings`, `core.rbac` · **Optional with:** `fees` (transport fees, slice 3)

## 1. Purpose

Schools that run buses or vans keep routes, stops, timings, vehicles and who rides where in registers, and work out each child's transport fee by hand. This module keeps the school's routes with their stops and times, its vehicles with the driver and attendant, and the fare rule the school uses, so that the office knows who is on which bus, the accountant charges the right transport fee, and parents know their child's stop and times.

## 2. Users & stories

- As the **transport in-charge**, I want to keep the routes with their stops in order and the pickup / drop time at each, and which vehicle runs each route, so that everyone works from one list.
- As the **transport in-charge**, I want each vehicle's number, seats, driver and attendant with phone numbers, so that I can reach them and see when a bus is full.
- As the **principal or accountant**, I want to choose how transport is charged (a fare per stop, one fare per route, or the same for everyone) and set the fares, so that the fees match the school's rule.
- Later: put students on a route and stop for the year (slice 2), charge their transport fee by whole months through fees (slice 3), and show parents their child's route, stop and times (slice 4).

## 3. Scope

**In (slice 1, routes, stops, vehicles, fares):**

- **Vehicles:** registration number (unique), kind (bus / van / other), seats, driver and attendant (name, phone), active, note.
- **Routes:** name (unique), the vehicle that runs it, active, note; **stops** in order, each with a pickup time and a drop time.
- **Fare rule** (school setting, `transport:fare:manage`): **per stop** (each stop has a monthly fare), **per route** (each route has one monthly fare) or **flat** (one monthly fare for everyone). Fares are monthly, in paise. Only the fares the chosen rule uses are shown and required.
- New system role **Transport in-charge** (`transport_incharge`).
- Transport page (`/transport`): routes with their stops, times, vehicle and fare; vehicles; fare rule.

**Out (next slices):** students on routes per year with start / change / end and seats (slice 2), transport fees through fees by whole months (slice 3), parent card (slice 4); later: GPS tracking, vehicle documents and expiry reminders, trip attendance.

## 4. Screens

| Screen                   | Role(s)                                                                     | Notes                                                                                                                                                                                                                                                            |
| ------------------------ | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transport (`/transport`) | `transport:route:read` (principal, office, accountant, transport in-charge) | Routes: name, vehicle, stops with pickup / drop times (and fare per stop or route under that rule), **Add route**, **Change**, **Stops** (add, reorder, remove). Vehicles: number, kind, seats, driver, attendant, **Add vehicle**. Fare rule card (**Change**). |

## 5. Data

- `tra_settings`: one row per school: `fare_basis` stop|route|flat (default stop), `flat_fare_paise`. RLS.
- `tra_vehicles`: `number` (unique per school, case- and space-insensitive), `kind` bus|van|other, `seats` 1–100, `driver_name`, `driver_phone`, `attendant_name`, `attendant_phone`, `active`, `note`. DELETE revoked (switched off instead). RLS.
- `tra_routes`: `name` (unique per school, case-insensitive), `vehicle_id` → `tra_vehicles` (null), `fare_paise` (route rule), `active`, `note`. DELETE revoked. RLS.
- `tra_stops`: `route_id` → `tra_routes`, `name`, `position` (0…, unique per route, deferrable), `pickup_time` / `drop_time` HH:MM, `fare_paise` (stop rule). RLS. A stop is removed by saving the route's stops without it (slice 2 refuses while students use it).

Fares: 1–₹1,00,000 a month.

## 6. API

| Endpoint                                 | Permission               | Notes                                                                                                                          |
| ---------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/transport`                  | `transport:route:read`   | `{ settings: { fareBasis, flatFarePaise }, routes: [{ …, vehicle, stops }], vehicles, canManage, canFares }`.                  |
| `PUT /api/v1/transport/settings`         | `transport:fare:manage`  | `{ fareBasis, flatFarePaise? }` (flat needs a fare).                                                                           |
| `POST /api/v1/transport/vehicles`        | `transport:route:manage` | `{ number, kind, seats, driverName?, driverPhone?, attendantName?, attendantPhone?, note? }` → 201; 400 on a duplicate number. |
| `PATCH /api/v1/transport/vehicles/:id`   | `transport:route:manage` | Same fields, plus `active`.                                                                                                    |
| `POST /api/v1/transport/routes`          | `transport:route:manage` | `{ name, vehicleId?, note? }` → 201.                                                                                           |
| `PATCH /api/v1/transport/routes/:id`     | `transport:route:manage` | `{ name?, vehicleId?, note?, active? }`.                                                                                       |
| `PUT /api/v1/transport/routes/:id/stops` | `transport:route:manage` | `{ stops: [{ id?, name, pickupTime, dropTime }] }` in order; ids keep existing stops; at most 60.                              |
| `PUT /api/v1/transport/fares`            | `transport:fare:manage`  | `{ routes: [{ routeId, farePaise }], stops: [{ stopId, farePaise }] }` (null clears).                                          |

## 7. Permissions

| Key                      | Meaning                               | Default roles                                          |
| ------------------------ | ------------------------------------- | ------------------------------------------------------ |
| `transport:route:read`   | See routes, stops, vehicles and fares | principal, admin_staff, accountant, transport_incharge |
| `transport:route:manage` | Keep routes, stops and vehicles       | principal, admin_staff, transport_incharge             |
| `transport:fare:manage`  | Choose the fare rule and set fares    | principal, accountant                                  |

## 8. Events

**Publishes:** none yet. **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting | Default  | Meaning                                   |
| ------------ | -------- | ----------------------------------------- |
| Fare rule    | Per stop | How the monthly transport fare is decided |

## 10. Jobs / integrations

None.

## 11. Dashboard widgets & ⌘K commands

⌘K "Transport routes".

## 12. Acceptance criteria

- [x] Routes keep their stops in order with pickup and drop times; saving the list keeps existing stops' ids.
- [x] Vehicle numbers and route names are unique per school; vehicles and routes are switched off, never deleted.
- [x] The fare rule decides which fares are asked for; flat needs a fare.

## 13. Rules decided (product owner, 2026-12-12)

1. **Fare rule is the school's choice:** a monthly fare per stop, one per route, or one flat fare for everyone (`fare_basis`).
2. **Changes in the year by whole months:** a month counts if the child rides any day of it, from the start month to the end month; a change of stop uses the new fare from the next month. Dues already raised aren't touched; the accountant reduces them if needed. (Slice 3.)
3. **Parents see** their child's route, stop, pickup / drop times, the vehicle number and the attendant's phone; not the driver's personal details. Live GPS later. (Slice 4.)
4. **Transport in-charge** is a new role that keeps routes, stops, vehicles and (slice 2) who rides; the office can too; the principal sees everything; the accountant sees fares and sets them with the principal.

## 14. Changelog

- 0.1.0 — slice 1: routes with stops and times, vehicles with driver and attendant, the school's fare rule and fares, Transport in-charge role.
