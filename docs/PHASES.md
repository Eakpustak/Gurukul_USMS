# PHASES — Delivery Roadmap

> Principle: **vertical slices, shipped daily.** Each phase ends with something a real school person can use. Dates are _targets_, not promises — adjust after Phase 0.
> Today: 2026-11-19. Academic year in India starts April → aim to be **live for admissions/fees before March 2027** and full-year-ready for **April 2027**.

Legend: ✅ exit criteria · 📦 deliverables

---

## Phase 0 — Foundation (week 1–2) — 🟢 built, pending staging deploy

> Status 2026-11-22: everything below is in `main`-bound branch `feat/platform-phase-0` except the first real deploy: the pipeline (`deploy.yml`) needs the OCI server + GitHub secrets from `docs/DEPLOY-OCI.md`. Exit demo verified locally: Super Admin signs in, toggles `demo`, nav changes live in every tab, audit entry recorded, `pnpm check` green.
> **Goal:** a skeleton where adding a module takes 10 minutes.
> 📦

- Monorepo (pnpm + Turborepo), TS configs, ESLint boundaries, Prettier, Husky + commitlint
- `apps/api` (Fastify, config, logger, errors, health), `apps/web` (Vite, Tailwind v4, router, query)
- Prisma multi-file schema, first migration, seed runner
- **Module registry + `defineModule` + `gen:module` generator**
- `core.auth` (login/refresh/logout), `core.rbac` (roles/permissions), `core.audit`, `core.modules` (toggle API + UI)
- Design system v0: tokens, Button, Input, Card, Dialog, Toast, Sidebar, DataTable, theme switch
- Admin shell: login → dashboard (empty bento) → Modules page → Roles page
- CI (lint, typecheck, test, build), Docker Compose (db/api/web), staging deploy
  ✅ Exit: log in as Super Admin, toggle a dummy module, see nav change live, audit entry created, CI green, deployed to staging.

## Phase 1 — School setup & Students (week 3–5)

**Goal:** the school's master data lives here.
📦

- `core.settings` (school profile, academic year, holidays, numbering) — ✅ profile, academic years, admission/employee numbering, school calendar (terms, working week incl. 2nd/4th Saturdays, holidays) done
- `academics` (classes, sections, subjects, mappings, year rollover) — ✅ classes, sections, quick setup, subjects + board starters, year rollover done
- `staff` (profile, user link) — basic — ✅ register, class teachers, subject teachers, app access with first-sign-in password change done
- `students` (profile, guardians, documents, promotion), sibling link; guardian relationship verification and correction-request foundation — ✅ profile, guardians, sibling link, enrolment, admission, search, promotion, documents, correction requests (teachers/office raise, office/principal review) done; guardian relationship verification later (with parent logins)
- `data-tools` bulk import/export (students/guardians/staff) with templates, dry-run validation, duplicate detection, row-level errors and filtered exports — ✅ student and staff import (Excel/CSV, dry run, commit, error report, history) done; guardian-only import and exports later
- `core.files` (uploads), student ID card PDF — ✅ uploads (local driver, signed links), student photos + documents, printable ID cards done
- Global search + ⌘K v1 — ✅ students + staff in ⌘K, permission- and own-class-aware
  ✅ Exit: import real student list; search/filter/edit a student; promote a class; every change audited.

> **Exit check 2026-11-22 — passed.** Browser run: a 62-row Class 5 list (mixed phone/date formats, 2 bad rows) → 60 added, error report names row + column; ⌘K found and opened a student, edit saved; Class 5 · Section B · "mehta" filter; Class 5-A promoted to 2027-28 (30); audit log showed each step. Audit coverage: all 48 write routes exercised; the only unaudited successes are no-ops (repeat commit, quick-setup with nothing new, token refresh). Gap found and fixed: import check and cancel were not audited. Carried to later: terms & holidays (✅ done after), correction requests (✅ done after), guardian relationship verification (with parent logins).

## Phase 2 — Daily operations (week 6–8)

**Goal:** teachers & parents get daily value.
📦

- `attendance` (mobile-first class view, parent notification)
- `communication` v1 (notices/circulars, read receipts and versioned acknowledgement option)
- `core.notifications` (in-app + email; SMS adapter interface)
- Parent/Student PWA shell (OTP login, verified child switcher, today view, timetable and notices)
- `events` calendar & holidays
- Teacher dashboard, Class-teacher view
  ✅ Exit: teacher marks attendance in <30 s on phone; parent sees notice + absence alert same day.

