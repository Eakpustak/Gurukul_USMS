# PRD — EakPustak Gurukul USMS

> **USMS** = Unified School Management System. Product Requirements Document.
> Status: **Draft v0.1** · Owner: EakPustak · Last updated: 2026-11-19

---

## 1. Vision

One calm, fast, good-looking place where a school runs itself — admissions to alumni — that **students and parents actually enjoy opening**, and that staff can learn in an afternoon.

**One-liner:** _Linear-grade UX for Indian school operations, built so every feature is a plug-in you can switch on or off._

## 2. Problem

| Today (typical school ERP)                               | What we do instead                                                    |
| -------------------------------------------------------- | --------------------------------------------------------------------- |
| Cluttered 2012-style UI, 40 menus, nobody likes using it | Clean, dark-first, keyboard-friendly, mobile-first UI                 |
| All-or-nothing: you pay/learn for modules you don't use  | **Every feature is a module** with an admin on/off switch             |
| Parents get info through WhatsApp groups + paper         | Parent app/PWA with fees, attendance, notices, results in one place   |
| Fee collection = registers + Excel                       | Fee structures, concessions, receipts, UPI/online pay, dues dashboard |
| Updates are rare and risky                               | Modular codebase, shipped in small slices **daily**                   |

## 3. Goals & non-goals

**Goals**

1. Cover the full school lifecycle (see §6) with a modular feature set.
2. Admin can enable/disable any module — and sub-features — from the Admin Panel without a deploy.
3. Ship small, safe updates every day (feature flags, expand/contract migrations, CI).
4. Original, Gen-Z-flavoured visual language (see `DESIGN.md`).
5. Multi-school SaaS: every school runs on one shared deployment, with data isolated per school (ADR-020).
6. India-first: academic year Apr–Mar, UDISE+/APAAR IDs, RTE, UPI, WhatsApp/SMS, Hindi/Odia/English.

**Non-goals (for now)**

- Full LMS / video classes (we do homework + study material only).
- Native iOS/Android apps (we ship an installable **PWA** first).
- Cloning another product's UI. We take _patterns_ (21st.dev-style components), not pixels.

## 4. Users & personas

| Persona                  | Needs                                                             | Primary surface       |
| ------------------------ | ----------------------------------------------------------------- | --------------------- |
| **Principal / Owner**    | School-wide health at a glance, approvals, reports                | Admin web (dashboard) |
| **Admin / Office staff** | Admissions, student records, certificates, notices                | Admin web             |
| **Accountant**           | Fee collection, dues, receipts, payroll, expenses                 | Admin web             |
| **Teacher**              | Attendance in <30 s, marks entry, homework, timetable             | Mobile-first web/PWA  |
| **Class teacher**        | Class view: attendance, results, parent contact                   | Mobile-first web/PWA  |
| **Parent / Guardian**    | Child's attendance, fees, notices, results, pay online            | **PWA (mobile)**      |
| **Student**              | Timetable, homework, results, library, notices                    | PWA                   |
| **Support roles**        | Librarian, transport in-charge, warden, receptionist, storekeeper | Admin web (scoped)    |
| **Super Admin (tech)**   | Module toggles, roles, settings, audit, backups                   | Admin web             |

## 5. Product principles

1. **Modular by default** — if it can be switched off, it's a module.
2. **Fast > fancy** — attendance and fee receipt are ≤3 taps/clicks.
3. **Never lose data** — disabling a module hides it; it never deletes data.
4. **Every action is auditable** — who, what, when, from where.
5. **Mobile-first for parents & teachers**, keyboard-first for office staff.
6. **Boring, replaceable tech** — Postgres, REST, TypeScript.
7. **Small daily ships** — vertical slices over big-bang releases.

## 6. Scope — modules at a glance

Full feature-by-feature list lives in [`FEATURES.md`](./FEATURES.md). Module mechanics live in [`MODULES.md`](./MODULES.md).

| Group                 | Module key                                                                                                  | Always on? |
| --------------------- | ----------------------------------------------------------------------------------------------------------- | ---------- |
| **Core platform**     | `core.auth`, `core.rbac`, `core.settings`, `core.modules`, `core.audit`, `core.files`, `core.notifications` | ✅ Yes     |
| **Student lifecycle** | `admissions`, `students`, `certificates`                                                                    | No         |
| **Academics**         | `academics`, `timetable`, `attendance`, `homework`, `exams`                                                 | No         |
| **Money**             | `fees`, `payroll`, `expenses`                                                                               | No         |
| **People**            | `staff`, `leave`                                                                                            | No         |
| **Communication**     | `communication` (notices, circulars, SMS/WhatsApp/email, PTM)                                               | No         |
| **Campus services**   | `library`, `transport`, `hostel`, `inventory`, `health`, `visitors`                                         | No         |
| **Engagement**        | `events`, `gallery`, `helpdesk`, `alumni`                                                                   | No         |
| **Insight**           | `reports` (dashboards & exports)                                                                            | No         |
| **Tools**             | `data-tools` (bulk import/export, backups)                                                                  | No         |

