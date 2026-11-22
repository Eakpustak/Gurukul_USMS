# FEATURES — Complete Feature Catalog

Legend: **P0** = MVP · **P1** = next · **P2** = later · 🔒 = core (cannot be disabled) · 🎛️ = has sub-feature toggles

Each module = one folder in `apps/api/src/modules/<key>` + `apps/web/src/modules/<key>`. See `MODULES.md`.

---

## 🔒 Core platform

### core.auth

- P0 Email/phone + password login (argon2id), refresh-token rotation, logout-all-devices
- P0 Forgot/reset password via email or SMS OTP
- P0 Parent OTP login (phone number + 6-digit OTP)
- P1 TOTP 2FA (mandatory for Super Admin / Principal / Accountant)
- P1 Active sessions list + remote revoke; login history
- P1 Impersonate user ("view as") for support — fully audited

### core.rbac

- P0 Default roles (Super Admin, Principal, Admin Staff, Accountant, Teacher, Class Teacher, Librarian, Transport Manager, Warden, Receptionist, Parent, Student)
- P0 Custom roles; permission format `module:resource:action`
- P0 Data scopes: `all`, `own-class`, `own-children`, `own-record`
- P1 Permission matrix UI (checkbox grid)

### core.settings

- P0 School profile (name, logo, address, affiliation no., UDISE+, contact)
- P0 Academic years (Apr–Mar default), terms, working days, holidays
- P0 Numbering formats (admission no., receipt no., roll no.)
- P1 Branding (accent color, letterhead, signature images)
- P1 Languages & localisation; SMS/email/WhatsApp templates

### core.modules 🎛️ (the toggle system)

- P0 List all modules with status, version, dependencies
- P0 Enable/disable module (dependency-checked, audited, instant)
- P0 Per-module settings + **sub-feature flags** (e.g. `fees.online_payments`)
- P1 Role-restricted modules ("enable for teachers only")
- P1 Scheduled enable/disable (e.g. open admissions Jan 1–Mar 31)
- P2 Staged rollout (percentage / role cohort) for new features

### core.audit

- P0 Immutable log: actor, action, entity, before/after diff, IP, user-agent, time
- P0 Searchable/filterable viewer; export
- P1 Alert rules (e.g. fee receipt deleted, role changed)

### core.files

- P0 Upload/download with MIME + size limits, virus-scan hook, signed URLs
- P0 Storage drivers: local volume → S3-compatible (MinIO/R2/S3)
- P1 Image resize/thumbnails, PDF preview

### core.privacy

- P0 Consent notice/version registry and guardian-consent evidence records
- P1 Data correction/export/erasure request tracking, retention schedules and sensitive-access audit hooks

### core.notifications

- P0 In-app notification center (SSE live updates)
- P1 Channel router: email, SMS, WhatsApp, web-push; user preferences; quiet hours
- P1 Template engine (variables, language variants), delivery log + retries

---

## 🧑‍🎓 Student lifecycle

### admissions

- P1 Public enquiry form (embeddable) + QR for campus
- P1 Pipeline board (Kanban): Enquiry → Applied → Test/Interview → Offered → Admitted / Rejected
- P1 Application form builder (fields per class), document upload
- P1 Entrance test / interview scheduling, scores, remarks
- P1 Seat matrix per class, waitlist, RTE quota tracking
- P1 Application fee (links to `fees`), offer letter PDF
- P1 One-click "convert to student" (creates student + guardian + fee plan)
- P2 Follow-up reminders, source analytics (walk-in/social/referral)

### students

