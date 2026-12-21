# Phones and tablets

Each route was measured at 320, 360, 375, 390, 412 and 430 px (800 px high, touch on) and at 600 and 768 px. Pictures were taken at 360 and 768 px. Landscape was not tested.

**20 routes are wider than the phone, 14 of them at 360 px.** Most come from two small shared causes, both proven by changing one line of CSS in the running app:

| Cause                                        | Routes                                                       | Before at 360 px | With the change           |
| -------------------------------------------- | ------------------------------------------------------------ | ---------------- | ------------------------- |
| UX-001 hidden heading escapes the scroll box | fee counter, installments, fee structure, RTE, riders, marks | 74 to 280 px     | 0                         |
| UX-001 with UX-003                           | result sheet                                                 | 196 px           | 27 px, the rest is UX-003 |
| UX-002 cards can't shrink                    | calendar, income vs expense, student profile                 | 21 to 154 px     | 0                         |

Then: cut-off buttons (UX-003), 23 wide tables (UX-004), a bottom bar with the wrong places (UX-006), cramped dialogs (UX-015), long pages (UX-020) and the certificate (UX-019).

On tablets only `/fees/structure` (+9 px) and `/rte` (+41 px) overflow, both at 600 px.

## Issue #66, point by point

| Reported                        | Found                                                                                   | Issue       |
| ------------------------------- | --------------------------------------------------------------------------------------- | ----------- |
| Side bar in a phone             | Two buttons open the same drawer                                                        | UX-006      |
| Calendar wobbles sideways       | Confirmed, +96 px                                                                       | UX-002      |
| Students scroll sideways        | Profile +21 px, ID cards +44 px; the list fits from 360 px (3 px inside its box at 320) | UX-002, 003 |
| Fees scroll sideways            | Confirmed on three pages, up to +249 px                                                 | UX-001      |
| Class diary broken              | No overflow on an empty page; a filled page fits too (2026-12-21, 320–430 px, 3.7 screens) | none        |
| Admissions scroll sideways      | The page fits; its tables slide (560 in 326 px)                                         | UX-004      |
| RTE broken                      | Confirmed, +280 px                                                                      | UX-001      |
| Visitors broken                 | Tabs wrap; passes overflow at 320 px                                                    | UX-003, 011 |
| Full-screen profile and sign in | Not there today                                                                         | UX-017      |