## 7. Functional requirements (summary)

Priority: **P0** = MVP, **P1** = next, **P2** = later. IDs are stable — reference them in issues/PRs.

### 7.1 Platform

- **FR-P-01 (P0)** Login with email/phone + password; OTP login for parents; optional TOTP 2FA for admin roles.
- **FR-P-02 (P0)** Role-based access control with custom roles and `module:resource:action` permissions.
- **FR-P-03 (P0)** **Module registry**: enable/disable modules and sub-features at runtime from Admin Panel; dependency-aware.
- **FR-P-04 (P0)** Audit log for all writes + all toggles/permission changes.
- **FR-P-05 (P0)** School profile, academic year, terms, working days, holidays.
- **FR-P-06 (P1)** Notification center (in-app, email, SMS, WhatsApp, push) with per-user preferences.
- **FR-P-07 (P1)** Theming: light/dark/system (one blue accent, ADR-019); school logo & colors on printables.
- **FR-P-08 (P1)** i18n: English, Hindi, Odia (content + UI strings).

### 7.2 Student lifecycle

- **FR-S-01 (P0)** Student profile (personal, guardians, address, documents, medical-lite, previous school).
- **FR-S-02 (P0)** Class/section assignment per academic year; roll numbers; promotion & detention.
- **FR-S-03 (P0)** Bulk import (CSV/XLSX) with validation preview.
- **FR-S-04 (P1)** Admissions pipeline: enquiry → application → test/interview → offer → admission → fee.
- **FR-S-05 (P1)** Certificates: Bonafide, TC, Character, Fee, custom templates with QR verification.
- **FR-S-06 (P1)** Sibling linking; one guardian login → multiple children.

### 7.3 Academics

- **FR-A-01 (P0)** Classes, sections, subjects, subject-teacher mapping.
- **FR-A-02 (P0)** Daily attendance (class-wise + period-wise), late/leave states, parent notified.
- **FR-A-03 (P1)** Timetable builder with clash detection; substitutions.
- **FR-A-04 (P1)** Exams: schedules, marks entry, grade scales, weightage, report cards (PDF), hall tickets.
- **FR-A-05 (P1)** Homework & study material with due dates and submissions.
- **FR-A-06 (P2)** Syllabus tracker & lesson plans.

### 7.4 Money

- **FR-M-01 (P0)** Fee heads, structures per class/category, installments, concessions/scholarships, late fine.
- **FR-M-02 (P0)** Collect fees at counter (cash/UPI/cheque/card) with receipt PDF and day-end reconciliation.
- **FR-M-03 (P1)** Online payments (UPI/cards via gateway) with webhooks + idempotency.
- **FR-M-04 (P1)** Dues dashboard, reminders, defaulter lists.
- **FR-M-05 (P2)** Payroll: salary structure, attendance-linked pay, payslips; expenses & petty cash.

### 7.5 Communication & engagement

- **FR-C-01 (P0)** Notices/circulars to all / class / section / role with read receipts.
- **FR-C-02 (P1)** SMS/WhatsApp/email broadcast with templates and delivery status.
- **FR-C-03 (P1)** PTM booking slots, events calendar, holidays.
- **FR-C-04 (P2)** Helpdesk/grievances, gallery, alumni directory.

### 7.6 Campus services

- **FR-X-01 (P2)** Library catalog, issue/return, fines, ISBN/barcode.
- **FR-X-02 (P2)** Transport routes, stops, vehicles, drivers, student mapping, fees link.
- **FR-X-03 (P2)** Hostel rooms, allotment, mess, outpass.
- **FR-X-04 (P2)** Inventory/store, purchase, stock issue.
- **FR-X-05 (P2)** Infirmary visits; visitor & gate-pass log.

### 7.7 Insight

- **FR-R-01 (P1)** Principal dashboard (attendance today, fees collected/due, birthdays, notices).
- **FR-R-02 (P1)** Export any list/report to CSV/XLSX/PDF.
- **FR-R-03 (P2)** Trend analytics (attendance, performance, collection).

### 7.8 Parent and teacher productivity

- Parent portal: verified multi-child access to attendance, timetable, diary, homework, resources, published results, fees, leave, PTM, circular acknowledgement and grievance status.
- Teacher workspace: today's classes, attendance, homework, teaching diary, lesson progress, marks and substitution information.
- Guardian contact corrections and pickup permissions are reviewed and auditable; parents cannot directly edit authoritative student/finance records.