- P0 Profile: personal, photo, ID numbers (admission no., APAAR/ABC, Aadhaar-optional, UDISE), blood group, category
- P0 Guardians (father/mother/guardian), multiple contacts, primary contact flag
- P0 Address, previous school, documents (birth cert, TC, marksheet)
- P0 Class/section/roll per academic year; promotion & detention wizard
- P0 Bulk import/export (CSV/XLSX) with validation preview
- P1 Sibling linking; family fee view
- P1 Status lifecycle: Active → Alumni / TC issued / Withdrawn / Suspended
- P1 Student ID card generator (QR) — print-ready PDF
- P1 Digital profile timeline (attendance, fees, remarks, awards)
- P1 Student daily diary: teacher remarks, classwork/homework summary and parent-visible notes with visibility controls
- P1 Student profile correction requests from verified guardians; admin review and audit trail
- P1 Parent pickup authorisation list, emergency contacts and temporary pickup permissions with expiry
- P1 Discipline/behaviour log with restricted access, incident category, action and parent communication; achievements & badges

### certificates

- P1 Templates: Bonafide, Transfer Certificate, Character, Fee, Study, DOB, custom
- P1 Auto-fill from student record, approval workflow, serial numbers
- P1 QR-verifiable public check page
- P2 Duplicate-issue tracking, e-sign

---

## 📚 Academics

### academics

- P0 Classes, sections, streams, subjects (scholastic / co-scholastic)
- P0 Subject-teacher mapping, class-teacher assignment, capacity
- P0 Academic-year rollover (copy structure to next year)
- P1 Teacher daily teaching diary, lesson plans and chapter-wise syllabus progress
- P1 Class substitution board and teacher workload view
- P1 Classroom tools: class diary, teacher remarks, class announcements and shared resources
- P1 Configurable board/grade framework (CBSE, ICSE, state-board and school-defined; no hardcoded grading rules)
- P2 Syllabus tracker, lesson plans, chapter-wise completion

### timetable

- P1 Period templates (bell schedule), weekly grid per class/teacher/room
- P1 Clash detection (teacher/room/class), workload report
- P1 Substitution management (absent teacher → suggest free teachers)
- P2 Auto-generate timetable (constraint solver)

### attendance 🎛️

- P0 Class-wise daily attendance (mobile-first, swipe/tap, "mark all present")
- P0 States: Present / Absent / Late / Half-day / Leave
- P0 Parent notified on absence (in-app + SMS/WhatsApp toggle)
- P1 Period-wise attendance
- P1 Leave applications from parents + approval
- P1 Monthly/student/class reports, low-attendance alerts, streaks 🔥
- P1 Attendance correction request and approval trail; no silent edits to historical attendance
- P2 QR / biometric / RFID device integration (sub-feature `attendance.devices`)

### diary

- P1 Daily class diary entries for classwork, homework summary, reminders and teacher remarks
- P1 Class/section targeting, parent visibility controls, revisions and publish scheduling
- P1 Parent acknowledgement where requested; distinct from legal/optional consent

### homework

- P1 Assign homework/classwork per class-section-subject with attachments, due date
- P1 Student submission (file/text), teacher review, remarks
- P1 Study material library (per subject/class), backed by reusable digital-library resources
- P2 Quizzes (MCQ) with auto-grading

### exams 🎛️

- P1 Exam types (Unit test, Term, Final), schedule/datesheet, rooms, invigilators
- P1 Grade scales (marks / grades / CGPA), weightage, pass criteria, co-scholastic
- P1 Marks entry grid (Excel-like, paste support), lock after approval
- P1 Report card PDF (school-branded templates), bulk print
- P1 Hall tickets, seating plan
- P1 Result publish toggle (parents see only after publish)
- P1 Question bank tagged by subject, chapter, learning outcome, question type and difficulty
- P1 Paper builder with templates, marks/section rules, manual selection and printable export
- P1 Competency/learning-outcome assessment and configurable holistic progress card support
- P1 Remedial groups, follow-up notes and progress tracking (teacher-controlled, not automated high-stakes decisions)
- P2 Rank lists, analysis (subject-wise, question-wise), re-evaluation requests

---

## 💰 Money

### fees 🎛️