> **Exit check 2026-11-30 — passed.** Browser run on a 390×844 phone screen (production build, 4G-like network: 150 ms, 4 Mbit/s; host heavily loaded, no extra CPU slowdown), Class 6-A with 30 children: from the class teacher's dashboard **Take attendance → All present → Asha: A → Save** = 4 taps, 12.4 s of app time (≈ 18 s allowing 1.5 s per tap for a person). Asha's mother, signed in with a mobile code and on her home screen, got the bell alert 0.9 s after the save ("Asha is marked absent today") and the Attendance card showed **Absent**; the office's notice to 6-A appeared on her Notices card 0.4 s after publishing, and opening it showed as 1 of 1 read. Repeatable as an API test: `apps/api/test/phase2-exit.test.ts`. Bug found and fixed: the API's CORS allowed only GET/HEAD/POST, so a web app on a cross-origin `CORS_ORIGINS` entry could not save (same-origin dev proxy and nginx were not affected). Carried to later: notice acknowledgement with versioning (communication P1), email/SMS for notifications (in-app only so far; waits on a provider, PRD §12 Q6), timetable in the parent app (with `timetable`, Phase 4), offline/installable PWA (manifest only, no service worker), guardian relationship verification beyond the office turning the parent app on.

## Phase 3 — Fees & Payments (week 9–12) ⭐ highest business value

**Goal:** fee collection fully digital.
📦

- `fees`: heads, structures, concessions, installments, late fine, student ledger, daily cashbook and counter closing
- Counter collection + **receipt PDF**, cancel/refund with audit, day-end reconciliation and UPI/bank settlement exception queue (bank statement reconciliation: fees slice 17)
- Dues dashboard, defaulter list, reminders (via communication)
- **Online payments** (gateway adapter + webhooks + idempotency) behind `fees.online_payments`: Razorpay (fees slice 11), Cashfree and PhonePe PG (fees slice 18) done; sandbox confirmation of the new two before going live
- Reports: collection by day/head/class/mode/cashier; Accountant dashboard (Fees today tile, fees slice 12)
  ✅ Exit: a full month's fees collected on staging with reconciliation matching to the paisa; parent can pay via UPI in sandbox.

> **Exit check 2026-12-01 — passed in the API run; staging and real sandbox confirmation by hand still to do.** A 30-day month for Class 7-A (12 children, Term 1 + Term 2 of ₹5,000.50 tuition + ₹1,234.57 lab each), run through the same endpoints the counter, parent app and accountant use, with the clock moved one day at a time: two collectors took cash, UPI, card, cheque (cleared 2 days later) and bank transfer (cleared next day), part payments, an advance and a receipt cancelled the same day; two parents paid by UPI online through the Razorpay adapter (one by checkout callback, one by webhook only, with a 1.5 % convenience fee). Cash was banked every third day and on the last; all 60 day books closed with no difference and empty drawers at month end. The month's bank statement (27 credits: UPI and transfers by UTR, the cheque, 10 cash slips, 2 card batches and 2 Razorpay payouts less 2 % charges, bank interest) reconciled with nothing unmatched or missing: 22 auto-matched, 4 batches by hand, interest explained. **Collection report (every breakdown) = student ledgers (paid + credit) = cash banked + non-cash; money in the bank + charges kept = dues collected + convenience fees, to the paisa.** Repeatable as an API test: `apps/api/test/phase3-exit.test.ts`. No bugs found. Still to do by hand: the same month on staging with the school's real data, and `razorpay.sandbox.test.ts` plus one Checkout UPI payment with the school's Razorpay test keys (`RAZORPAY_TEST_KEY_ID` / `RAZORPAY_TEST_KEY_SECRET`). Carried: Cashfree and PhonePe PG adapters (deferred by the product owner), receipt PDF (printable receipt page, print-to-PDF, so far).

## Phase 4 — Exams & Report Cards (week 13–16)

📦

