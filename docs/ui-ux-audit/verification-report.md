# Verification report

## Run on 2026-12-20

| Check                            | Result                                                              |
| -------------------------------- | ------------------------------------------------------------------- |
| Routes opened                    | 101 of 103; 2 blocked                                               |
| Page pictures at 360 and 1280 px | Looked at as contact sheets, most of them small; a few at full size |
| Page pictures at 768 px          | Taken and measured, not looked at one by one                        |
| Causes of UX-001 and UX-002      | Proven live with a CSS change, not yet in the code                  |
| UX-008                           | 83 of 83 in the crawl, repeated separately on one                   |
| Production build                 | Succeeds; 308 kB compressed on first load                           |
| API library tests (earlier work) | 24 of 24 pass                                                       |

## After the phone repairs (M6a, 2026-12-20)

| Check                                         | Result                                                          |
| --------------------------------------------- | --------------------------------------------------------------- |
| Sideways overflow, 101 routes at 11 widths    | None, except 1 px on `/platform` at 320 px                      |
| Focus after closing, 83 dialogs               | All return it                                                   |
| Filled class diary at 360 px                  | Fits; "broken" from #66 not reproduced                          |
| Bonafide certificate printed before and after | Identical at 60 dpi; transfer and fee certificates not compared |
| Web tests, shared parts tests                 | 87 of 87, 9 of 9                                                |
| Types and lint                                | Pass                                                            |

After the last full run, the marks table, five tab strips and the dialog hand-over changed; seven affected pages were measured again.

## After the menu and header step (M6b, 2026-12-20)

| Check                                      | Result                                                     |
| ------------------------------------------ | ---------------------------------------------------------- |
| Sideways overflow, 102 routes at 11 widths | None, except the same 1 px on `/platform` at 320 px        |
| Focus after closing, 84 dialogs            | All return it; the phone menu too                          |
| Phone bar, menu, profile and desktop menu  | Opened as ten demo people; axe finds nothing on `/profile` |
| Parent bar: Diary and Homework             | Open the home at that card, also from another page         |
| Web tests                                  | 104 of 104                                                 |

The last full run came before four button names changed; those pages and `/profile` were measured again. Pages not yet moved to `PageHeader` keep their own header of the same size and edge; they move with their module's step.

## After the dashboards (M7, 2026-12-20)

| Check                                                 | Result                                                                                                                                                     |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard as ten staff people at 320, 360 and 1280 px | No overflow, axe finds nothing                                                                                                                             |
| Waiting lines                                         | Counts shown for gate passes, health changes, outings, cheques, concessions, expenses, payroll, certificates, store write-offs, asset disposals, low stock |
| Parent home                                           | Same cards as before                                                                                                                                       |
| First load                                            | 209 kB gzip for the main file, about 5 kB more; the limit of 180 is UX-022                                                                                 |

The check ran on a Sunday: the attendance tile, staff in today and today's classes showed their day-off text, so their school-day look still has to be seen.

## After the shared controls, first half (M8a, 2026-12-20)

| Check                           | Result                                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 111 pages at 11 widths          | No sideways overflow, except the same 1 px on `/platform` at 320 px                                      |
| 84 dialogs at 360 px            | Last button in view in all, none slides sideways, all give the focus back                                |
| Controls under 44 px, 102 pages | 177, from 1,323; 79 of them are tabs. Switches and labelled tick boxes are now counted by their tap area |
| Raw choosers and date fields    | None left; lint stops new ones                                                                           |
| Types, lint, boundaries, tests  | Pass: web 110, shared parts 17                                                                           |

Every page was measured again after the last size changes.

## After the shared controls, second half (M8b, 2026-12-20)

