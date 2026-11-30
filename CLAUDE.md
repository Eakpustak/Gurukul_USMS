# CLAUDE.md — Working agreement for AI-assisted development

Project: **EakPustak Gurukul USMS** — modular school ERP. Read `docs/README.md` first; the docs are the source of truth.

## Ground rules

1. **One slice at a time** (one screen + one endpoint + tests). Don't scaffold whole modules unprompted.
2. **Respect module boundaries** (`docs/MODULES.md §5`): public API only, events for side effects, own tables, no deep imports.
3. **Every feature is a module** with a manifest, permissions, flags, and a toggle contract test. Unfinished work ships behind a flag (default off).
4. **Stack is fixed** (see `docs/ARCHITECTURE.md`): TS, Fastify+Zod, Prisma/Postgres, React+Vite+Tailwind v4, pg-boss. Propose an ADR before deviating.
5. **Money = integer paise.** Dates ISO. IDs UUIDv7.
6. **Security by default:** permission + scope on every route, audit on writes, no PII in logs, never store full Aadhaar.
7. **UI:** follow `docs/DESIGN.md` tokens, dark-first, mobile-first for portals, empty/loading/error states, a11y, honour reduced-motion. Original look — don't clone other products.
8. **Update docs in the same change** (module doc, API, DATABASE, CHANGELOG, ADR if needed).
9. **Tests with the change**; bug fix = failing test first.
10. If requirements are unclear, check `docs/PRD.md §12 Open questions` and ask — don't guess on money/privacy rules.

## Commands

`pnpm dev` · `pnpm check` · `pnpm boundaries` · `pnpm gen:module <key>` · `pnpm db:migrate:dev` · `pnpm openapi && pnpm gen:client` · `docker compose up --build`

## Current phase

**Phase 1 — School setup & Students** in progress (`docs/PHASES.md`).
Done: settings (profile, years), academics (classes, sections, subjects, rollover), students (register, guardians, admission, promotion), data-tools (student import), staff (register, class teachers, app access), own-class scoping for teachers, core.files + student photos/documents + ID cards, subject teachers, global search (⌘K), staff import.
Phase 1 exit check passed (2026-11-22); school calendar and correction requests done; guardian relationship verification waits for parent logins.
Multi-school tenancy (ADR-020) in place: every table has `school_id` + RLS; see `DATABASE.md §1` before adding tables.
Phase 2 in progress: attendance slice 1 done (daily class-wise, amend with reason); core.notifications slice 1 done (in-app inbox, `notify(tx, …)`, live after commit); communication slice 1 done (staff notices: all/roles, draft/publish/archive, read receipts); parent portal slice 1 done (office turns parent app on per guardian; parent sign-in chosen per school: mobile/email code via `SMS_DRIVER`/`EMAIL_DRIVER`, email + password; `/family` child switcher); parents see attendance (today + month) and absence alerts (flag `attendance.absence-alerts`). communication slice 2 done (notices to all parents or chosen classes/sections; parent home Notices card). Attendance P1 slice 1 done (leave requests: parent asks, class teacher/office decide, On leave on the register); P1 slice 2 done (monthly section register: % with leave excused, below-75 % flagged, CSV); P1 slice 3 done (teacher correction requests → office approves as an audited amendment); P1 slice 4 done (school month summary: % per section, below-75 % list). Teacher dashboard slice 1 done (Attendance today tile); slice 2 done (My class tile: class-teacher view, `GET /attendance/my-class`). events slice 1 done (school events for everyone/staff, month agenda with holidays, parent Coming up card); slice 2 done (chosen-class audiences, tell audience on save). Phase 2 exit check passed (2026-11-30; carried items in `PHASES.md`). Phase 3 in progress: fees slice 1 done (fee heads, class fee structures per year in paise; open money questions in `docs/modules/fees.md §13`). Attendance P1 slice 5 done (student year panel on the profile, `studentPanels` slot). Fee rules decided 2026-11-30 (`docs/modules/fees.md §13`: school-defined installment plan, late fine and concession rules as school settings, one receipt series per year, every payment mode with a gateway adapter). Fees slice 2 done (installments per year with due dates, quick setup, each head's charges per installment, class amount per installment). Fees slice 3 done (concessions: % or ₹ off each charge, approval and stacking as school settings, approve/decline/cancel, student fees after concessions). Fees slice 4 done (raise installment dues: fixed lines, append-only student ledger, profile Fees panel; joiner/leaver/admission-fee rules in `fees.md §13`). Fees slice 5 done (fee counter: every offline mode, yearly receipt series, oldest dues first, advance credit, cheque clearance, principal-only receipt cancel, printable receipt). Fees slice 6 done (day-end cashbook per collector: carry-forward cash, handovers/bank deposits, principal-approved differences, closed days lock the counter until reopened). Fees slice 7 done (late fines behind `fees.late_fine`: school rule, running on the counter, charged at payoff, principal waivers). Fees slice 8 done (parent Fees card behind `fees.parent_view`: to pay today, installments, late fines, receipts; concession amount only). Fees slice 9 done (collection report by day/mode/collector/class/head with cancellations on their own day, defaulters list with parent phone, CSV). Fees slice 10 done (in-app fee reminders by hand and daily, 7-day limit; platform daily scheduler ADR-022). Next: fees slice 11, online payments behind `fees.online_payments` (gateway adapter: Razorpay, Cashfree, PhonePe PG; sandbox first).