### 7.9 Governance and India-specific operations

- Configurable board, grading, promotion, academic calendar, language and report templates.
- Optional purpose-limited school identifiers and versioned government export formats; no claim of live government integration without an approved integration.
- Guardian consent, privacy request handling, retention, sensitive access logging and verified backup restoration.
- Cashbook, counter closing and settlement reconciliation for finance operations.

## 8. Non-functional requirements

| Area                  | Requirement                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Performance**       | p95 API < 300 ms for list/detail; dashboards < 1.5 s; first load < 2.5 s on 4G (mid-range Android).                                                           |
| **Availability**      | 99.5% during school hours (7:00–19:00 IST); nightly backups; restore drill each term.                                                                         |
| **Scale target (v1)** | 1 school, up to ~5,000 students, ~300 staff, ~500 concurrent users.                                                                                           |
| **Security**          | See `SECURITY.md` — RBAC, audit, OWASP ASVS L2 target, encryption in transit + at rest.                                                                       |
| **Privacy**           | Student data = minors' data. Follow India's **DPDP Act 2023** principles (consent, purpose limitation, data minimisation). _Get legal review before go-live._ |
| **Accessibility**     | WCAG 2.2 AA, respects `prefers-reduced-motion`, full keyboard nav.                                                                                            |
| **i18n**              | UI strings externalised from day 1; INR currency; dd-MMM-yyyy dates; IST.                                                                                     |
| **Offline**           | Attendance & notices readable offline in PWA (P1); write-queue later.                                                                                         |
| **Maintainability**   | Module boundaries enforced by lint; ≥70% coverage on domain logic; every module has its own docs + tests.                                                     |
| **Observability**     | Structured logs, health/readiness endpoints, error tracking, request IDs.                                                                                     |

## 9. Success metrics

- **Attendance** marked for ≥95% of classes before 10:00 on school days.
- **Fee collection time** per counter transaction < 45 s.
- **Parent adoption** ≥70% of guardians active monthly within 1 term.
- **Update cadence** ≥ 4 production deploys/week without rollback.
- **Support load**: < 5 "how do I…" tickets per 100 users per month.

## 10. Assumptions & dependencies

- One school (EakPustak Gurukul), possibly multiple campuses later.
- Payment gateway (Razorpay / PayU / Cashfree — TBD), SMS provider (MSG91 / Twilio — TBD), WhatsApp Business API provider — TBD.
- Hosting: single VPS / cloud VM with Docker Compose to start.

## 11. Risks

| Risk                                   | Impact                       | Mitigation                                                                          |
| -------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------- |
| Scope creep ("one more module")        | Never ships                  | Phases + P0/P1/P2; every module needs a PRD stub before code.                       |
| Modular monolith decays into spaghetti | Can't toggle/extract modules | Lint-enforced boundaries, events, public APIs only.                                 |
| Data privacy of minors                 | Legal/reputation             | Minimise PII, audit, RBAC scopes, consent records, legal review.                    |
| Payment bugs (double charge)           | Trust                        | Idempotency keys, webhook verification, ledger-style records, reconciliation.       |
| Daily deploys break school day         | Downtime                     | Feature flags, canary on staging, deploy windows outside 7–15h, one-click rollback. |

## 12. Open questions (please answer — they shape Phase 1)

1. **Board & grading**: ✅ Any — the product is board-agnostic (each school picks CBSE / CISCE / State board in Settings). Grading scheme per board is decided with `exams`.
2. **Size**: approx. students/staff count? One campus or more?
3. **Classes**: ✅ Nursery–12 with Science / Commerce / Arts streams in 11–12 (configurable per school).
4. **Languages**: English + Hindi + Odia for UI? Report cards bilingual?
5. **Payments**: ✅ Every mode: counter collection (cash, UPI QR, cheque, card, bank) and online through a gateway adapter (Razorpay, Cashfree, PhonePe PG; the school picks one). Fee rules decided 2026-11-30 in `docs/modules/fees.md §13`.
6. **Messaging**: ✅ Whatever each school sets up (SMS, email, WhatsApp later). A school uses its own provider account, or EakPustak's account billed per use or on prepaid credit packs as EakPustak sets per school; the school registers its own DLT templates. Decided 2026-12-10 in `docs/modules/communication.md §13` (12)–(16).
7. **Hostel / Transport / Library**: needed in v1 or later?
8. **Hosting**: where will it run (VPS, AWS, on-prem)? Who handles backups?
9. **Brand**: ✅ Company **EakPustak**, product shown as **EakPustak Gurukul** (ADR-019).
10. **Existing data**: any Excel/old ERP data to migrate?
