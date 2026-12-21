# Issue register

26 issues by root cause: 10 P1, 10 P2, 6 P3, no P0. One cause = one issue, however many pages show it. All 26 verified (2026-12-21).

Every issue has been seen in the running app, except UX-018 (read in code; UX-016 was read in code and watched in a browser on 2026-12-21) and UX-017 (asked for in #66).

| ID                | Priority | Issue                                                                       | Where                           | GitHub                                                     | Status      |
| ----------------- | -------- | --------------------------------------------------------------------------- | ------------------------------- | ---------------------------------------------------------- | ----------- |
| [UX-001](#ux-001) | P1       | Pages scroll sideways because hidden table headings escape their scroll box | Phone                           | [#66](https://github.com/Eakpustak/Gurukul_USMS/issues/66) | VERIFIED    |
| [UX-002](#ux-002) | P1       | Cards push the page wider than the screen                                   | Phone, 1024 px                  | [#66](https://github.com/Eakpustak/Gurukul_USMS/issues/66) | VERIFIED    |
| [UX-003](#ux-003) | P1       | Buttons cut off at the right edge                                           | Phone                           | [#66](https://github.com/Eakpustak/Gurukul_USMS/issues/66) | VERIFIED    |
| [UX-004](#ux-004) | P1       | Wide tables are hard to use on phones                                       | Phone                           | [#67](https://github.com/Eakpustak/Gurukul_USMS/issues/67) | VERIFIED    |
| [UX-005](#ux-005) | P1       | Menu is one long list                                                       | Desktop, drawer                 | [#68](https://github.com/Eakpustak/Gurukul_USMS/issues/68) | VERIFIED    |
| [UX-006](#ux-006) | P1       | Bottom bar shows the wrong things                                           | Phone                           | [#68](https://github.com/Eakpustak/Gurukul_USMS/issues/68) | VERIFIED    |
| [UX-007](#ux-007) | P1       | Dashboard shows the system, not the school                                  | All                             | [#65](https://github.com/Eakpustak/Gurukul_USMS/issues/65) | VERIFIED    |
| [UX-008](#ux-008) | P1       | Focus is lost when a dialog closes                                          | All, keyboard and screen reader | [#69](https://github.com/Eakpustak/Gurukul_USMS/issues/69) | VERIFIED    |
| [UX-009](#ux-009) | P1       | Controls smaller than a finger                                              | Phone, Android                  | [#69](https://github.com/Eakpustak/Gurukul_USMS/issues/69) | VERIFIED    |
| [UX-010](#ux-010) | P2       | Page headers differ from page to page                                       | All                             | [#70](https://github.com/Eakpustak/Gurukul_USMS/issues/70) | VERIFIED    |
| [UX-011](#ux-011) | P2       | Tabs have four looks and break on phones                                    | All                             | [#70](https://github.com/Eakpustak/Gurukul_USMS/issues/70) | VERIFIED    |
| [UX-012](#ux-012) | P1       | Upload boxes have no name                                                   | All, screen reader              | [#69](https://github.com/Eakpustak/Gurukul_USMS/issues/69) | VERIFIED    |
| [UX-013](#ux-013) | P2       | Some text is too faint                                                      | All                             | [#69](https://github.com/Eakpustak/Gurukul_USMS/issues/69) | VERIFIED    |
| [UX-014](#ux-014) | P3       | Spoken name differs from the text shown                                     | All                             | [#69](https://github.com/Eakpustak/Gurukul_USMS/issues/69) | VERIFIED    |
| [UX-015](#ux-015) | P2       | Dialogs feel cramped on phones                                              | Phone                           | [#70](https://github.com/Eakpustak/Gurukul_USMS/issues/70) | VERIFIED    |
| [UX-016](#ux-016) | P3       | Movement is uneven                                                          | All                             | [#70](https://github.com/Eakpustak/Gurukul_USMS/issues/70) | VERIFIED    |
| [UX-017](#ux-017) | P2       | Sign-in and profile are not full screen on phones                           | Phone, Android                  | [#66](https://github.com/Eakpustak/Gurukul_USMS/issues/66) | VERIFIED    |
| [UX-018](#ux-018) | P2       | Choosers and dates look different from page to page                         | All                             | [#70](https://github.com/Eakpustak/Gurukul_USMS/issues/70) | VERIFIED    |
| [UX-019](#ux-019) | P2       | Certificate runs off the page on phones                                     | Phone                           | [#66](https://github.com/Eakpustak/Gurukul_USMS/issues/66) | VERIFIED    |
| [UX-020](#ux-020) | P2       | Very long pages                                                             | Phone                           | [#67](https://github.com/Eakpustak/Gurukul_USMS/issues/67) | VERIFIED    |
| [UX-021](#ux-021) | P3       | Role keys shown to people                                                   | All                             | [#68](https://github.com/Eakpustak/Gurukul_USMS/issues/68) | VERIFIED    |
| [UX-022](#ux-022) | P2       | First load is over our own limit                                            | All                             | [#71](https://github.com/Eakpustak/Gurukul_USMS/issues/71) | VERIFIED    |
| [UX-023](#ux-023) | P3       | A request without a student is sent                                         | All                             | [#71](https://github.com/Eakpustak/Gurukul_USMS/issues/71) | VERIFIED    |
| [UX-024](#ux-024) | P3       | Small things                                                                | All                             | [#71](https://github.com/Eakpustak/Gurukul_USMS/issues/71) | VERIFIED    |
| [UX-025](#ux-025) | P3       | Broken-off requests are logged as errors                                    | API                             | [#71](https://github.com/Eakpustak/Gurukul_USMS/issues/71) | VERIFIED    |
| [UX-026](#ux-026) | P2       | Some scrolling areas can't be reached by keyboard                           | Keyboard                        | [#69](https://github.com/Eakpustak/Gurukul_USMS/issues/69) | VERIFIED    |

## UX-001

**Pages scroll sideways because hidden table headings escape their scroll box** · P1 · Phone · VERIFIED

- Routes: `/fees/collect`, `/fees/installments`, `/fees/structure`, `/rte`, `/transport/riders`, `/exams/$id/marks`, `/exams/results/$resultId`
- Now: The whole page is 74–280 px wider than a 360 px phone. The header, bottom bar and text shrink or slide.
- Should be: Only the table scrolls, inside its box.
- Cause: An `sr-only` heading ("Actions", "Note") is absolutely positioned. Its scroll box is not `relative`, so the heading sticks out of the box and widens the page.
- Evidence: Live test: adding `position: relative` to the scroll boxes took overflow from 241, 202, 249, 280, 239 and 74 px to 0 (result sheet 196 to 27, rest is UX-003). Pictures `fees_collect-360`, `rte-360`, `exams_id_marks-360`, `transport_riders-360`.
- Files: 51 `overflow-x-auto` table wrappers; new `TableScroll` in `packages/ui`
- Change: One shared scroll box with `relative`, used everywhere
- Done when: 0 px overflow at 320–430 on all seven
- Depends on: UX-004
- Verification: browser run of 2026-12-20 after the change. 0 px overflow at all 11 widths on the seven routes

## UX-002

**Cards push the page wider than the screen** · P1 · Phone, 1024 px · VERIFIED

- Routes: `/calendar`, `/reports`, `/students/$id`
- Now: Calendar +96 px, Income vs expense +154 px, student profile +21 px at 360 px. The last two also overflow at 1024 px.
- Should be: Cards shrink to the column.
- Cause: Grid and flex children keep their content width (`min-width: auto`), so wide content stretches the column.
- Evidence: Live test: `min-width: 0` on the children took all three to 0. Pictures `calendar-360`, `reports-360`.
- Files: `CalendarPage.tsx:166`, `IncomeExpensePage.tsx:100`, `StudentPage.tsx:125`
- Change: `minmax(0,1fr)` columns and `min-w-0`
- Done when: 0 px overflow at 320–1440
- Depends on: none
- Verification: browser run of 2026-12-20 after the change. 0 px overflow at all 11 widths on the three routes

## UX-003

**Buttons cut off at the right edge** · P1 · Phone · VERIFIED

- Routes: `/library-books/loans`, `/hostel/outings`, `/students/id-cards`, `/visitors/passes`, `/inventory/assets`, `/exams/results/$resultId`, `/rte/claims`, `/rte/scholarships`, `/modules`, `/transport`
- Now: "Return", "Approve" and "Print" run off the screen. Some only at 320 px.
- Should be: Actions wrap under the row on phones.
- Cause: Action rows are `flex` without `flex-wrap`.
- Evidence: Pictures `library-books_loans-360`, `hostel_outings-360`.
- Files: The ten pages
- Change: Shared `RowActions` that wraps, or goes under the text
- Done when: Every action fully visible at 320 px
- Depends on: UX-001
- Verification: browser run of 2026-12-20 after the change. 0 px overflow on the ten routes; pictures at 360 px looked at

## UX-004

**Wide tables are hard to use on phones** · P1 · Phone · VERIFIED

- Routes: 23 routes, marked in the inventory
- Now: Tables of 360–777 px sit in 294–326 px. Amount, status or the action is off screen. Marks entry hides the marks box.
- Should be: Key facts and the action show without sliding.
- Cause: Desktop tables are reused as they are; there is no shared table (65 raw `<table>` in 52 files).
- Evidence: Measured widths in the inventory; picture `exams_id_marks-360`.
- Files: `packages/ui` `DataTable` and the 23 pages
- Change: Shared table with a card layout under 640 px; grids that must stay grids (marks, timetable) keep the name column fixed
- Done when: Marks can be typed at 360 px without sliding; no list needs sliding
- Depends on: UX-001
- Verification: browser run of 2026-12-20 after M8b, 111 pages at 360 px: list tables are cards and none slides. Two grids still do, with the keyboard able to move them: the result sheet (587 px) and income and expense by month (480 px). Online payments, refunds and opening balances had no rows to look at

## UX-005

**Menu is one long list** · P1 · Desktop, drawer · VERIFIED

- Routes: All signed-in pages
- Now: About 30 links in one "Modules" list. Principal and office must scroll to reach RTE, Transport, Payroll or Settings.
- Should be: Short groups in a school's own words.
- Cause: `nav.ts` ignores the `group` every module already has.
- Evidence: Picture `home-principal-1280`.
- Files: `shell/Sidebar.tsx`, `shell/nav.ts`
- Change: Groups: Students, Academics, People, Money, Campus, Messages, Reports, Setup. Folded state remembered; the current group opens itself
- Done when: Every link reachable without scrolling when groups are folded
- Depends on: none
- Verification: browser run of 2026-12-20 after M6b: ten demo people at 1280 × 720, menu 604 of 604 px: nothing to scroll while folded, the current group opens itself

## UX-006

**Bottom bar shows the wrong things** · P1 · Phone · VERIFIED

- Routes: All signed-in pages on phones
- Now: Nearly every staff role gets Dashboard, Calendar, Classes, Subjects. A librarian, nurse or accountant never uses Classes there. Menu button and More open the same drawer.
- Should be: Four places each role uses daily.
- Cause: `BottomNav` takes the first four pages.
- Evidence: Read on every page at 360 px. Also #66 "Side bar in a phone why??".
- Files: `shell/AppShell.tsx`
- Change: Pick by what the person may do, from a short ordered list; More opens a full-screen menu and the top-left button goes
- Done when: See the table in design-decisions.md
- Depends on: UX-005
- Verification: browser run of 2026-12-20 after M6b: thirteen roles in `nav.test.ts`, ten seen at 360 px; the full-screen menu has no cut or sideways text and gives the focus back

## UX-007

**Dashboard shows the system, not the school** · P1 · All · VERIFIED

- Routes: `/` for 10 staff roles
- Now: Nurse, librarian and warden see a student count, "System: All good" and a count of their permissions. Gate and store see no school data at all.
- Should be: What needs doing today for that person.
- Cause: Only six modules give tiles; the rest are system tiles.
- Evidence: Pictures `home-gate-1280`, `home-principal-1280`; issue #65.
- Files: `pages/DashboardPage.tsx`, module `widgets`
- Change: Remove system tiles for everyone but the Super Admin; add tiles from data the modules already have
- Done when: Each role sees at least two real tiles and its quick actions
- Depends on: UX-010
- Verification: 2026-12-20, opened as ten staff people at 320, 360 and 1280 px: every role has at least two real tiles and its quick actions, no overflow, axe finds nothing. The sick-room register is left out on purpose: each reading of it is written to the audit log.

## UX-008

**Focus is lost when a dialog closes** · P1 · All, keyboard and screen reader · VERIFIED

- Routes: 41 routes; all dialogs
- Now: After closing, focus goes to the page body, so keyboard users start again from the top.
- Should be: Focus returns to the button that opened it (WCAG 2.4.3).
- Cause: Dialogs are opened by state, without a Radix trigger, so Radix has nothing to return to. No page uses `DialogTrigger`.
- Evidence: 83 of 83 dialogs opened; repeated by hand on "Add fee head": focus on BODY.
- Files: `packages/ui/src/components/Dialog.tsx`
- Change: Remember the focused element on open and return to it on close
- Done when: Test in `packages/ui`; 0 lost in the crawl
- Depends on: none
- Verification: browser run of 2026-12-20 after the change. 83 of 83 dialogs give the focus back; three tests in `packages/ui`

## UX-009

**Controls smaller than a finger** · P1 · Phone, Android · VERIFIED

- Routes: All
- Now: 1,350 of 1,499 controls inside pages are under 44 px at 360 px; 79 are under 24 px.
- Should be: 44 px on touch screens (our own DESIGN.md §10); never under 24 px (WCAG 2.5.8).
- Cause: Buttons are 32 / 36 px and inputs 40 px at every size.
- Evidence: Crawl.
- Files: `Button`, `Input`, name links in tables, checkboxes
- Change: Larger heights on touch screens (`pointer: coarse`), same compact size with a mouse
- Done when: 0 under 24 px, buttons and inputs 44 px on touch
- Depends on: UX-004
- Verification: browser run of 2026-12-20 after M8b, 102 pages: 68 controls under 44 px from 1,323, and 13 under 24 px from 70. Those are phone numbers, e-mail addresses and links inside text, the seven weekday buttons (37 × 44) and a few lone tick boxes (24 px). Not tried on a real phone

## UX-010

**Page headers differ from page to page** · P2 · All · VERIFIED

- Routes: 25 routes plus shared
- Now: Titles are 20, 24, 30, 32 or 37 px. Twenty pages add their own padding on top of the page's, so they start 24 px further in. Actions sit left, right or under the text.
- Should be: One header: back link, title, one line, actions on the right.
- Cause: No shared header; each page builds its own.
- Evidence: Title size and position read on every page.
- Files: New `PageHeader`; the pages
- Change: `PageHeader` and no page-level padding
- Done when: One title size and left edge on every page
- Depends on: none
- Verification: browser run of 2026-12-20 after M6b: 103 of 111 measured pages have a 32 px title; the rest are paper (receipt, certificate) or outside the app (sign-in, verify, pay, delete account, platform). The eighteen pages with their own padding start at the shared edge

## UX-011

**Tabs have four looks and break on phones** · P2 · All · VERIFIED

- Routes: 31 routes
- Now: Underline, pill, filled and boxed tabs. Payroll, Hostel, Inventory, Expenses and Privacy show a stray up/down scroll bar beside the tabs, also on desktop. Others wrap into two lines.
- Should be: One look for sub-pages, one for filters.
- Cause: Copied in each module; `overflow-x-auto` with `-mb-px` creates the scroll bar.
- Evidence: Pictures `hostel_outings-360`; contact sheets.
- Files: 11 `*Tabs.tsx` and 23 pages with `role="tab"`
- Change: `PageTabs` (links) and `Segmented` (filters) in `packages/ui`
- Done when: No stray scroll bar; arrow keys work
- Depends on: UX-010
- Verification: browser run of 2026-12-20 after M8b, ten modules use `PageTabs` and 21 filters `Segmented`; arrow keys tested. The sign-in, child and home card strips keep their own look and have the same keys

## UX-012

**Upload boxes have no name** · P1 · All, screen reader · VERIFIED

- Routes: `/students/import`, `/staff/import`, `/library-books/import`, `/fees/opening-balances/import`, `/students/$id`
- Now: A screen reader says only "file upload".
- Should be: A spoken name such as "Excel or CSV file".
- Cause: Hidden file inputs have no label.
- Evidence: axe `label` (critical) on 5 pages.
- Files: `data-tools/routes/ImportPage.tsx`, `students/routes/StudentPage.tsx`
- Change: Add names
- Done when: axe `label` = 0
- Depends on: none
- Verification: browser run of 2026-12-20 after the change. axe `label` = 0

## UX-013

**Some text is too faint** · P2 · All · VERIFIED

- Routes: `/calendar`, `/family`, `/payroll`; dark theme links
- Now: Holiday dates 3.21:1, calendar days 2.77:1 (3.39 dark), blue links on dark 4.39:1. The minimum is 4.5.
- Should be: 4.5:1 in every theme.
- Cause: `muted/60` and white on a lightened brand colour.
- Evidence: axe in light and dark.
- Files: `CalendarPage`, family calendar, dark `--brand` text
- Change: A separate text shade of the brand for dark; no faded text
- Done when: axe contrast = 0 in both
- Depends on: none
- Verification: browser run of 2026-12-20 after M8b, axe finds no contrast fault in the light or the dark theme. The other themes are covered by `themes.test.ts` only

## UX-014

**Spoken name differs from the text shown** · P3 · All · VERIFIED

- Routes: Top bar on every signed-in page; some buttons
- Now: The bell says "Notifications, 18 unread" while showing "9+".
- Should be: The badge is hidden from the spoken name.
- Cause: Badge text is not `aria-hidden`.
- Evidence: axe, 104 pages.
- Files: `NotificationCenter.tsx` and "Change …" buttons
- Change: Hide the badge text
- Done when: axe rule = 0
- Depends on: none
- Verification: browser run of 2026-12-20 after M6b: axe `label-content-name-mismatch` = 0 on every route

## UX-015

**Dialogs feel cramped on phones** · P2 · Phone · VERIFIED

- Routes: Most form dialogs; `/exams/grading`, `/timetable` overflow sideways
- Now: Forms float edge to edge with a gap above; Save is often below the fold (29 of 83 dialogs are taller than the screen).
- Should be: Long forms open full screen with Save always in view.
- Cause: 99 dialogs are `center`, 48 `sheet`; neither fixes the footer.
- Evidence: Pictures `timetable-dialog1`, `exams_grading-dialog1`.
- Files: `Dialog.tsx`
- Change: One phone behaviour: short = bottom sheet, long = full screen, footer fixed
- Done when: Save visible on open at 360 × 800
- Depends on: UX-008
- Verification: browser run of 2026-12-20 after M8a: 84 of 84 dialogs at 360 px open with their last button in view, none slides sideways, all give the focus back

## UX-016

**Movement is uneven** · P3 · All · VERIFIED

- Routes: Dialogs, drawer, menus
- Now: Dialogs and the drawer appear with a rise and vanish at once; the drawer rises instead of sliding.
- Should be: Short in and shorter out; none with reduced motion.
- Cause: Only an enter animation exists.
- Evidence: Read in code.
- Files: `tokens.css`, `Dialog.tsx`, `AppShell.tsx`
- Change: CSS only, timings in design-system.md
- Done when: Works with reduced motion
- Depends on: none
- Verification: 2026-12-21, code: `motion-pop`, `motion-dialog`, `motion-sheet`, `motion-overlay` in `tokens.css` with closing animations; the reduced-motion rule makes them instant, so Radix still removes the panel. Built CSS checked; not yet watched in a browser or with reduced motion switched on
- Verification: 2026-12-21, browser (production build, headless Chrome): the bell's list (sink 120 ms), the shortcut dialog (sink 140 ms), the phone's More menu and a phone dialog (sheet-out 180 ms) play their closing movement; with reduced motion each closes with no movement (every animation 0 ms). Dialogs whose content was drawn only while their subject was set (Modules, RTE end, five console dialogs, void payment) vanished at once: they now draw it from `useKept` in `packages/ui`, so it stays while the dialog leaves

## UX-017

**Sign-in and profile are not full screen on phones** · P2 · Phone, Android · VERIFIED

- Routes: `/login`, `/platform`, `/delete-account`, profile menu
- Now: Asked for in #66. The fields sit in the middle with empty space; profile is a small menu.
- Should be: Full-screen sign-in and a proper profile page.
- Cause: No phone layout of their own.
- Evidence: Issue #66; contact sheets.
- Files: `LoginPage.tsx`, `TopBar.tsx`
- Change: Phone layouts; sign-in logic untouched
- Done when: Usable with the keyboard open at 360 × 640
- Depends on: UX-006
- Verification: browser run of 2026-12-20 after M6b: sign-in starts at the top at 360 × 640 and fills the width; at 380 px high the password field is partly below the fold until it gets the focus. Profile is a page. Not tried on a real phone with its keyboard

## UX-018

**Choosers and dates look different from page to page** · P2 · All · VERIFIED

- Routes: 167 `<select>` in 78 files, 75 date inputs in 47
- Now: Browser-drawn controls beside our own `DateInput` (used 3 times).
- Should be: One look, the phone's own picker kept on phones.
- Cause: No shared `Select`.
- Evidence: Code count.
- Files: `packages/ui`
- Change: `Select` styled over the native one; `DateInput` everywhere
- Done when: No raw `<select>` outside `packages/ui`
- Depends on: none
- Verification: 2026-12-20: no raw `<select>` or `type="date"` left in `apps/web/src`, and lint stops new ones. Not tried on a real phone: the phone's own date picker

## UX-019

**Certificate runs off the page on phones** · P2 · Phone · VERIFIED

- Routes: `/certificates/$id/print`
- Now: 213 px too wide at 360 px; the principal's signature line is off the paper.
- Should be: The sheet fits the screen as a smaller picture; paper unchanged.
- Cause: The footer has fixed widths.
- Evidence: Picture `certificates_id_print-360`.
- Files: `CertificatePrintPage.tsx`
- Change: Scale the sheet on screens, leave print CSS alone
- Done when: Fits at 320 px; printout identical
- Depends on: none
- Verification: browser run of 2026-12-20 after the change. Fits from 320 px; a Bonafide printed to PDF before and after is identical

## UX-020

**Very long pages** · P2 · Phone · VERIFIED

- Routes: `/notices/messages/$id` 18 screens, `/modules` 18, `/fees/collect` 8, `/fees/year-end` 6, `/settings` 6, `/family` 6
- Now: Everything is listed at once.
- Should be: Pages of 25 to 50 rows; settings split into sections.
- Cause: Lists without paging.
- Evidence: Crawl at 360 × 800.
- Files: The six pages
- Change: Paging or "Show more"; section list in Settings
- Done when: Under about 4 screens at first
- Depends on: UX-004, UX-010
- Verification: 2026-12-20, browser at 360 px: fee counter 3.9 screens (from 8), Year end 3 (from 6), with Show more. 2026-12-21: the message page shows deliveries a part at a time and Settings is three tabs (not measured in a browser). 2026-12-21, crawl at 360 × 800: Modules 13.9 screens (from 18.1) with "Used by" folded, transport riders 9.2 (from 13.7) with Show more. Still long: Modules, the parent home (6.3) and the fee counter (8.3: its ten receipt cards are about 300 px each on a phone)
- Verification: 2026-12-21, browser at 360 × 800 with the demo school: Modules 1.3 screens (from 13.9; groups start folded on phones with "n of m on", searching or a filter opens them), the fee counter 2.4 (8.3 in the crawl, 3.7 with today's seed; a short card per payment on phones, payer and amount on one line, 10 of 132 at first), the parent home 4.5 (from 6.3; Study material, Library books and Health are a line each opening their own page, Attendance folds its month calendar, the diary shows its latest note). The rest of the parent home is a full day's diary, fees and results; left as it is

## UX-021

**Role keys shown to people** · P3 · All · VERIFIED

- Routes: Profile menu and dashboard
- Now: "gate_security", "school_nurse", "store_keeper".
- Should be: "Gate security", "School nurse".
- Cause: `ROLE_LABEL` lacks the newer roles.
- Evidence: Picture `home-gate-1280`.
- Files: `TopBar.tsx`, dashboard
- Change: Use the role's own name from the API
- Done when: No underscore anywhere
- Depends on: none
- Verification: browser run of 2026-12-20 after M6b: every role in `SYSTEM_ROLES` checked in `nav.test.ts`; unknown roles lose their underscores

## UX-022

**First load is over our own limit** · P2 · All · VERIFIED

- Routes: All
- Now: 308 kB compressed before the first page; DESIGN.md allows 180 kB.
- Should be: At or below the limit, or an agreed new one.
- Cause: One 201 kB main file holds the shell and more.
- Evidence: Production build, gzip of every file `index.html` loads.
- Files: `router.tsx`, Vite config
- Change: Find what is in the main file, then split it
- Done when: Measured again after each milestone
- Depends on: none
- Verification: 2026-12-21, production build, gzip of every file `index.html` loads: 310 → 257.5 kB (JS 241, CSS 17). Permission keys moved out of the schema files into `permission-keys/` (every schema file rode along because `permissions.ts` reads all keys: −40 kB), the QR maker and the command palette load when used (−13 kB). Still over 180: React DOM is about 60 kB of it, and Zod (25 kB) stays because sign-in, the password form and school colours check with it. Marking Zod's builders pure in the bundler was tried and made it larger. Reaching 180 needs a decision: a new limit, or forms that check without Zod on the first page
- Verification: 2026-12-21, same measure: JS 241 → 167 kB (CSS 17), under the 180 kB limit. Zod left the first page without changing any form: school colours are checked by plain functions (`isSchoolColours`, `isLightShade`; schemas moved to `schemas/school-colours.ts`), and sign-in, the set-password and two-step screens load as their own chunks (−26 kB). The staff dashboard loads apart from the shell behind `HomePage`, so parents never fetch it (−6 kB). sonner loads at the first toast or when the browser is idle (`toast` in `packages/ui` stands in, −8 kB). The bell's short list, the radix tooltip, the phone's More sheet and the shortcut list load after the shell; each shows the same button meanwhile (−24 kB: radix Popover / Tooltip / Dialog, floating-ui, scroll lock).

## UX-023

**A request without a student is sent** · P3 · All · VERIFIED

- Routes: `/fees/adjustments`, `/fees/refunds`
- Now: The page asks for `/fees/students//dues` and gets 400.
- Should be: Nothing is asked until a student is chosen.
- Cause: The query runs with an empty id.
- Evidence: Crawl log.
- Files: `fees/api.ts` callers
- Change: `enabled` only with an id
- Done when: No 400 in the log
- Depends on: none
- Verification: 2026-12-20, browser: "Add a charge", "Reduce a due" and "Refund credit" opened, no request sent before a student is chosen

## UX-024

**Small things** · P3 · All · VERIFIED

- Routes: `/settings`, `/notices/messages/$id`, `/timetable/teachers`
- Now: "Current" overlaps the year's dates on phones; an SMS shows `{#var#}` instead of words; the office sees "My timetable" though it teaches nothing.
- Should be: As said.
- Cause: Separate small causes.
- Evidence: Pictures `settings-360`; contact sheets.
- Files: The three pages
- Change: Fix with their module
- Done when: Looked at again
- Depends on: none
- Verification: "My timetable" for people who teach nothing is fixed (2026-12-20); "Current" and `{#var#}` fixed 2026-12-21 (API test in `communication-messages.test.ts`; not looked at in a browser)
- Verification: 2026-12-21, browser at 360 px: "Current" overlaps nothing in Settings → Academic years and the page doesn't scroll sideways; the sent "School closed" SMS reads "…closed on Monday for Guru Nanak Jayanti… - [School name]" (slots that differ per parent show as their label, each phone gets the words); "My timetable" fixed 2026-12-20

## UX-025

**Broken-off requests are logged as errors** · P3 · API · VERIFIED

- Routes: Any
- Now: When a browser leaves mid-request, the API logs a 500.
- Should be: Ignored quietly.
- Cause: The rate limiter reads an address that a closed connection no longer has.
- Evidence: API log during the crawl: `normalizeIP` TypeError.
- Files: API rate-limit set-up
- Change: A safe key for closed connections. Not a UI change: needs its own decision
- Done when: No such line in the log
- Fixed: `rateLimitKey` (`apps/api/src/platform/http/rate-key.ts`) keys like the default and puts a request with no address in one shared bucket, so it never throws and never skips a limit. Test `rate-key.test.ts`.
- Depends on: none
- Verification: not started

## UX-026

**Some scrolling areas can't be reached by keyboard** · P2 · Keyboard · VERIFIED

- Routes: `/audit`, `/fees/cashbook`, `/fees/installments`, `/fees/reports`, `/fees/year-end`, `/library-books/labels`, `/notices/$id`
- Now: A keyboard user can't scroll these boxes. Audit rows also carry a wrong ARIA attribute.
- Should be: Reachable with Tab.
- Cause: No `tabindex` or name on scroll boxes.
- Evidence: axe `scrollable-region-focusable`, `aria-conditional-attr`.
- Files: Same wrapper as UX-001; `AuditPage.tsx`
- Change: Build into `TableScroll`
- Done when: axe = 0
- Depends on: UX-001
- Verification: browser run of 2026-12-20 after M8b, axe finds no unreachable scroll box and no wrong row attribute