| Check                                   | Result                                                              |
| --------------------------------------- | ------------------------------------------------------------------- |
| 111 pages at 11 widths                  | No sideways overflow, except the same 1 px on `/platform` at 320 px |
| Tables wider than a 360 px phone        | 2 grids (result sheet, income and expense), from 25 pages           |
| Controls under 44 px, 102 pages         | 68, from 1,323                                                      |
| axe, light at two widths, dark contrast | Nothing found                                                       |
| 84 dialogs                              | Last button in view, focus comes back                               |
| Types, lint, boundaries, tests          | Pass: web 110, shared parts 21                                      |

Earlier dark readings of 1.22:1 and 2.66:1 were the checker's fault: it read while the theme was changing. It now waits for the page to be drawn. Pages changed after the full run were measured again.

## Attendance and exams (M9, first group, 2026-12-20)

| Check                                                       | Result                                                          |
| ----------------------------------------------------------- | --------------------------------------------------------------- |
| 7 page addresses at 11 widths, light and dark               | No sideways overflow, axe finds nothing, no control under 44 px |
| The four other attendance tabs, principal, 360 and 1,280 px | Right tab marked, no overflow, axe finds nothing                |
| Class teacher, phone                                        | Attendance, register, exams and grading open with their tabs    |
| Types, lint, boundaries, web tests                          | Pass: 112, two of them new for the tabs                         |

The demo school was closed that day (a Sunday) and had no leave or correction waiting, so the waiting numbers on the tabs were seen in the test only. The Half marks switch was moved and looked at, not switched.

## Fees (M9, second group, 2026-12-20)

| Check                                        | Result                                                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 14 pages at 11 widths, light and dark        | No sideways overflow, axe finds nothing, no control under 44 px                                                                 |
| Menu and tabs: accountant, principal, office | Each sees only their pages; the right tab and menu item are lit                                                                 |
| Show more on a phone                         | 10 rows, then 20; the count says so                                                                                             |
| Dialogs before a student is chosen           | No request for dues                                                                                                             |
| Types, lint, boundaries, tests               | Pass: web 113, shared parts 23. Two library tests timed out once while the crawler was running and passed when run on their own |

Charges, refunds, online payments, opening balances and bank statements had no rows in the demo school. No payment, refund or carry-forward was made in this check.

## Students and admissions (M9, third group, 2026-12-20)

| Check                                                                                           | Result                                                          |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 13 pages (students, admissions, certificates, RTE, classes, subjects) at 11 widths, both themes | No sideways overflow, axe finds nothing, no control under 44 px |
| Admissions on a phone                                                                           | 3.6 screens from 4.8; the seats open and close with one button  |
| Tabs: office, principal, class teacher                                                          | Each sees only their pages                                      |
| Types, lint, boundaries, web tests                                                              | Pass: 113                                                       |

No student was admitted, promoted or changed in this check, and no correction was waiting in the demo school.

## Diary, homework, study material and timetable (M9, fourth group, 2026-12-20)