- P0 Fee heads (tuition, admission, transport, exam, lab…), frequency (monthly/term/annual)
- P0 Fee structure per class/category/year; installments; due dates
- P0 Concessions & scholarships (flat/percent, sibling, staff-ward, RTE)
- P0 Counter collection: cash/UPI/cheque/card/bank, split payment, **receipt PDF**, cancel with reason (audited)
- P0 Student ledger, dues, advance/credit
- P0 Late fine rules
- P1 **Online payment** (UPI/cards/netbanking via gateway) — sub-feature `fees.online_payments`
- P1 Reminders (SMS/WhatsApp/email) + defaulter list
- P1 Day-end cashbook and counter closing, collection reports by head/class/mode/cashier
- P1 Bank/UPI settlement reconciliation with unmatched transaction queue and controlled adjustments
- P1 Multiple fee counters, cashier shifts, receipt series and configurable approval for waivers/refunds
- P1 Fee dispute/query tracking and overdue ageing report
- P2 Annual/department budgets and budget-vs-actual reporting
- P1 Refunds, fee-transfer between heads/students
- P2 Auto-debit / payment links, GST/80C-friendly receipts

### payroll

- P2 Salary structure (basic, allowances, deductions, PF/ESI/TDS toggles)
- P2 Attendance/leave-linked monthly run, payslip PDF, bank advice file
- P2 Advances & loans

### expenses

- P2 Expense heads, vouchers, petty cash, vendor ledger, approvals
- P2 Income vs expense dashboard
- P2 Purchase requests/approvals, vendor quotations, asset register and depreciation schedule

---

## 👩‍🏫 People

### staff

- P0 Staff profile, designation, department, documents, qualifications
- P0 Staff ↔ user account ↔ role link
- P1 Staff attendance (manual/QR/biometric), shifts
- P2 Performance notes, ID cards, service book

### leave

- P1 Leave types & balances, apply/approve workflow, calendar view
- P1 Substitution trigger for teachers → `timetable`

---

## 📣 Communication

### communication 🎛️

- P0 Notices & circulars (rich text + attachment) to: all / class / section / role / individuals; pin & expire; read receipts
- P1 Broadcast SMS / WhatsApp / email with templates, scheduling, delivery status & cost log
- P1 Parent–teacher messaging (opt-in, moderated, office hours)
- P1 PTM slot booking
- P1 Circular acknowledgement and permission/consent form tracking
- P1 Daily school diary and parent-facing class updates
- P1 Parent complaint/grievance tracking with status and response history
- P1 Emergency alert (one-tap to all guardians)
- P2 Polls & consent forms (field trip permission)

### events

- P1 School calendar (holidays, exams, events, PTMs), iCal feed
- P1 Event registration, attendance, photos link
- P1 School substitution/closure notices and holiday calendar sync
- P2 Sports day / competition results

### gallery

- P2 Albums per event, moderated, consent-aware (no child faces public by default)

### helpdesk

- P2 Parent/student tickets & grievances, categories, SLA, status
- P2 Anonymous suggestion box

### alumni

- P2 Alumni directory, graduation batches, events, donations

---

## 🏫 Campus services

### library

- P1 Digital library: upload PDFs, eBooks, notes, worksheets, question papers and links
- P1 Assign resources to one or more classes, sections and subjects; support school-wide resources
- P1 Student/teacher library view with search, filters, PDF preview and permission-controlled download
- P1 Draft/published/archived states, optional availability dates, file version replacement and audit history
- P1 Resource view/download activity summaries (no invasive student tracking)
- P2 Physical catalog (ISBN lookup, barcode), categories, copies
- P2 Issue/return/renew, fines, reservations, member limits

### transport

- P2 Vehicles, drivers, attendants, documents expiry alerts
- P2 Routes & stops, student ↔ stop mapping, route fee → `fees`
- P2 Trip attendance (boarding), parent notifications
- P2 GPS tracking integration (sub-feature `transport.live_tracking`)

### hostel

- P2 Buildings, rooms, beds, allotment, transfer
- P2 Mess menu & attendance, outpass/leave, visitor log
- P2 Hostel fees → `fees`

### inventory

- P2 Items, stock in/out, vendors, purchase orders, issue to dept, low-stock alerts

### health

- P2 Health profile (allergies, conditions — restricted view), infirmary visit log, vaccination records
- P2 Annual health check records