- `exams`: types, schedule, grade scales, weightage, co-scholastic (slice 1: exams per year and class date sheets; slice 2: marks entry grid with AB / ML / EX, half marks setting, paste from Excel; slice 3: submit → class teacher check → principal lock; slice 4: grade scales and pass rule; slice 5: results of weighted exams with best of N, result sheet per section; slice 6: publish / unpublish per class, parent Results card behind `exams.parent_results`)
- Marks entry grid (paste from Excel), lock/approve, publish toggle (exams slice 10: paper parts with marks per part)
- Report card PDF templates (school-branded), bulk print (exams slice 7 done: pdfkit, ADR-024; school chooses attendance / remarks / rank / signature; slice 8: co-scholastic areas and grades), hall tickets (slice 9 done: two to a page, photo, instructions, signature; parent download behind a flag)
- Parent result view (after publish)
- `timetable` v1 (grid, clash detection) _(can slide into Phase 5)_ (slice 1 done: bell schedules per class group with day plans; slice 2 done: weekly grid per section with combined / split periods and clash checks; slice 3 done: whole-school versions with their own bells, drafted and published from a date, ended ones kept as they were; slice 4 done: teacher timetable and Today's classes tile; slice 5 done: substitutes for away teachers; rules `timetable.md §13`)
  ✅ Exit: one class's term results entered, approved, published and printed as PDFs.

> **Exit check 2026-12-06: passed in the API run; checking the printed cards in a browser is still to do by hand.** Class 8-A with 10 children and four subjects, each with its own teacher (the class teacher also teaches English). Term 1 = Unit Test 1 (out of 20, 20 %) + Half-yearly (out of 80, 80 %), with Half-yearly Science split into Theory 56 + Practical 24, one child AB for a unit test paper and one on ML. Each subject teacher saw only their own sheets, entered both exams and submitted (a forgotten child blocked submitting). The class teacher sent the Maths sheet back ("Chirag's paper is 20, not 2"), the teacher fixed and resubmitted it, and the class teacher checked all 8 sheets. Subject teachers couldn't check and the office couldn't lock; the principal locked all 8 and locked marks refused changes. **The result sheet matched a hand calculation for all 10 children** (subject % = UT + HY marks; pass, compartment on 1 and on 2 subjects, fail on 4, and the ML child's Maths re-spread over the Half-yearly alone, giving 69.73 % overall). The class teacher wrote remarks and co-scholastic grades for everyone. The office couldn't publish; the principal published and the one parent with the app was told and saw 87.75 % A2 Pass. After publishing, remarks and unlocking were refused. The office printed the section's report cards (10 pages, each with name, remark, co-scholastic table and rank 1–10 of 10), the class teacher printed one child's card, a subject teacher couldn't print, and the parent downloaded their own child's card but not another child's (404). Every step was audited in order. Repeatable as an API test: `apps/api/test/phase4-exit.test.ts`. No bugs found. Carried: `timetable` v1 (started after the exit check, slice 1 bell schedules), report card layout per board and bilingual cards (PRD §12 Q4, `exams.md §13` still open).

## Phase 5 — Learning & Communication+ (week 17–20)

📦

- `library` digital resources v1 (upload, class/section/subject assignment, student access, PDF preview) (library slice 1 done: files and https links for the whole school, classes or sections, draft / publish / archive, parent Library card, view only; rules `library.md §13`) + `homework` (assign, submit, review) (homework slice 1 done: set / change / remove per section and subject, parents told and see a Homework card; slice 2 done: parents hand in an answer and photos / PDFs, Late after the due date, staff hand-in list; slice 3 done: review with a mark and remark, send back to redo, close / reopen, teacher attachments; rules `homework.md §13`) linked to library resources (homework slice 4 done: link up to 5 published library items, parents open them from the homework, view only kept); daily class diary (diary slice 1 done: a page per section and day with classwork, reminders and remarks, class teacher publishes and parents are told once, corrections keep the earlier wording, homework set that day on the page; rules `diary.md §13`; slice 2 done: class teacher asks parents to tap Seen, Seen per child with the page version, Seen by n of m)
- `communication` v2: SMS/WhatsApp broadcast, templates, delivery log, emergency alert, PTM booking (slice 3 done: SMS with the school's DLT templates and email to parents on the school's own accounts, primary or all guardians, per-child slots, preview, delivery log with send failed again, flag `communication.messages`; rules `communication.md §13` (12)–(18); slice 4 done: messages on EakPustak's account on a per-school plan, billed per SMS part / email or prepaid credit packs recorded by the operator, credits held and settled per message, cost in the preview; slice 5 done: monthly GST invoice for billed messages, own messaging SAC; slice 6 done: SMS delivery reports through the gateway's signed callback, Delivered / Not delivered in the log; next: WhatsApp, emergency alert, PTM)
- `leave` (staff + student leave workflow), substitution (leave slice 1 done: school leave types with days a year, staff ask for full / half days on school days, principal approves / declines, days beyond the balance without pay, balances; rules `leave.md §13`; slice 2 done: periods to cover from the timetable, Who's away by month and day; substitution done as timetable slice 5; student leave is attendance P1 slice 1)
- `timetable` v2 (substitutions); teacher daily teaching diary and syllabus progress
- Notification preferences, push (PWA)
  ✅ Exit: homework loop works end-to-end; SMS/WhatsApp delivery reports visible; leave approvals flow.

> **Exit check 2026-12-11: passed in the API run; a real provider's delivery reports through a relay are still to check by hand.** Class 6-A with four children, two of their mothers on the parent app. **Homework:** Meena (Maths, 6-A) couldn't set English; she set Maths and both parents were told and saw it, and the other family got a 404 on Asha's. Asha's mother handed in an answer and a photo, on time and then final. Meena saw 1 handed in and 3 not yet, while Gopal (6-B) couldn't see the list. Meena sent it back ("Show how you got Q2"). The mother was told, saw the note, redid it and handed it in again. Meena marked it Well done with a remark, the mother was told and saw it, and closing the homework stopped Bilal's late hand-in. The audit trail has the send-back and the review, but no remark or note text. **SMS:** the office entered a DLT template and sent a holiday SMS to 6-A on the school's own gateway. One number was refused (3 sent, 1 failed); **Send failed again** sent it. Every SMS carried a `ref` and a signed callback. The provider reported 3 delivered and 1 not delivered ("Number not reachable"), and the log and list showed 3 delivered and 1 not delivered, with that one still counted as sent. Teachers couldn't see the log. **Leave:** Meena asked for a Monday off as casual leave and the principal was told. Her Monday period showed as to be covered. Neither the office nor Meena could approve; the principal approved, Meena was told and her balance took 1 day, and Who's away showed her as approved. The cover board showed 1 period open. Gopal was busy then, so he wasn't suggested and was refused; Kavya was free and suggested. A teacher couldn't assign cover; the office assigned Kavya, who was told and saw it on Today's classes, and the board showed it covered. Audit order: create, approve, cover assigned. Repeatable as an API test: `apps/api/test/phase5-exit.test.ts`. No bugs found. Carried: WhatsApp, emergency alert, PTM booking (communication v2), email delivery reports, teacher daily teaching diary and syllabus progress, notification preferences and push (PWA).

## Phase 6 — Admissions & Certificates (week 21–23)

📦

- `admissions` pipeline (enquiry → admitted), public form, seat matrix, convert-to-student (rules decided 2026-12-11 in `admissions.md §13`; slice 1 done: office register of enquiries and applications per year and class, stages with notes and counts; slice 2 done: seats per class with the principal's override, test stage per class; slice 3 done: admit as student (next year's children admitted now); slice 4 done: public online form with SMS code and consent; slice 5 done: erasure a year after the year ends, old form codes deleted; slice 6 done: form fee per class taken at the counter with a fees receipt (admission fee stays with fees' first-installment rule); slice 7 done: form fee paid on the online form (pay to send, office fallback without a gateway))
- `certificates` (Bonafide/TC/Character, QR verify, approval; rules decided 2026-12-12 in `certificates.md §13`; slice 1 done: Bonafide and Character certificates, office asks, principal issues, A4 print with QR, public verify page; slice 2 done: Transfer Certificate in the board format, dues by the leaving date block it unless the principal gives a reason, issuing marks the student Left, duplicate copies; slice 3 done: Fee certificate by financial or academic year, by head with tuition apart); RTE/scholarship tracking (rules decided 2026-12-12 in `rte.md §13`; slice 1 done: RTE register with the RTE concession on covered heads per year; slice 2 done: RTE seats per class in admissions, admitting marks the student RTE; slice 3 done: reimbursement claims with the state's rate and part payments; slice 4 done: scholarship schemes and each student's scholarship from applied to received) and configurable board/grade settings
- Admission fee hook to `fees` (done: the class's one-time Admission fee is charged in the new student's first installment, `admissions.md §13` (31)). Board and grade settings: done (the school's board in Settings, grade scales with presets in exams, TC in the board format).
  ✅ Exit: new session admissions run fully inside USMS.

> **Exit check 2026-12-12: passed in the API run; a browser click-through of the online form, the RTE claim and the scholarship screens is still to do by hand.** Class 1 this year with 2 seats, 1 of them an RTE seat, a ₹500 form fee, RTE covering tuition and the state's rate at ₹12,000. Aarav's mother applied on the online form with a mobile code (Applied, Online form) and paid the form fee at the office (a numbered fees receipt). The office recorded Bina on an RTE seat with the state's allotment number and Chetan as a walk-in. Aarav took the general seat and Bina the RTE seat; Chetan's offer was refused ("All 1 general seats are taken") and he was waitlisted. Both were admitted into 1-A from their applications; Bina went on the RTE register with her allotment number and an RTE concession the principal approved. Raising Term 1: **Aarav owed ₹5,000 admission + ₹9,000 tuition, Bina only the ₹5,000 admission fee.** Aarav's mother paid ₹14,000 by UPI at the counter, leaving nothing. The office asked for his Bonafide certificate, the office couldn't issue it, the principal did, and the public verify page showed it. The office started a reimbursement claim that listed Bina alone at ₹12,000 and marked it sent. Audited throughout. Repeatable as an API test: `apps/api/test/phase6-exit.test.ts`. Bugs found and fixed (in the tests, not the app): the shared test reset didn't clear admission rows, and the Phase 4 exit test counted audit entries from earlier files. Carried: parents' scholarship card, RTE reimbursement reminders, online form fee on staging with a real gateway.

## Phase 7 — Campus services (week 24–30, modular, pick as needed)

Each is independent — build in the order the school needs.

- `library` physical circulation (catalog, copies, issue/return/fines) · `transport` · `hostel` · `inventory` · `health` · `visitors`
- `transport` rules decided 2026-12-12 (`docs/modules/transport.md §13`: fare per stop, per route or flat as the school's choice; whole months; parents see route, stop, times, vehicle and attendant; new Transport in-charge role). Slice 1 done (routes with stops and times, vehicles, fare rule and fares). Riders rules decided 2026-12-13 (`transport.md §13` (5)–(9): full vehicle blocks with the principal's override, start / end months charged in full and changes from the next month, one stop both ways). Slice 2 done (riders per year: add / change / stop, seats). Fee rules decided 2026-12-13 (`transport.md §13` (10)–(14): with each installment, late starts on the next installment, fines and concessions as usual). Slice 3 done (transport fees through the fees transport head). Slice 4 done (parent School bus card). Transport module complete.
- `visitors` rules decided 2026-12-13 (`docs/modules/visitors.md §13`: new Gate security role, name / mobile / purpose / whom / photo and only the last 4 of an ID, children leave with an authorised list + office approval, details erased after a year). Slice 1 done (gate register: check in with photo, check out, day register). Pickup and gate pass rules decided 2026-12-13 (`visitors.md §13` (5)–(8): office keeps the list with guardians automatic, every pass approved by office or principal, unlisted people entered by the gate, attendance unchanged). Slice 2 done (pickup lists). Slice 3 done (gate passes approved by the office, parents told, Left early on the attendance register). Slice 4 done (visitors' details erased a year after the visit). Visitors module complete.
- `health` rules decided 2026-12-14 (`docs/modules/health.md §13`: new School nurse role and the principal see the whole record, office and teachers an alert line + emergency steps, every full view logged; parents see and suggest changes; sick-room visits tell parents when ticked and always when sent home; encrypted, erased 3 years after the child leaves). Slice 1 done (sealed health profile, alerts page and profile panel). Slice 2 done (parents' Health card and suggested changes the nurse accepts or declines, flag `health.parent_view`). Slice 3 done (sick-room register, parents told when ticked or sent home / hospital). Slice 4 done (daily erasure 3 years after leaving). Slice 5 done (vaccinations and check-ups). Health module complete.
- `library-books` (physical circulation, its own module apart from the digital `library`) rules decided 2026-12-14 (`docs/modules/library-books.md §13`: students and staff borrow with school-set limits per borrower type, new Librarian role; per-day late fine raised as a fees due, librarian waives, staff never fined; lost / damaged copies charged at their price as a fees due, principal waives). Slice 1 done (catalogue: books and copies with accession numbers, withdraw / put back, search). Slice 2 done (loan rules, issue desk, returns, renewals, overdue list). Slices 3–5 done (late fines ₹1 a day capped at the price as fees dues with waivers; lost / damaged copies charged at their price, principal waives; parent card, weekly overdue reminders, accession register import). Module complete.
- `hostel` rules decided 2026-12-14 (`docs/modules/hostel.md §13`: blocks → rooms → beds given per student per year like transport riders, monthly fee per room type raised with installments through a fees _Charged by Hostel_ head, new Warden role, night roll-call per block with absentees flagged to the principal and parents, outings asked by parents or entered by the warden and approved by the warden, handed over at the gate to the pickup list, late returns flagged; mess out of scope). Slices 1–4 done. Module complete.
- `inventory` slices 1–3 done (`docs/modules/inventory.md`: store items, stock in with bill and price, issue to staff or a room, low stock alerts; counts with write-offs the principal approves; asset register with tags, custodian, condition and disposals the principal approves; new Store keeper role). Rules decided 2026-12-18 (`inventory.md §13`). Module complete.
  ✅ Exit per module: module-doc complete, toggle contract test green, one real workflow demo.

> **Exit check 2026-12-18: passed in the API run (`apps/api/test/phase7-exit.test.ts`); a browser click-through of the campus screens is still to do by hand.** Class 7-A with Asha, a day scholar, and Bilal, a boarder. **Transport:** the in-charge set up the North route, the principal its fare, the office put Asha on it; her mother's School bus card showed the route and stop. **Hostel:** the warden gave Bilal a bed and the accountant the room fee; raising Term 1 charged Asha four months of fare and Bilal four months of hostel fee. **Library books:** Asha's book came back three days late; her mother's card showed the ₹3 fine, which went on her fees at return. **Hostel nights:** Bilal missing at roll-call told the principal and his father once, even when saved again; the warden let him out with his father, the gate handed him over and noted him back. **Health:** the nurse kept Asha's record, the office saw only the alert line; sent home with a fever, her mother was told. **Visitors:** the gate logged a visitor in and out; Asha's pass with her mother needed the office (the gate got 403), her mother was told, the register showed Left early. **Inventory:** chalk in, out to the staff room (low stock), counted two short: the store keeper got 403 approving, the principal wrote it off; a broken projector was disposed of only by the principal. Each of the six modules answered 403 `MODULE_DISABLED` when off and worked again when on; each step is on the audit trail. Module docs are complete and every module's toggle contract test is green.

## Phase 8 — People & Money back-office (week 28–34)

- `payroll`, `expenses`, staff attendance, service records
- `payroll` rules decided 2026-12-18 (`docs/modules/payroll.md §13`: school pay heads (fixed or % of Basic) and salary templates per kind of post, overridable per person; PF / ESI from school-set rates and ceilings, PT from a state slab the school enters, TDS typed; only leave without pay cuts pay, a day = gross ÷ days in the month; accountant prepares, principal approves and locks, bank transfer CSV or cash / cheque, payslip PDFs). Slice 1 done (pay heads with Basic always there, salary templates, each person's salary from a month with history; % of Basic rounded to the rupee). Slice 2 done (PF / ESI / PT settings: PF on chosen earning heads up to a ceiling, ESI on gross up to a limit rounded up, PT slabs the school types; per-person opt-outs; choices `payroll.md §13` (7)–(10)). Slice 3 done (monthly run: prepare from salaries + leave without pay (leave `unpaidLeaveHalves`), TDS / month PT typed, principal approves and locks, staff told, payslip PDFs and My payslips, reopen with reason; choices (11)–(15)). Slice 4 done (bank accounts sealed with last 4 shown, bank file CSV audited, mark paid by bank / cheque / cash, month Paid; choices (16)–(19)). Payroll module complete.
- `expenses` rules decided 2026-12-18 (`docs/modules/expenses.md §13`: accountant records with bill, category and mode; at or below the principal's limit counts at once, above waits for approval; cancel with reason, never delete). Slice 1 done (categories with starters, limit, numbered vouchers with bills, approve / decline, cancel, totals by category, CSV; public API `countedExpenses`). Module complete. Phase 8 rules for expenses, staff attendance, service book and income vs expense decided 2026-12-18 (see each module doc).
- `staff-attendance` rules decided 2026-12-18 (`docs/modules/staff-attendance.md §13`: office marks present / absent / half day / late, approved leave fills in, no pay effect). Slice 1 done (`sta_marks`, day register with Rest present, corrections audited, month per person with leave and not marked, CSV; `optionalWith: ['leave']`). Module complete.
- `service-book` rules decided 2026-12-18 (`docs/modules/service-book.md §13`: full book, principal + office write, staff read own, disciplinary principal only). Slice 1 done (`sb_entries` struck out never deleted, joining / relieving from staff `staffServiceFacts`, salary changes from payroll `salaryChanges` (`optionalWith: ['payroll']`), My service book). Module complete.
- `reports` rules decided 2026-12-18 (`docs/modules/reports.md §13`: cash basis by month, income = fee receipts less cancellations on their day, expense = counted expenses + approved payroll net + school PF / ESI, month and year views, CSV, saved reports, no emails yet). Slice 1 done (income vs expense from fees `feeMoneyByDay`, expenses `countedExpenses`, payroll `payrollCosts`, all `optionalWith`; financial-year view; fee credit refunds as cash out; personal saved reports `rep_saved`).
- `reports` v2 (scheduled, saved), analytics dashboards (saved reports done in reports slice 1; emailed schedules and analytics dashboards carried)
  ✅ Exit: month-end payroll run + payslips; income-vs-expense view.

> **Exit check 2026-12-18: passed in the API run; a browser click-through is still to do by hand.** This month, Class 5-A's Asha and Bilal owed Term 1 (₹15,000 each). Asha paid ₹10,000 cash and later ₹2,000, which the principal cancelled ("entered twice"). Bilal paid ₹16,000 by UPI, and his extra ₹1,000 was asked for, approved and refunded in cash. The accountant recorded electricity (₹4,000, counted at once with its bill). A ₹12,000 repair waited until the principal approved it (the accountant couldn't). ₹500 of stationery was cancelled with a reason. The office marked the staff register; Meena was late and the month showed 1 late. Next month Meena (₹30,000 Basic + 10 % HRA) took three days of casual leave with one day left, so two were without pay; Ravi is on ₹20,000; PF is 12 % up to ₹15,000 on Basic. The accountant prepared the month: Meena's earnings were cut for the two days and PF was ₹1,800 each side. The principal couldn't prepare it, and until approval the report counted no salary. The accountant couldn't approve; the principal approved. Meena was told, saw her month under My payslips and downloaded her PDF, and the accountant printed everyone's payslips. Meena was paid by bank with a UTR and Ravi in cash, and the month showed Paid. **Income vs expense for the two months matched a hand count to the paisa:** this month income ₹26,000 (₹28,000 received less ₹2,000 cancelled), expense ₹17,000 (repairs ₹12,000, electricity ₹4,000 and the ₹1,000 refund), surplus ₹9,000; next month salaries (net pay) plus ₹3,600 of the school's PF. The fee side agreed with the fees collection report. A saved report reopened with its months, and the office couldn't see the report. Meena's service book showed Joined, the principal's award and her salary from payroll. Every step was audited in order, and expenses, staff attendance, service book, reports and payroll each switch off cleanly. Repeatable as an API test: `apps/api/test/phase8-exit.test.ts`. No bugs found. Carried: emailed / scheduled reports and analytics dashboards (reports v2), staff self check-in, service book printing, credit notes and grace periods in billing.

## Phase 9 — Hardening & Launch (parallel from Phase 3, formal in 2 weeks)

- Platform console (ADR-025): slice 1 done 2026-12-06 (operators with password + optional authenticator, schools list with counts, add / rename / suspend / reactivate, operator activity). Platform billing (ADR-026): slice 1 done 2026-12-07 (catalogue of packages / add-ons per student per year before GST, each school's plan with its own prices, free modules, billing start and count date). Slice 2 done 2026-12-07 (EakPustak's invoice details with GST rate / SAC set in the console, bill-to with GST state and GSTIN per plan; invoice rules decided in ADR-026 (5)–(8)). Slice 3 done 2026-12-07 (count and GST invoice on the count date, printable tax invoice, append-only invoices kept after purge). Slice 4 done 2026-12-07 (payments by hand: bank / UPI / cheque, TDS, part payments never more than owed, cheques count when cleared, void with reason). Slice 5 done 2026-12-19 (30 days' grace, then paid modules are view only; attendance, health, visitors and hostel never are; operator can give more time; an unpaid messaging invoice stops billed messages; rules ADR-026 (13)–(17)). Next: credit notes (deferred by the product owner 2026-12-07). Later: adding and resetting operators in the console (the CLI `pnpm platform:operator` for now). Decided 2026-12-19 (ADR-025): the operators' authenticator stays optional and there are no support sessions into a school's data.
- Privacy notice, consent register, data copies and erasure done 2026-12-19 (`modules/privacy.md`; what else to erase is open for the lawyer).
- School colours set in the console and more themes done 2026-12-19 (ADR-028).
- The school's logo on every document done 2026-12-19 (`core-settings.md`).
- Softer Light theme with a background per school, set in the console, done 2026-12-19 (ADR-029).
- Parent app languages slice 1 done 2026-12-19 (`I18N.md`: console switch per school, language picker, parent home in Hindi and Odia as drafts). Slice 2 done the same day (paying online, handing in homework, outing form, menus). Slice 3 (Events and Notices pages; receipts stay English as the school's record) and slice 4 (parent sign-in page with a language choice, 2026-12-23) done. Slice 5 (errors from the server parents can meet, shown in their language, 2026-12-23) done. Slice 6 (notifications to parents and the locked-phone line in their language, 2026-12-23) done.
- Alerts on unusual activity done 2026-12-19 (`SECURITY.md §7a`). Decided the same day: operators' authenticator stays optional, no support access to school data, parent app in English, Hindi and Odia with languages switched on per school in the console.
- Issues #34–#42 from the first users done 2026-12-19 (attendance rights, substitutes, date sheet publishing and closed days, exams in Events, diary notes, timetable layout, Study material; `CHANGELOG.md`).
- Two-step sign-in for school staff done 2026-12-19 (ADR-027: needed for Super Admin, Principal, Accountant after 14 days; recovery codes; lost-phone resets).
- Android app (ADR-030): backend step 1 done 2026-12-19 (school by code, app sign-in, version check; `mobile-api.md`). Web code step done the same day (address, sign-in and files in one place each; the website unchanged). Capacitor project written the same day (school code / QR, secure storage, files, print, Back, version check, GitHub test build; `android-architecture.md`); still to try on real phones, with payments. Push notifications written 2026-12-19 (neutral texts through Firebase, stop with the sign-in; `modules/core-notifications.md §10`); a Firebase project and a real phone still needed. Account deletion done the same day (`/delete-account`, parents, after a fresh sign-in; `modules/core-auth.md §6`). Security review done by reading the same day, six findings fixed (`mobile-security.md`); the checks on real phones are still to do. Release workflow written the same day (`android-release.md`, `google-play-checklist.md`, `mobile-deployment.md`), not run yet: it needs the upload key, the GitHub environment and the Play account. Payments open in the phone's browser since 2026-12-19 (ADR-031); a test payment per gateway on a real phone is still to do.
- Security review (ASVS L2 checklist), pen-test, rate limits; consent register, privacy request handling and sensitive-access logs
- Backup, restore-drill and load-test scripts, default API rate limit and easy-password check done 2026-12-19; launch checklist in `GO-LIVE.md`. Still to run on the server: the drill and the load test.
- Backups + **restore drill**, monitoring/alerts, load test to 500 concurrent
- Accessibility audit, i18n pass (Hindi/Odia), training videos + in-app tours
- DPDP checklist & consent records, privacy notice, data-retention policy
- Pilot with 1–2 classes → full rollout
  ✅ Exit: go-live checklist signed.

## Phase 10+ — Backlog (see `FEATURES.md`)

Question bank/paper builder and competency assessments; parent complaint tracking; pickup authorisation/gate verification; government export packs; scholarship workflows; purchase approvals/assets/budgets; helpdesk, gallery, alumni, physical library, transport/hostel, GPS, AI-assisted drafts, biometric/RFID (privacy review first), multi-campus and website CMS.

## Scope control for a two-developer team

- Do not implement every P1 feature before the first pilot. Deliver the release-critical path above, then select the next slice from pilot feedback.
- Keep each feature behind its module/sub-feature flag and ship one vertical slice at a time.
- Developer ownership should be by module/vertical slice, not both developers editing shared schema, navigation, permissions or global components simultaneously.
- One developer owns a migration at a time; agree API/Zod contracts before parallel frontend/backend work.
- AI, face recognition, generic workflow builders and native apps are explicitly excluded from the first pilot.

---

## Timeline view (target)

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  title USMS roadmap (targets)
  section Core
  P0 Foundation          :p0, 2026-11-23, 14d
  P1 Setup & Students    :p1, after p0, 21d
  section Daily ops
  P2 Attendance & Notices:p2, after p1, 21d
  P3 Fees & Payments     :crit, p3, after p2, 28d
  section Academics
  P4 Exams & Reports     :p4, after p3, 28d
  P5 Learning & Comms+   :p5, after p4, 28d
  section Growth
  P6 Admissions & Certs  :p6, after p5, 21d
  P7 Campus services     :p7, after p6, 49d
  P8 Payroll & Reports   :p8, after p7, 42d
  P9 Hardening & Launch  :p9, after p8, 14d
```

> If the school needs fees before attendance, **swap P2 and P3** — modules are independent by design.

---

## Daily cadence ("update every day")

| When                    | What                                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| Morning                 | Pick 1 slice (≤ 1 day): _one screen + one endpoint + one test_. Write/refresh the module doc stub first. |
| Work                    | Branch `feat/<module>-<slice>`; flag-gate anything half-done (`<module>.<feature>` flag default off).    |
| Before merge            | `pnpm check` (lint + types + tests + boundaries); PR template ticks DoD.                                 |
| Merge → `main`          | Auto-deploy to **staging**.                                                                              |
| Afternoon               | Smoke test; flip flag on staging; screenshot/GIF in PR.                                                  |
| Evening (outside 7–15h) | Release to **production** if green; update `CHANGELOG.md`.                                               |
| Friday                  | Retro: what slipped, what to cut, update `PHASES.md`.                                                    |

## Definition of Done (per slice)

- [ ] Meets acceptance criteria in module doc
- [ ] Types + Zod schemas shared; OpenAPI updated
- [ ] Permissions defined & enforced; audit hook on writes
- [ ] Toggle contract test passes (enabled/disabled)
- [ ] Unit + integration tests; a11y check on new UI
- [ ] Empty / loading / error states designed
- [ ] Mobile layout checked (360 px)
- [ ] Migration is additive & reversible
- [ ] Docs + CHANGELOG updated
- [ ] Behind a flag if not fully complete

## Feature-flag lifecycle

`off (dev)` → `on for Super Admin (staging)` → `on for pilot roles` → `on for all` → **remove flag in next release** (no permanent dead flags).