- **Cause of the broken class diary** (#66): `inputClass` has a fixed one-line height, and 15 or so long-text boxes used it as it was, so a four-line box showed one cut line. All 32 boxes now use the shared `Textarea`; a test in `controls.test.tsx` holds it. Seen in the diary at 1280 px; the boxes in other modules were changed the same way but not each opened.
- Crawled again: `/diary`, `/homework`, `/library`, `/timetable`, `/timetable/grid`, `/timetable/teachers`, `/timetable/substitutes`, `/attendance`, `/leave`. Nothing slides sideways at any width; axe finds nothing in light or dark.
- At 360 px only the timetable's empty cells were under 44 px (194×40). They now have a 44 px minimum on touch screens.
- Timetable tabs, the shared day picker, and the section each page opens on were looked at as a class teacher and the office.
- "My timetable" is the title only for a person with lessons in the version shown (part of UX-024; its other two parts are open).
- Web tests 113 of 113, ui tests 24 of 24, types, lint and module boundaries clean. One web test timed out while the crawl ran and passed in the full run after it.
- Not checked: a real phone; substitutes on a working day (the demo day is a Sunday); homework with rows after this change (Class 6-A has none).

## Campus (M9, fifth group, 2026-12-21)

- Tabs and phone cards for these modules came with M8b. This step gives transport, visitors, library books and health the shared `PageHeader` (with the book page's way back in `back`), moves the gate register, gate passes and sick room to `lib/DayPicker`, and turns the bus route chips and the Books out filter into `Segmented`.
- The library catalogue and parent suggestions tables keep their table: they have two or three columns and fitted at 320 px in the audit.
- Web tests 113 of 113, types and lint clean.
- Not checked: no browser run this time (no dev server or database was running); a real phone.

## People and payroll (M9, sixth group, 2026-12-21)

- Payroll's tabs, headers and phone cards came with M8b; the service book already had the shared header. Staff and Staff leave get `PageHeader`; Staff leave's four views become `PageTabs` with `?tab=` (they were filters); Staff attendance's hand-made Day / Month strip, which arrow keys didn't reach, becomes `Segmented`, and its day `lib/DayPicker`.
- The staff profile keeps its own header with the photo; its title already has the shared size.
- Web tests 113 of 113, types and lint clean. No browser run (no dev server or database running); not on a real phone.

## Notices, reports, settings and privacy (M9, seventh group, 2026-12-21)

- **`{#var#}` in a sent SMS** (UX-024): an SMS is saved as its DLT template plus the slot fills, and the message page showed the template. The API now fills the slots when reading: fixed text as typed, per-child values by name. Test in `communication-messages.test.ts` (run in CI, not here: no database on this machine).
- **"Current" over the dates** (UX-024, picture `settings-360`): the year's name box shrank below the badge; the dates now sit under the name.
- **Long pages** (UX-020): the message page shows deliveries 10 / 25 at a time with Show more, and its status select became `Segmented` with counts. Settings is three tabs with `?section=`; the setup guide's `#profile-h` / `#years-h` / `#signin-h` still land on the right tab.
- Notices and the three privacy pages use `PageHeader`; income vs expense already did.
- Web tests 113 of 113, types and lint clean. No browser run; not on a real phone.

## Public pages (M9, eighth group, 2026-12-21)

- `/apply`, `/verify/$code`, `/pay/$school` and `/delete-account` each drew their own frame: the payment page had no theme switch and account deletion no logo. They share `lib/PublicPage` now, with `env(safe-area-inset-*)` padding for the Android app's edge-to-edge view. `/login` keeps its own layout (UX-017, verified 2026-12-20).
- The audit found no page-specific issue on these routes (shared ones only), and nothing else changed in them.
- Web tests 113 of 113 (the account deletion and payment tests now render inside `ThemeProvider`, as the app does), types and lint clean. No browser run; not on a real phone.

## Platform console (M9, last group, 2026-12-21)

- The audit saw only the console's sign-in (no operator session). Read from the code: the section strip was hand-made buttons without arrow keys or sliding, and lost its place on reload; the schools (760 px), packages and add-ons (720 px) and invoices (720 px) tables slid sideways on phones.
- Now: `PageTabs` with `?tab=`, `PageHeader` per section (My security gained one), and `table-cards` with labels on the three tables. The printable tax invoice is unchanged.
- Web tests 113 of 113, types and lint clean. No browser run with an operator session; not on a real phone.

## Movement (M10, 2026-12-21)

- Before: one 200 ms rise on the way in for every dialog, menu and the phone menu, and nothing on the way out; the phone menu rose instead of sliding.
- Now (CSS only, no library): menus and popovers 160 ms in / 120 ms out; dialogs are a sheet from the bottom on phones (240 / 180 ms) and a 4 px rise in the middle from 640 px (200 / 140 ms); the phone menu slides up and back down; the dim layer fades. Radix keeps a closing panel until its animation ends.
- Reduced motion: the existing global rule cuts every animation to 0.01 ms, which still ends it, so panels close at once.
- ui tests 25 of 25 (one new: the dialog carries its movement), web 115 of 115, types and lint clean, the production build carries all six keyframes. Not watched in a browser, with reduced motion on, or on a phone.

## Phone pass, portrait and landscape (M11, 2026-12-21)

Headless Chrome over the demo school (`tools/ui-audit`), 111 routes as a role that may open them (`/demo` has no demo role, and the demo has no privacy request to open), at 320–430 px upright and at 640 × 360, 740 × 360 and 915 × 412 on its side (new `--landscape`).

- Upright: no page slides sideways except the platform sign-in by 1 px at 320; nothing cut off. Tables wider than their box at 360: the result sheet and the income vs expense report (both scroll inside their box on purpose), and the staff attendance register, which is now cards: its note box was off the screen.
- On its side: no page slides sideways, nothing cut off; between 640 and 915 px wide tables are tables again and scroll inside their box. The two bars took about a third of a 360 px tall screen: under 480 px of height the top bar now scrolls away and the bottom bar is one row (44 px).
- Dialogs at 360: all open on the screen with their last button in view. "Add staff" was first measured below the screen, still sliding in (M10); measured again it sits at the top.
- Long pages: Modules 18.1 → 13.9 screens ("Used by" folded behind one button), transport riders 13.7 → 9.2 (Show more). Still long: Modules, the parent home 6.3 and the fee counter 8.3 (ten receipt cards of about 300 px).
- Small targets under 24 px left at 360: phone numbers and small links inside text on the parent home, the dashboard and a staff profile (inline, allowed).
- Not done here: axe (no `axe.min.js` on this machine, so M12 has to bring one), a real phone, the Android app.

## First load (M12, 2026-12-21)

- Measured: production build, gzip -9 of every file `index.html` loads. Before 310 kB (main file 194), now 257.5 kB (main 154.5): JS 241, CSS 17. The limit in DESIGN.md is 180 kB of JS.
- What moved: the 29 permission lists left the schema files (`packages/shared/src/permission-keys/`, re-exported so no import changed); the QR maker loads when a two-step code is drawn; the command palette (cmdk) the first time it opens.
- Tried and dropped: telling the bundler Zod's builders are pure (main smaller, total larger: 315 kB).
- Left: React DOM (~60 kB), Zod (25 kB, used by sign-in, password and colour checks), router, query, toasts, icons, the sign-in page.
- Checks: shared 117 tests, web 115, API types, API module and RBAC tests 17, boundaries. axe not run yet (no axe on this machine).

## Phone pass again, on a school day (M11, M12, 2026-12-21)

Headless Chrome over the demo school on a Monday, with axe 4.14 in light and dark and at 360 px: every role's dashboard, attendance, the class diary with a filled page, substitutes, the parent home, Modules, the fee counter, sign-in, the platform sign-in and the new privacy policy.

- Nothing slides sideways at 320–430 px except the platform sign-in by 1 px at 320 (no element is wider: rounding; operators only, not in the app). Nothing cut off.
- The class diary with a filled page fits (3.7 screens at 360); attendance and substitutes on a school day fit in under 1.5 screens.
- axe: none in dark; `link-in-text-block` (serious) on the principal's and office's dashboards: "Your week" on the Today's classes tile, a link shown by colour only. It and "Add subjects first" on a class are now underlined.
- Modules measured 14 screens here because the crawler opens a page wide and then narrows it; the groups fold when a page opens on a phone (1.3 screens at 360, measured opening it there).
- The privacy policy: no overflow, 4.8 screens at 360, axe clean.

## Not done

- Android phone or emulator, screen reader, landscape, Safari and Firefox.
- Platform console behind its sign-in (no approved operator account), set-password screen, app-only screens.
- Day pages (attendance, substitutes) on a school day; a split paper in marks entry.
- Forms were opened, not submitted. At most three dialogs per page were opened.

## Corrected during the run

- Parent pages were first opened as staff and three pages fell back to sign-in; all were run again.
- Dark contrast was first read during the theme switch; see accessibility-audit.md for what remains open.
- Bundle size was first read from a development build; the figure above is a production build.