### visitors

- P1 Gate pass and visitor check-in (host, purpose, time, optional photo), pre-approval and audit trail
- P1 Parent pickup authorisation validation at gate; temporary permissions expire automatically

---

## 📊 Insight & tools

### reports

- P1 Government/board export packs with configurable UDISE+ and school-defined formats; validate against current official schemas before release
- P1 Fee ageing, daily cashbook, reconciliation exceptions and counter-closing reports
- P1 Role-based dashboards (Principal, Accountant, Teacher, Class Teacher)
- P1 Saved reports, filters, export CSV/XLSX/PDF, scheduled email
- P2 Trend analytics, comparison across years/classes, AI summaries

### data-tools

- P0 Bulk import wizard (students, guardians, staff, fee dues) with dry-run + error CSV
- P1 Backup/restore (download dump), data export per student (consent/portability)
- P2 Archive & purge by policy, Excel template downloads

---

## 👪 Parent and student experience

- P1 Parent portal: multiple-child switcher; attendance timeline; timetable; daily diary; homework/materials; exam schedule/results after publication; fee ledger/receipts/payment; leave requests; PTM booking; circular acknowledgement; bus/transport details when enabled; document access; guardian contact correction requests; complaint tracking and notification preferences
- P1 Student portal: today's timetable, homework, digital library, notices, attendance and published results; only expose features enabled by school and role
- P1 Guardian relationship controls: per-child access, payment/pickup permissions, verified contact channels and restricted access where legally documented

## 👩‍🏫 Teacher productivity

- P1 Teacher home: today's classes, timetable, attendance shortcuts, homework due, notices and pending marks
- P1 Teaching diary, lesson plans, syllabus progress, student notes with visibility restrictions, substitution view and workload summary
- P1 Parent communication history and class-level resource sharing

## 🇮🇳 India / school-board configuration

- P1 Configurable academic year, state/district holidays, board, grading, promotion rules, report-card templates and language
- P1 UDISE+ / APAAR / PEN identifiers as optional, purpose-limited fields; school-level government-report exports must use current official formats
- P1 RTE quota and fee-concession tracking; scholarship applications/renewals and reconciliation
- P1 TC/migration certificate data and affiliation/recognition document reminders
- P2 State-specific reporting packs (Odisha first only if confirmed by pilot-school requirements)

## 🌟 Gen-Z experience layer (cross-cutting)

- ⌘K / Ctrl+K **command palette** (search students, jump to pages, run actions)
- Bento-grid dashboards, live-updating tiles
- Attendance **streaks**, fee-paid confetti 🎉, friendly empty states, playful microcopy
- Accent color picker, dark/light/system theme, reduced-motion mode
- Installable **PWA**, biometric unlock on phone, share-sheet integration
- Keyboard shortcuts everywhere (`g s` → students, `n` → new, `/` → search)
- Skeleton loaders, optimistic updates, undo toasts instead of confirm dialogs

---

## Security, privacy and reliability (cross-cutting)

- P0/P1 Verifiable guardian consent register with purpose, notice version, timestamp, channel, evidence and withdrawal history
- P1 Data-principal correction/export/erasure request queue with identity verification, legal retention checks and completion audit
- P1 Configurable retention schedules, archive/anonymisation jobs and legal-hold exceptions
- P1 Sensitive-record access logging for health, discipline and restricted guardian data
- P1 Parent/guardian verification and account recovery controls; suspicious-login alerts and session revocation
- P1 Backup verification, restore drills, incident/breach register and operational runbooks
- P1 API keys/webhooks with scoped permissions, rotation, expiry and delivery logs

## Future / backlog ideas

Canteen & wallet · Online admissions payment links · Parent community board · Advanced scholarship automation · AI-assisted report-card draft suggestions (teacher-reviewed) · Proctored online exams · Biometric/RFID attendance (privacy/legal review first; avoid face recognition by default) · Native mobile apps · Multi-campus / multi-school tenancy · Public school website CMS · Advanced NEP 2020 holistic progress card (HPC) · Teacher appraisal
