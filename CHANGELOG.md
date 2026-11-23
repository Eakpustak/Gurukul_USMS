# Changelog

All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com), versioning: [SemVer](https://semver.org).

## [Unreleased] — Phase 1: School setup & Students

### Added

- **Parent sign-in chosen per school**: Settings → **Parent sign-in** (Super Admin, `auth:sign-in:manage`) picks any mix of **mobile + code**, **email + code** and **email + password** (default mobile + code). The sign-in page's Parent tab offers exactly those (`GET /auth/methods`). Turning the parent app on uses the guardian's mobile and email; with email + password the office gets a one-time password to hand over (shown once; parents choose their own at first sign-in) and can issue a new one. Email-only schools need a guardian email first. Codes are valid only on the channel they were sent to; email codes go through `EMAIL_DRIVER` (same choices as `SMS_DRIVER`). Parents can't use a password where the school doesn't allow it; staff are unaffected. Guardian email edits move the login. API `GET|PUT /settings/sign-in`, `POST /students/guardians/:guardianId/access/password`; `POST /auth/otp/request|verify` take `{ phone }` or `{ email }`. Migration `parent_sign_in_methods`.
- **Parent app, slice 1** (Phase 2 parent portal): office staff turn the **Parent app** on or off per guardian on the student profile (`students:guardian:access`); this creates a phone-only login with the Parent role (no password), refuses a number another login already uses, follows later phone/name edits (a new number ends old sessions), and turning it off signs them out everywhere. Parents choose **Parent** on the sign-in page, enter their mobile and a 6-digit code: 5-minute TTL, 3 tries, single use, at most 3 codes per number per 15 minutes, the same answer for any number (no enumeration), code stored only as an HMAC. They land on **My children** (`/family`: child switcher and child card) and can't reach any other student data. Codes are sent by `SMS_DRIVER` (`console` in dev, `memory` in tests, `none` in production until an SMS provider is chosen, PRD §12 Q6). API `POST /auth/otp/request|verify`, `POST /students/guardians/:guardianId/access[/revoke]`, `GET /students/my-children`; permission `students:child:read` (Parent role, own-children); error code `SERVICE_UNAVAILABLE`. Public APIs `core.auth.accounts.createPhoneLogin|enablePhoneLogin|changeLoginPhone|statuses`, `core.rbac.grantPortalRole`. Migration `parent_otp`.
- **Notices** (Phase 2, `communication` slice 1, off by default): the office or principal writes a notice for **all staff** or **chosen roles**, saves it as a draft or publishes it, pins it and sets a last day shown. Recipients find it under Notices → **For you** (pinned first, unread marked) and get a bell notification; opening it records a read receipt and clears that notification. Managers see **read x of y** and who hasn't read it (today's audience). Text and audience lock once published, so receipts always refer to what was read; archive keeps the receipts, only drafts delete. Audit records settings and field names, never title or body. API `GET|POST /notices`, `GET /notices/manage`, `GET /notices/audiences`, `GET|PATCH|DELETE /notices/:id`, `POST /notices/:id/publish|archive|read`; permissions `communication:notice:read|manage`; event `communication.notice.published`; SSE `communication.changed`; shortcut `g n`. New public APIs `core.rbac.usersHolding`/`staffRoles`, `core.notifications.markReadByKey`. Migration `communication_notices`. Parent/class audiences, attachments and acknowledgements come later. Docs: `docs/modules/communication.md`.
- **Notifications** (`core.notifications`, locked core, slice 1): a personal inbox per user with live updates. Modules call `notify(tx, …)` inside their own transaction, so a notification exists only if the change commits. Postgres `NOTIFY` tells every API instance after commit, and each pushes the SSE event `notification` to the recipients' own tabs. De-duplicated per user by key. In-app links only. RLS per school. API `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all` (own inbox only). The bell now has **For you** (everyone, unread count) and **Activity** (the audit feed, for people who can read the audit log). First producer: correction requests notify every reviewer (field names only, never values), and approve/reject/withdraw notify the requester. New public API `core.rbac.usersWithPermission`. Migration `core_notifications`. Email/SMS/WhatsApp wait on a provider (PRD §12 Q6) and guardian consent. Docs: `docs/modules/core-notifications.md`.
- **Attendance** (Phase 2, slice 1; module `attendance`, off by default): daily class-wise attendance for school days (calendar-aware: weekly offs, holidays, future dates refused). Five statuses: present, absent, late, half-day, leave. Mobile-first sheet with **All present**, per-student status chips, optional notes and a sticky save bar; the day view shows which sections are marked. Teachers mark their own sections today. Past days need `attendance:session:amend` (office staff, principal) and a reason; every save is audited by student id only (no names or note text). Event `attendance.marked` (absent ids) for parent alerts later. API `GET /attendance/day`, `GET|PUT /attendance/sections/:sectionId/:date`; permissions `attendance:session:read|mark|amend`. Shortcut `g t`. Public APIs: `students.sectionRoster`/`rosterCounts`, `core.settings.academicYearOn`. Migration `attendance`. Docs: `docs/modules/attendance.md`.
- **Many schools, one deployment** (ADR-020, supersedes ADR-006): platform table `schools` (slug, name, active/suspended). Every school table gets `school_id` with Postgres row-level security, and request code runs as role `usms_app` scoped to the request's school. Existing data moves into a `default` school. Unique keys are per school: admission no., APAAR, PEN, employee code, subject code/name, year label, current year, role key, import idempotency key, number series. Module toggles, flags, system roles and the school profile are per school. Access tokens carry the school (`sch`). Sign-in picks the school from `X-School`, then the subdomain of `BASE_DOMAIN`, then `DEFAULT_SCHOOL` (new config, default `default`). Outbox events run in their school. Signed file links and SSE are school-bound. `usms_app` can't update/delete audit rows. New `test/tenancy.test.ts` covers API and database isolation, same-tick query batching, and a schema contract that every table has `school_id` + RLS. Migration `school_tenancy`.
- `core.settings` (locked core module): school profile and academic years. API `GET|PATCH /settings/school`, `GET|POST /academic-years`, `PATCH /academic-years/:id`, `POST /academic-years/:id/current`; permissions `settings:profile:read|manage`, `settings:year:read|manage`; every write audited; outbox events `settings.profile.updated`, `settings.year.current_changed`; SSE `settings.changed`.
- Migration `core_settings`: `school_profile` (single row), `academic_years` with one-current partial unique index and date check.
- Bootstrap returns the school name from the profile and the current academic year.
- Web: Settings page (`/settings`, `g s`) with academic years and school profile; dashboard nudge until a year is set; audit text and filters for settings changes.
- Docs: `docs/modules/core-settings.md`.
- `academics` module (on by default): classes per academic year with optional Science/Commerce/Arts streams, sections with optional seats, one-click **quick setup** (Nursery, LKG, UKG, Classes 1–12, streams in 11–12). API under `/api/v1/academics`; permissions `academics:class:read|manage`; audited writes; SSE `academics.changed`. Migration `academics_classes_sections` (unique per year with NULLS NOT DISTINCT). Web: Classes page grouped by stage with search. Docs: `docs/modules/academics.md`.
- **Subjects** (academics 0.2.0): school-wide subject catalog (code, name, scholastic/co-scholastic), class ↔ subject links with optional electives, and one-click **board starters** for CBSE, CISCE (ICSE/ISC) and State board, mapped by stage and stream. School profile gains `board` + `board_name`. Web: Subjects page (search, type filter, class counts) and a per-class subject picker. Migration `subjects_and_board`.
- **Flexible class setup** (academics 0.2.1): schools tick only the classes they run (any mix of pre-primary, 1–12, streams), each with its own number of sections; quick setup accepts per-class sections. Names like Play Group, KG, Sr. KG and Roman numerals (I–XII) sort into the right stage; a Stage picker places custom names.
- **Students** module (on by default): student register with guardians shared between siblings and current-year enrolment (section + roll no.). 3-step admission wizard (validated with the API's own schema, sibling suggestion by mobile, next admission no.), searchable/filterable student list (name, admission no., parent phone; class, section, status; paging) and a profile page (edit, change section, guardians, mark left/graduated, re-admit). Aadhaar stored as last 4 digits only; audit records field names, never personal values. Classes/sections with enrolled students can't be deleted. Migration `students`. Docs: `docs/modules/students.md`.
- **Data import** module (`data-tools`, on by default): import students from Excel (.xlsx) or CSV with a versioned template (drop-downs, text ID columns, your classes listed), common header aliases, a dry run with per-row outcomes, skip-or-report duplicates, a re-validated idempotent commit, a value-free error report and job history. Files are signature-checked; macros, old .xls and zip bombs are refused; row data is purged after commit/cancel/expiry. Row rules are shared with the admission wizard (students public API). Dependencies `exceljs` and `papaparse` (+ `uuid` override for GHSA-w5hq-g745-h8pq). Migration `data_jobs`. Docs: `docs/modules/data-tools.md`.
- **Year-end promotion**: academics rollover copies classes, sections, seat limits and subject links into next year (Classes → Copy to next year). Students → Promote moves one section at a time with suggestions (next class, same section letter, same stream; graduate after the top class), per-student overrides (promote, repeat class, left, graduated), optional roll renumbering, all-or-nothing commit, kept history and one audit entry.
- **Staff** module (on by default): staff register with search/filters and employee codes in the school's own pattern, class teacher per section (one per section), and **app access** — a login with chosen roles and a one-time temporary password (never Super Admin/portal roles). Leaving switches the login off. Core: `users.must_change_password`, `POST /me/password` (signs out other devices), first-sign-in "choose your password" screen, Change password in the account menu, `PASSWORD_CHANGE_REQUIRED` guard. Migrations `must_change_password`, `staff`. Docs: `docs/modules/staff.md`.
- **Security:** permission and module checks now run before request validation (`preValidation`), so unauthorised callers get 403/`MODULE_DISABLED` instead of validation details.
- **Correction requests**: teachers (own classes) and office staff ask for a change to a student or guardian detail, with a reason, who asked and optional proof; office staff and the principal approve (applies it through the normal edit) or reject with a note. Refused when the field changed since the request. Queue at Students → Corrections, history on the profile. Office keeps direct edits. Migration `student_corrections`; permissions `students:correction:create|review`.
- **School calendar** (`/calendar`, sidebar + `g c`): working week (weekly offs, 1st–5th Saturdays), terms, holidays (single day or range; types) and a year-at-a-glance grid, with school-day counts. "Add national holidays" adds only the fixed gazetted dates. Public `schoolDay` / `schoolDays` for attendance. Re-dating a year is refused while terms or holidays would fall outside it. Migration `school_calendar`. New permissions `settings:calendar:read|manage`.
- **New permissions reach existing roles**: on boot, system roles get the default grants of permissions added since the last boot, once (`rbac.role.defaults` in the audit log); grants an admin changed are left alone. Migration `role_default_grants`.
- **Phase 1 exit check**: checking and discarding an import are now audited (`data-tools.import.check` / `.cancel`, counts only). New `audit-trail` test covers every write route the other suites missed; `AUDIT_COVERAGE=<file>` lists every write and whether it audited.
- **Global search**: ⌘K finds students and staff by name, admission no., employee code or phone (`GET /search`). Modules plug in via `ctx.search`; only enabled modules are searched and each applies the caller's permissions, so teachers only find students in their own sections.
- **Staff import**: Staff → Import uses the same dry-run flow as students (template, row errors, duplicate employee codes, error report). `data-tools` no longer depends on `students`: entities register an import handler via `ctx.imports`.
- **Subject teachers**: staff can be assigned subjects per section (Teaches card on the profile; only subjects the class takes; one teacher per subject per section). Own-class access now covers the sections a teacher teaches, not only the one they lead. Migration `subject_teachers`.
- **`core.files`** (locked core): local storage driver (S3-compatible later), content sniffing (JPEG/PNG/WebP/PDF), size caps, SHA-256, virus-scan hook, 5-minute HMAC-signed links with `nosniff` + sandbox CSP, soft delete. `FILES_DIR` + Docker volume `files`. Migrations `core_files`, `student_photos_documents`.
- **Student photos and documents**: photo upload (resized and EXIF-stripped in the browser) on the profile and list thumbnails; documents (birth certificate, TC, marksheet…; no Aadhaar copies) for office staff only.
- **ID cards**: Students → ID cards prints a section's cards (85.6 × 54 mm, 10 per A4) with photo, details, validity and a QR of the admission no.; print or save as PDF from the browser. App chrome is hidden and colours forced to white when printing.
- **Own-class access for teachers**: the RBAC `own-class` scope is now enforced. Staff provides "sections this user is class teacher of" via a platform scope provider; students limits lists to them and returns 404 outside them (filters can't widen it; staff off or left → nothing). Teacher and Class Teacher roles get own-class student read on new installs. Students page shows "Your class"; new dashboard tile "Students".
- **Admission number formats** (Settings → Admission numbers): patterns with `{SEQ}`/`{SEQ:4}`, `{YYYY}`/`{YY}`, `{AY}` and your own text (e.g. `1`, `ADM-0001`, `ST-2026-0001`), optional yearly restart, "continue from" number, live preview. Blank admission no. takes the next one atomically; numbers already in use are skipped. Migration `number_series`.
- **Import moved under Students**: `/students/import` (Students → Import, ⌘K), no longer in the sidebar.
- Guard test: CI fails if a migration drops a hand-written index Prisma can't model (partial / NULLS NOT DISTINCT / expression).

## [Unreleased] — Phase 0: Foundation

### Changed

- **Brand:** company name is now **EakPustak** (app shown as _EakPustak Gurukul_) across UI, API title, docs and deploy defaults. New monochrome book mark and favicon.
- **Design language (ADR-019):** monochrome surfaces, hairline borders, one blue accent, Geist + Geist Mono; light and dark tuned for AA. Removed the diya gradient, aurora, glow and accent picker.
- **Login:** split layout with what the product does over a fading hairline grid, plain form, theme switch.
- **Shell:** sidebar collapses to a 60 px icon rail (`⌘B`), slimmer top bar with live status, theme toggle and account menu; mobile bottom tab bar (first four pages + More).
- **Dashboard:** "Jump to" tile with keyboard hints; bento grid without gaps.

### Added

- Activity center (bell) in the top bar: latest audit entries with a per-device unread dot, for users with `audit:log:read`.

### Added

- Monorepo: pnpm workspaces + Turborepo, strict TS 5.9, ESLint (flat) + Prettier, Husky + commitlint, `pnpm check`.
- `packages/shared` (Zod contracts, error codes, permission matrix), `packages/module-kit` (`defineModule`, dependency-graph logic), `packages/ui` (design system v0), `packages/api-client` (generated from OpenAPI).
- `apps/api`: Fastify 5 + Zod type provider, Zod-validated config, pino with PII redaction, RFC 9457 errors with request IDs, `/health` + `/ready`, OpenAPI 3.1 at `/api/docs`, module registry with boot-time sync, transactional outbox, SSE hub, `LISTEN/NOTIFY` registry invalidation.
- Core modules: `core.auth` (argon2id, 15-min JWT, rotating refresh cookie with reuse detection, lockout, CSRF Origin check), `core.rbac` (seeded system roles, per-request effective permissions), `core.audit` (append-only, DB-trigger enforced), `core.modules` (toggle API with dependency checks, flags, bootstrap).
- `demo` module ("Thought of the day") to exercise the toggle loop.
- Prisma 7 multi-file schema, first migrations, idempotent seed (modules, permissions, roles, first Super Admin).
- `apps/web`: React 19 + Vite 8 + Tailwind v4 + TanStack Router/Query. Login, dashboard bento, Modules, Roles (permission matrix), Audit log, ⌘K palette, `g x` shortcuts and `?` sheet, live module updates over SSE, dark/light/system theme, mobile drawer.
- `pnpm gen:module <key>` scaffolder; auto toggle-contract test for every non-locked module; `pnpm boundaries`.
- Docker: repo-root build context (ADR-009), nginx with CSP + API proxy; GitHub Actions CI (lint, typecheck, boundaries, tests on Postgres, OpenAPI drift, build, audit, image build).
- Deployment: `.github/workflows/deploy.yml` (push to `main` → CI → multi-arch images on GHCR → SSH deploy to OCI), `docker-compose.prod.yml` behind the server's nginx, `deploy/deploy.sh` (pre-deploy DB backup, health-gated, auto-rollback), `deploy/rollback.sh`. `ci.yml` is reusable and adds a gitleaks secrets scan. Guide: `docs/DEPLOY-OCI.md`.
- Module docs: `core-auth`, `core-rbac`, `core-audit`, `core-modules`, `demo`. ADR-015…018.

### Removed

- Stray duplicate `download` and `env.example` files (copies of `.gitignore` / `.env.example`).

## [0.0.0] — Documentation

### Added

- Full documentation set: PRD, FEATURES, MODULES, ARCHITECTURE, PHASES, DESIGN, DATABASE, API, RBAC, SECURITY, DEVOPS, CONTRIBUTING, DECISIONS.
- `CLAUDE.md` working agreement for AI-assisted development.

### Changed

- Renamed `download` → `.gitignore`, `env.example` → `.env.example` (matches README).

## [Unreleased] — USMS V2 documentation update

- Expanded data-tools requirements for CSV/XLSX imports, dry-run validation, duplicate detection, exports, job history and safe bulk actions.
- Promoted digital learning resources to P1 while keeping physical book circulation separate as P2.
- Added class/section/subject assignment, student access rules, PDF preview, publishing, expiry and homework integration.
- Added proposed API endpoints, RBAC permissions, data-model guidance, automation rules and acceptance criteria.
- Added `docs/USMS-V2-IMPLEMENTATION-SPEC.md`.

## [Unreleased] — V2 scope expansion

- Expanded parent and student portal, teacher productivity, daily diary and circular acknowledgement requirements.
- Added question bank, paper builder, competency/remedial learning and configurable board/grading requirements.
- Added cashbook, counter closing, settlement reconciliation, fee disputes and later procurement/asset controls.
- Added guardian pickup authorisation, gate-pass validation, consent/privacy request workflows and sensitive-access logging.
- Added India-specific configurable identifiers, RTE/scholarship tracking and versioned government export requirements.
- Updated RBAC, security, PRD, roadmap and implementation specification.
- Documentation only: no application features are implemented by this change.
