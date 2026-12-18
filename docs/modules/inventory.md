# Module: `inventory` — Inventory

- **Status:** Slices 1–3 done (the store, counts and write-offs, the asset register)
- **Phase:** 7 · **Owner:** EakPustak · **Version:** 0.3.0
- **Group:** campus
- **Depends on:** `staff`, `core.settings`, `core.rbac`, `core.notifications` · **Optional with:** — (`expenses` may read purchases later)

## 1. Purpose

The school store and the things the school owns. The store keeper keeps stock of consumables (chalk, paper, cleaning liquid, lab glass) as it comes in with its bill and goes out to staff or rooms, and is told when an item runs low. A stock-take that finds less than the books show is a write-off the principal approves. Computers, furniture and other lasting things go on an asset register with a tag, a place, a person who looks after them and their condition; disposing of one also needs the principal.

## 2. Users & stories

- As the **store keeper**, I want to take stock in with the supplier, bill and price, so I know what we paid and when.
- As the **store keeper**, I want to issue stock to a teacher or a room, and see what is left, so I know what to reorder.
- As the **store keeper**, I want to be told when an item falls to its reorder level.
- As the **principal**, I want stock found short at a count, and assets thrown away, to wait for my approval.
- As the **office** and **accountant**, I want to look up an asset by its tag and see where it is and who has it.

## 3. Scope

**In (slice 1, the store):** items (name unique per school, unit, category, reorder level, in use or not) with stock on hand; **stock in** (quantity, price per unit, supplier, bill no., date not in the future); **issue** to a current staff member and / or a room or department, with a reason, never more than on hand; low stock (on hand ≤ reorder level, level 0 = never) shown on the list and told in the app to store keepers once a day per item; each item's history of movements; last price paid.

**In (slice 2, counts and write-offs):** a **count** of an item with a reason: more than the books show goes in at once as an adjustment; less is a **write-off** that waits for the principal (`inventory:writeoff:approve`), who writes it off (stock goes down) or refuses it, with a note; not their own; the asker is told. Write-offs page lists those waiting.

**In (slice 3, assets):** assets with a **tag** (typed, or the next `AST-0001`), name, category, location, custodian (current staff), condition (new / good / fair / poor / broken), bought on, price, supplier, bill, notes; change any of those (audited with what changed); **ask to dispose** with a reason → principal approves (disposed of today) or refuses (back in use); search by tag, name, place or category; In use / Waiting / Disposed of.

**Out (for now):** purchase orders and suppliers as records, stock valuation (FIFO / average), multiple stores, depreciation, asset check-out / return by staff, barcode labels, import of old stock, linking purchases to `expenses`.

## 4. Screens

| Screen                               | Role(s)                                               | Notes                                                                              |
| ------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Store (`/inventory`)                 | store keeper, principal, accountant (read)            | Items with on hand, reorder level, last price; In, Issue, Count, history; Low only |
| Write-offs (`/inventory/write-offs`) | principal (decide), store keeper, accountant (read)   | Counts short of the books; Write off / Refuse                                      |
| Assets (`/inventory/assets`)         | store keeper, principal, office and accountant (read) | Tag, asset, where · who, condition; Add, Edit, Dispose, Approve / Refuse           |

Office (`admin_staff`) has assets only: Inventory opens on Assets for them.

## 5. Data

`inv_items(name 1–80 unique per school, unit 1–20, category, reorder_level ≥ 0, on_hand ≥ 0, active)`.

`inv_movements(item_id, kind in|issue|adjust, qty, unit_price_paise, supplier, bill_no, on_date, to_staff_id (no FK), to_place, reason 3–300, status done|pending|rejected, created_by, decided_by / decided_at / decision_note)`. CHECK: `in` has qty > 0 and a price and is done; `issue` has qty < 0 and a staff member or place and is done; `adjust` has a reason, and only a negative one (a write-off) may be pending or rejected. `on_hand` changes only with done movements, under a per-school advisory lock (`inv:<school>`).

`inv_assets(tag 1–30 unique per school, name 1–120, category, location, custodian_staff_id (no FK), condition, purchased_on, price_paise 0–1,000,000,000, supplier, bill_no, notes, status in_use|disposal_pending|disposed, dispose_reason (set exactly when not in use), dispose_asked_by, disposed_on (set exactly when disposed), decided_by, decision_note)`.

All: school_id + RLS, `DELETE` revoked (history is kept).

## 6. API

| Endpoint                                | Permission                   | Notes                                                          |
| --------------------------------------- | ---------------------------- | -------------------------------------------------------------- |
| `GET /api/v1/inventory/items?q=&low=1`  | `inventory:stock:read`       | `counts { items, low, pending }`, `canManage`, `canApprove`    |
| `POST /items` · `PUT /items/:id`        | `inventory:stock:manage`     | 400 name taken                                                 |
| `GET /movements?itemId=&status=pending` | `inventory:stock:read`       | History / write-offs waiting                                   |
| `POST /stock-in`                        | `inventory:stock:manage`     | `{ itemId, qty, unitPricePaise, supplier?, billNo?, onDate }`  |
| `POST /issue`                           | `inventory:stock:manage`     | `toStaffId` and / or `toPlace`; 409 `not_enough` with `onHand` |
| `POST /count`                           | `inventory:stock:manage`     | `{ itemId, counted, reason }`; 409 when it matches             |
| `POST /write-offs/:id/decide`           | `inventory:writeoff:approve` | `{ decision, note? }`; 409 own request / decided               |
| `GET /staff?q=`                         | `inventory:stock:read`       | Current staff for the pickers                                  |
| `GET /assets?q=&status=`                | `inventory:asset:read`       | `counts { inUse, pending, disposed }`                          |
| `POST /assets` · `PUT /assets/:id`      | `inventory:asset:manage`     | 400 tag taken; 409 while being disposed of                     |
| `POST /assets/:id/dispose`              | `inventory:asset:manage`     | `{ reason }`                                                   |
| `POST /assets/:id/decide`               | `inventory:writeoff:approve` | `{ decision, note? }`; 409 own request                         |

## 7. Permissions

| Permission                   | Meaning                               | Default roles                               |
| ---------------------------- | ------------------------------------- | ------------------------------------------- |
| `inventory:stock:read`       | Store items, stock and movements      | Store keeper, principal, accountant         |
| `inventory:stock:manage`     | Add items, stock in, issue, count     | Store keeper                                |
| `inventory:writeoff:approve` | Approve write-offs and disposals      | Principal                                   |
| `inventory:asset:read`       | The asset register                    | Store keeper, principal, office, accountant |
| `inventory:asset:manage`     | Add and change assets, ask to dispose | Store keeper                                |

New system role **Store keeper** (`store_keeper`): the permissions above except approving, plus calendar, notices and events to read, and their own leave.

## 8. Events

**Publishes:** none. **Subscribes:** none. **Public API:** none yet. **Uses:** staff `staffCards`; core.rbac `usersWithPermission`; core.notifications `notify` / `markReadByKey`.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                        |
| ------------ | ------- | ------------------------------ |
| module       | off     | The school turns Inventory on. |

## 10. Jobs / integrations

None. Notifications: `inventory.low` (store keepers, once a day per item), `inventory.writeoff.pending` (principal, for write-offs and disposals; read when decided), `inventory.writeoff.approved|rejected`, `inventory.asset.dispose_approved|rejected` (the asker).

## 11. Dashboard widgets & ⌘K commands

⌘K: **Inventory store stock**, **Asset register**.

## 12. Acceptance criteria

- [x] The store keeper adds an item; a second with the same name is refused; stock in with price and bill raises on hand; an issue needs a staff member or a place and can't take more than on hand; falling to the reorder level tells store keepers once.
- [x] A count above the books goes in at once; below waits as a write-off; the asker can't approve it; the principal writes it off (stock down) or refuses it (unchanged), and the asker is told.
- [x] Assets get the next `AST-` tag or a typed one (unique); the office reads but can't change; disposing needs the principal, not the asker; an asset being disposed of can't be edited.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-18)

1. **Stock in** records quantity, price per unit (paise), supplier, bill no. and date; prices are kept, not valued.
2. **Issue** goes to a staff member and / or a room or department; never below zero.
3. **Counts:** more on the shelf than the books show goes in at once (audited); less is a write-off.
4. **Assets** carry a tag unique per school, typed for old stock or the next `AST-0001`; place, custodian and condition change in place with an audited before / after.
5. **Write-offs and disposals** wait for the principal (`inventory:writeoff:approve`), who can't approve their own; nothing is deleted.
6. New **Store keeper** role; office sees assets only, the accountant reads both.

## 14. Changelog

- 0.3.0 — slices 1–3: the store (items, stock in, issue, low stock), counts with write-offs the principal approves, the asset register with disposals; Store keeper role.
