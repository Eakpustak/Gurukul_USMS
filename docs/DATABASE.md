# DATABASE — Data Model (draft v0.1)

PostgreSQL 17 · Prisma multi-file schema (`prisma/schema/*.prisma`, one per module). Conventions first, then entities per module.

## 1. Conventions

- **Every table belongs to a school** (ADR-020): `school_id uuid NOT NULL REFERENCES schools DEFAULT app_school_id()`, row-level security enabled, and policy `school_isolation` (`school_id = app_school_id()` for USING and WITH CHECK). Only `schools` and `permissions` are platform tables. Unique keys that were global are per school (`@@unique([schoolId, …])`; partial and expression indexes lead with `school_id` too). Request code runs as role `usms_app`, which has no UPDATE/DELETE on `audit_log` and is read-only on `schools`/`permissions`. Inserts pick up the school from the context, so services don't pass `schoolId`. Platform code (no tenant context) must pass it explicitly. `test/tenancy.test.ts` fails when a table misses any of this.
- **Hand-written indexes** (partial, `NULLS NOT DISTINCT`, expression) can't be modelled by Prisma, so `prisma migrate dev` tries to `DROP` them in the next migration. Always read the generated SQL and delete those lines; `apps/api/test/migrations.test.ts` fails CI if one slips through.
- If `prisma migrate dev` refuses to run non-interactively (it asks to confirm warnings such as a new unique constraint), generate the SQL with `pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema --script > prisma/migrations/<timestamp>_<name>/migration.sql`, review it (remove `DROP INDEX` of hand-written indexes), then `prisma migrate deploy`.
- **Shadow database.** `prisma migrate dev` replays every migration into a fresh shadow database, which has no `_prisma_migrations` table. SQL that touches that table must be guarded (`IF to_regclass('_prisma_migrations') IS NOT NULL`), as in `school_tenancy`. That guard was added on 2026-11-30, which changed the file's checksum. A **development** database migrated before then makes `migrate dev` ask for a reset. Instead of resetting, record the new checksum:
  `UPDATE _prisma_migrations SET checksum = '<sha256sum of prisma/migrations/20261123100000_school_tenancy/migration.sql>' WHERE migration_name = '20261123100000_school_tenancy';`
  `migrate deploy` (production, CI, tests) doesn't compare checksums, so nothing is needed there.
- PK: `id uuid` (UUIDv7, time-sortable). Public-facing codes (admission no., receipt no.) are separate unique columns.
- Audit columns: `created_at, updated_at, created_by, updated_by`; `deleted_at` for soft-delete where legal/audit needs.
- **Money = `bigint` paise**; currency implicit INR. Never float.
- Dates: `date` for calendar facts, `timestamptz` (UTC) for instants; display IST.
- Enums as Postgres enums or lookup tables (prefer lookup if admin-editable).
- Table naming: shared kernel = plain (`students`); modules = prefix (`fees_*`, `att_*`, `exam_*`, `lib_*`, `trn_*`, `hst_*`).
- FK rule: only to shared-kernel tables (see `MODULES.md §5`). Indexes on every FK + common filters (`academic_year_id, class_id, section_id, status`).
- Row-level scope helpers: `student_id`, `class_id` columns enable `own-class` / `own-children` filtering.
- PII columns tagged in Prisma comments (`/// @pii`) → used by export/erase tooling.

## 2. Shared kernel & core

```mermaid
erDiagram
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : has
  users ||--o| staff : "is"
  users ||--o| guardians : "is"
  academic_years ||--o{ classes : contains
  classes ||--o{ sections : has
  students }o--o{ guardians : "student_guardians"
  students ||--o{ enrollments : has
  enrollments }o--|| sections : in
  enrollments }o--|| academic_years : for
  module_state ||--o{ feature_flag : owns
```

| Table                           | Key columns                                                                                                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                         | id, email, phone, password_hash, status, last_login_at, totp_secret?, locale, theme                                                                                                            |
| `sessions`                      | id, user_id, refresh_hash, ip, user_agent, expires_at, revoked_at                                                                                                                              |
| `otp_challenges`                | ✅ id, school_id, user_id, channel (sms/email), code_hash (HMAC of challenge id + code), attempts ≤ 3, expires_at, consumed_at, ip, created_at — parent sign-in codes (`modules/core-auth.md`) |
| `auth_settings`                 | ✅ id, school_id (unique), parent_methods text[] (phone_otp / email_otp / email_password, ≥ 1), google_enabled bool (default false), updated_by, updated_at                                    |
| `roles`                         | id, key, name, is_system, description                                                                                                                                                          |
| `permissions`                   | key (`fees:receipt:cancel`), module_key, description                                                                                                                                           |
| `role_permissions`              | role_id, permission_key, scope (`all/own-class/own-children/own-record`)                                                                                                                       |
| `user_roles`                    | user_id, role_id                                                                                                                                                                               |
| `school_profile`                | ✅ name, address, affiliation_no, udise_code, phone, email, website (single row) · later: logo_file_id, letterhead                                                                             |
| `academic_years`                | ✅ id, label (`2026-27`, unique), start_date, end_date, is_current (≤1 current, end > start)                                                                                                   |
| `terms`                         | id, academic_year_id (cascade), name, start_date, end_date (see core-settings §5a)                                                                                                             |
| `holidays`                      | id, academic_year_id (cascade), title, start_date, end_date, type (national/festival/vacation/closure/other); `academic_years.weekly_off`, `off_saturdays`                                     |
| `classes`                       | ✅ id, academic_year_id, name (`8`), stream? (science/commerce/arts), sort_order · unique (year, name, stream) NULLS NOT DISTINCT                                                              |
| `sections`                      | ✅ id, class_id, name (`B`), capacity · later: class_teacher_id                                                                                                                                |
| `subjects`                      | ✅ id, code (unique), name (unique, case-insensitive), kind (scholastic/co_scholastic)                                                                                                         |
| `class_subjects`                | ✅ class_id, subject_id, is_optional · later: teacher_id                                                                                                                                       |
| `students`                      | ✅ id, admission_no, first/middle/last_name, dob, gender, blood_group, category, photo_file_id, apaar_id?, aadhaar_last4?, udise_pen?, status, admitted_on, previous_school jsonb              |
| `guardians`                     | ✅ id, user_id?, relation, name, phone, email, occupation, address, is_primary                                                                                                                 |
| `student_corrections`           | ✅ id, student_id, status, changes jsonb (@pii), reason, requested_by, requested_by_guardian_id?, evidence_document_id?, decided_by/at, decision_note — see `modules/students.md` §8c          |
| `student_guardians`             | ✅ student_id, guardian_id, is_primary, can_pickup, can_pay                                                                                                                                    |
| `enrollments`                   | ✅ id, student_id, academic_year_id, section_id, roll_no, status (active/promoted/detained/left)                                                                                               |
| `staff`                         | ✅ id, user_id?, employee_code, name, designation, department, joined_on, phone, status                                                                                                        |
| `files`                         | ✅ id, key, original_name, mime (sniffed), size, sha256, owner_type, owner_id, created_by, deleted_at                                                                                          |
| `notifications`                 | ✅ id, school_id, user_id, type, title, body, link (in-app path), data jsonb (ids only), dedupe_key (unique per user), read_at, created_at — `modules/core-notifications.md`                   |
| `audit_log`                     | id, at, actor_id, actor_role, action, entity, entity_id, before jsonb, after jsonb, ip, ua, request_id                                                                                         |
| `event_outbox`                  | id, type, payload jsonb, created_at, processed_at, attempts, error                                                                                                                             |
| `module_state` / `feature_flag` | see `MODULES.md §4`                                                                                                                                                                            |
| `settings`                      | scope (`global`/`module:<key>`), key, value jsonb, updated_by                                                                                                                                  |
| `sequences`                     | key, prefix, next_value, reset_policy (admission no., receipt no.)                                                                                                                             |

> `aadhaar_last4` only — **never store full Aadhaar** unless legally required and encrypted.

### Implemented in Phase 0

`users` (+ `failed_logins`, `locked_until`, `theme`), `sessions` (+ `family_id`, `rotated_at` for refresh-reuse detection; `refresh_hash` = sha-256), `roles` (+ `all_permissions` wildcard flag for Super Admin), `permissions`, `role_permissions`, `user_roles`, `audit_log` (UPDATE/DELETE/TRUNCATE blocked by trigger), `module_state`, `feature_flag`, `event_outbox`. Schema files: `prisma/schema/{base,core-auth,core-rbac,core-audit,core-modules}.prisma`.

## 3. Module tables (key entities)

### attendance (`att_*`)

**Implemented (slice 1, migration `attendance`):** `att_sessions(id, school_id, section_id, academic_year_id, date, marked_by, submitted_at, updated_by, …)` unique `(section_id, date)` · `att_records(school_id, session_id, student_id, date, status AttendanceStatus, note ≤200)` PK `(session_id, student_id)`, index `(student_id, date)`. Both with RLS (ADR-020). **P1 (migration `leave_requests`):** `att_leave_requests(id, school_id, student_id, from_date, to_date, reason 3–500 @pii, status LeaveStatus pending|approved|rejected|withdrawn, requested_by, decided_by, decided_at, decision_note ≤300 @pii, …)` checks: to ≥ from and < 30 days apart, decided rows have `decided_at`; RLS. **P1 (migration `attendance_corrections`):** `att_corrections(id, school_id, session_id → att_sessions cascade, section_id, date, changes jsonb [{studentId, from, to}] 1–500, reason 3–300, status AttendanceCorrectionStatus, requested_by, decided_by, decided_at, decision_note ≤300, …)` checks on lengths and decided rows; RLS. See `docs/modules/attendance.md`.
**Later:** `period_id` on sessions (period-wise, additive) · `att_leave_requests(id, student_id, from, to, reason, status, decided_by)`.

### timetable (`tt_*`)

`tt_periods(id, name, start, end, order)` · `tt_slots(id, section_id, day_of_week, period_id, subject_id, teacher_id, room?)` · `tt_substitutions(id, date, slot_id, substitute_teacher_id, reason)`

### homework (`hw_*`)

`hw_assignments(id, section_id, subject_id, teacher_id, title, body, due_at, attachments)` · `hw_submissions(id, assignment_id, student_id, files, text, submitted_at, grade?, remark?)` · `hw_materials(...)`

### exams (`exam_*`)

**Implemented (slice 1, migration `exam_datesheet`):** `exam_exams(id, school_id, academic_year_id → academic_years restrict, name 2–60 unique per school + year on lower(name), kind check unit_test|term|final|other, starts_on, ends_on (check ends ≥ starts, < 62 days apart), created_by, updated_by, …; index (school_id, academic_year_id, starts_on))` · `exam_papers(id, school_id, exam_id → cascade, class_id → classes cascade, subject_id → subjects restrict, date, start_time HH:MM check, duration_min 15–480, max_marks 1–1000, pass_marks 0…max_marks, created_by, updated_by, …; unique (exam_id, class_id, subject_id), index (class_id, date))`. No `exam_types` table (kind is a column) and no `term_id` / `status` yet. RLS on both. **Slice 2 (migration `exam_marks`):** `exam_marks(id, school_id, paper_id → exam_papers restrict, student_id → students restrict, section_id → sections restrict, marks numeric(5,1) null (0–1000, steps of 0.5), code text null check AB|ML|EX, exactly one of marks/code, created_by, updated_by, …; unique (paper_id, student_id), index (paper_id, section_id), student_id, section_id)` · `exam_settings(id, school_id unique, half_marks bool default false, updated_by, updated_at)`. RLS on both. See `docs/modules/exams.md`. Planned for later slices:

`exam_types` · `exams(id, academic_year_id, term_id, type_id, name, status, published_at)` · `exam_papers(exam_id, class_id, subject_id, date, max_marks, pass_marks)` · `exam_marks(paper_id, student_id, marks, grade, absent, locked_at)` · `exam_grade_scales(id, name, bands jsonb)` · `exam_results(exam_id, student_id, total, percent, grade, rank, remarks)` · `exam_cocurricular(...)`

### fees (`fees_*`)

**Implemented (slice 1, migration `fee_structures`):** `fees_heads(id, school_id, name 2–60 unique per school on lower(name), frequency text check once|annual|half_yearly|quarterly|monthly, refundable, active, created_by, updated_by, …)` · `fees_structures(id, school_id, class_id → classes ON DELETE CASCADE, unique (school_id, class_id), created_by, updated_by, …)`: one per class, the class carries the year (no `academic_year_id`, no category yet) · `fees_structure_items(id, school_id, structure_id → cascade, head_id → restrict, amount_paise int 1…100000000, unique (structure_id, head_id))`. RLS on all three. **Slice 2 (migration `fee_installments`):** `fees_installments(id, school_id, academic_year_id → academic_years restrict, name 1–40 unique per school + year on lower(name), due_on date, created_by, updated_by, …; index (academic_year_id, due_on))` · `fees_head_installments(id, school_id, installment_id → cascade, head_id → fees_heads cascade, periods int 1–12, unique (installment_id, head_id))`: how many of a head's charges fall in an installment (replaces the planned `due_rule`). RLS on both. **Slice 3 (migration `fee_concessions`):** `fees_concessions(id, school_id, student_id → students restrict, academic_year_id → restrict, kind check sibling|staff_ward|rte|merit|other, mode percent|flat, value int (bp 1–10000 or paise 1–100000000, one check), reason 3–200, status check pending|approved|rejected|cancelled, requested_by, decided_by, decided_at, decision_note, cancelled_by, cancelled_at, cancel_note, …; never deleted)` · `fees_concession_heads(id, school_id, concession_id → cascade, head_id → fees_heads restrict, unique (concession_id, head_id))` · `fees_settings(id, school_id unique, concession_approval bool default true, concession_stacking check stack|biggest default stack, updated_by, updated_at)`. RLS on all three. **Slice 4 (migration `fee_dues`):** `fees_dues(id, school_id, student_id → restrict, installment_id → restrict, class_label, total_paise ≥ 0, raised_by, raised_at, unique (student_id, installment_id))` · `fees_due_lines(id, school_id, due_id → cascade, head_id → restrict, head_name, periods 1–12, amount_paise, off_paise, total_paise check = (amount − off) × periods, unique (due_id, head_id))` · `fees_ledger_entries(id, school_id, student_id, academic_year_id, kind check due, amount_paise signed, description, ref_type, ref_id, created_by, at)`: replaces the planned `fees_invoices`/`_lines`. **Append-only**: UPDATE and DELETE revoked from `usms_app` on all three. RLS on all three. **Slice 5 (migration `fee_payments`):** `fees_payments(id, school_id, student_id, academic_year_id, receipt_no unique per school where set (check: set iff paid/cancelled), mode check, amount_paise 1–1000000000, reference, bank_name, instrument_date, note, status check pending|paid|bounced|cancelled, received_on, idempotency_key unique per school, collected_by, paid_at, cleared_by, bounced_at, bounced_by, bounce_note, cancelled_at, cancelled_by, cancel_reason, …)`: trigger keeps amount, student, year, mode and an issued receipt no. fixed; DELETE revoked · `fees_payment_allocations(id, school_id, payment_id, due_id, amount_paise > 0, created_at)`: UPDATE/DELETE revoked · ledger kinds now `due | payment | reversal`. RLS on both. **Slice 6 (migration `fee_cashbook`):** `fees_cash_outs(id, school_id, collector_id, day, kind check handover|bank_deposit, amount_paise, note, created_at)`: UPDATE/DELETE revoked · `fees_cash_closes(id, school_id, collector_id, day, status check closed|awaiting_approval|reopened, opening/cash_in/cash_cancelled/cash_out/expected/counted/difference paise with a sums check, by_mode jsonb, total_paise, reason, closed_at, approved_by, approved_at, approval_note, reopened_by, reopened_at, reopen_reason)`: one live close per collector and day (partial unique index); DELETE revoked. RLS on both. **Slice 7 (migration `fee_late_fine`):** `fees_settings.late_fine jsonb` · `fees_fines(id, school_id, student_id, due_id, gross_paise, waived_paise, amount_paise = gross − waived > 0, days_late > 0, rule jsonb, status check active|void, posted_at, voided_at)`: one active per due (partial unique index), DELETE revoked · `fees_fine_waivers(id, school_id, due_id, fine_id?, amount_paise? (null only with waives_all), waives_all, reason 3–200, created_by, created_at)`: UPDATE/DELETE revoked · `fees_payment_allocations.fine_id` (exactly one of due_id / fine_id) · ledger kinds add `fine | waiver | fine_void`. RLS on both new tables. **Slice 10 (migration `fee_reminders`):** `fees_settings.reminders jsonb` · `fees_reminders(id, school_id, student_id, kind check manual|before_due|overdue, amount_paise > 0, text, recipients > 0, sent_by, sent_at; index (student_id, sent_at))`: UPDATE/DELETE revoked · platform **`scheduled_runs(id, school_id, job, day, started_at, finished_at, error; unique (school_id, job, day))`** (ADR-022). RLS on both. **Slice 11 (migration `fee_online_payments`):** `fees_payments` add `fee_paise ≥ 0` (convenience fee on top), `gateway`, `gateway_method`; mode adds `online` (check: online ⇔ gateway; fee only online; trigger keeps fee and gateway fixed) · `fees_gateway_accounts(id, school_id unique, provider check razorpay|cashfree|phonepe, key_id, key_secret_enc, webhook_secret_enc (AES-256-GCM, ADR-023), online_fee jsonb, updated_by, updated_at)` · `fees_online_orders(id, school_id, student_id, academic_year_id, user_id, idempotency_key unique per school, provider + provider_order_id unique, installments jsonb, dues_paise > 0, fee_paise ≥ 0, total_paise = dues + fee, status check created|paid|failed|mismatch, provider_payment_id, payment_id unique (set iff paid), failure_reason, created_at, paid_at, updated_at)` · `fees_gateway_events(id, school_id, provider, event_id, type, payload jsonb (payer details stripped), received_at, processed_at, error; unique (school_id, provider, event_id))` · `fees_refunds(id, school_id, payment_id unique, provider, amount_paise > 0, status check requested|pending|processed|failed, provider_refund_id unique, failure_reason, requested_by, …)`. DELETE revoked on orders, events and refunds. RLS on all four. **Slice 13 (migration `fee_adjustments`):** `fees_dues` add `kind` check installment|charge (installment ⇔ `installment_id`, now nullable), `academic_year_id` → academic_years, `name`, `due_on` (copied from the installment, kept in sync; a charge's own), `reduced_paise` (0…total); `GRANT UPDATE (name, due_on, reduced_paise)` only; index (student_id, academic_year_id, due_on) · `fees_adjustments(id, school_id, student_id, academic_year_id, kind check charge|reduce (shape check per kind), due_id → fees_dues, name, due_on, charge_due_id unique → fees_dues (set iff an approved charge), amount_paise 1…100000000, reason, status check pending|approved|rejected|cancelled, requested_by, decided_by, decided_at, decision_note, …)`: DELETE revoked · `fees_payment_allocations.amount_paise <> 0` (negative = released from a reduced due) · ledger kinds add `charge | adjustment`. RLS on the new table. **Slice 14 (migration `fee_carry_forward`):** due kind adds `carry`; payment mode adds `carry` (receipt check: a carry is paid with no receipt number and no collector) · ledger kinds add `carry_out | carry_in` · `fees_carry_forwards(id, school_id, student_id, from_year_id, to_year_id (≠ from), kind check dues|credit, amount_paise > 0, payment_id, due_id, created_by, created_at)`: UPDATE/DELETE revoked, RLS. **Slice 15 (migration `fee_credit_refunds`):** due kind adds `refund`; cash-out kind adds `refund`; ledger kind adds `refund` · `fees_credit_refunds(id, school_id, student_id, academic_year_id, amount_paise 1…1000000000, mode check cash|bank_transfer, reason, status check pending|approved|paid|rejected|cancelled, due_id unique → fees_dues (set once approved), cash_out_id unique, reference (required for a paid transfer), requested_by, decided_by, decided_at, decision_note, paid_by, paid_at (set iff paid), …)`: DELETE revoked, RLS. **Slice 16 (migration `fee_opening_balances`):** due kind adds `opening`; payment mode adds `opening` (receipt check: like `carry`); ledger kind adds `opening` · `fees_opening_batches(id, school_id, academic_year_id, due_on, status check pending|approved|rejected|cancelled, job_id, file_sha256, requested_by, decided_by, decided_at, decision_note, …)` · `fees_opening_balances(id, school_id, batch_id, student_id, academic_year_id, amount_paise ≠ 0 (±100000000), note, status check pending|applied|skipped, due_id, payment_id (applied ⇔ the matching one set), row; unique (school_id, student_id, academic_year_id) where applied)`. DELETE revoked, RLS on both. **Slice 17 (migration `fee_bank_reconciliation`):** `fees_bank_statements(id, school_id, file_name, file_sha256 unique per school, from_date, to_date, added, duplicates, uploaded_by, created_at)` · `fees_bank_lines(id, school_id, statement_id, row, value_date, amount_paise > 0, narration, reference, dedupe_key unique per school, status check unmatched|matched|explained (explained needs note), charges_paise ≥ 0, note, auto_matched, resolved_by, resolved_at, created_at)` · `fees_bank_matches(id, school_id, line_id, payment_id unique, cash_out_id unique (exactly one), amount_paise > 0, created_by, created_at)` · `fees_bank_explained(id, school_id, payment_id unique, cash_out_id unique (exactly one), note, created_by, created_at)`. DELETE revoked on statements and lines; UPDATE/DELETE on explanations; RLS on all four. See `docs/modules/fees.md`.

**Planned:**
`fees_heads(id, name, frequency, is_refundable)` · `fees_structures(id, academic_year_id, class_id?, category?, name)` · `fees_structure_items(structure_id, head_id, amount_paise, due_rule jsonb)` · `fees_concessions(id, student_id, head_id?, type, value, reason, approved_by)` · `fees_invoices(id, student_id, academic_year_id, period, total_paise, status, due_date)` · `fees_invoice_lines(invoice_id, head_id, amount_paise, concession_paise)` · `fees_payments(id, receipt_no, student_id, amount_paise, mode, reference, status, collected_by, collected_at, gateway_ref?, idempotency_key)` · `fees_payment_allocations(payment_id, invoice_line_id, amount_paise)` · `fees_refunds` · `fees_ledger_entries(id, student_id, kind, amount_paise, ref_type, ref_id, at)` ← append-only
Constraints: `fees_payments.idempotency_key` unique; **receipts never hard-deleted** (cancel = status + reversing ledger entry).

### communication (`comm_*`)

**Implemented (slice 1, migration `communication_notices`):** `comm_notices(id, school_id, title 1–150, body 1–5000, audience NoticeAudience all|roles|parents|sections, audience_roles text[] (role keys), audience_sections uuid[] (section ids; migration `notices_to_parents`), status NoticeStatus draft|published|archived, pinned, expires_on date, published_at, published_by, archived_at, created_by, updated_by, …)` index `(school_id, status, published_at DESC)` · `comm_notice_reads(school_id, notice_id, user_id, read_at)` PK `(notice_id, user_id)`. Both with RLS (ADR-020). See `docs/modules/communication.md`. Planned: attachments, scheduled publish, `comm_messages` · `comm_templates` · `comm_broadcasts(id, channel, template_id, audience, status, scheduled_at)` · `comm_deliveries(id, broadcast_id, to, status, provider_ref, cost_paise, error)` · `comm_ptm_slots/bookings`

### events (`evt_*`)

**Implemented (slice 1, migration `school_events`; slice 2 `event_audiences`):** `evt_events(id, school_id, title 3–120, description ≤1000, location ≤120, category text check ptm|exam|sports|cultural|trip|meeting|celebration|other, audience text check everyone|staff|sections, audience_sections uuid[] (1–100 iff sections), start_date, end_date (≥ start, ≤ 31 days), start_time, end_time (HH:MM; end needs start), created_by, updated_by, …)` index `(school_id, start_date)`; RLS. See `docs/modules/events.md`.

### admissions (`adm_*`)

`adm_enquiries` · `adm_applications(id, class_id, stage, data jsonb, score, decision)` · `adm_tests` · `adm_seat_matrix` · `adm_documents`

### certificates (`cert_*`)

`cert_templates(id, type, body, fields)` · `cert_issued(id, serial_no, student_id, type, data, issued_by, qr_token, status)`

### library (`lib_*`) · transport (`trn_*`) · hostel (`hst_*`) · inventory (`inv_*`) · health (`hlt_*`) · visitors (`vis_*`) · payroll (`pay_*`) · expenses (`exp_*`) · helpdesk (`hd_*`) · alumni (`alm_*`)

Defined in each `docs/modules/<key>.md` when the module starts (Phase 7+). Same conventions apply.

## 4. Indexing & performance

- Composite: `(academic_year_id, section_id)`, `(student_id, date)`, `(student_id, status)`.
- Trigram index on `students(name)` + `admission_no` for fast search (`pg_trgm`).
- Partition candidates (later): `audit_log`, `att_records`, `comm_deliveries` by month/year.
- Reports use read-optimised SQL views/materialised views refreshed by jobs.

## 5. Data lifecycle

- **Retention**: configurable per entity (e.g., audit 7 yrs, visitor logs 1 yr, deliveries 1 yr).
- **Erase/anonymise**: tooling driven by `@pii` tags; financial records retained as required by law.
- **Academic-year rollover**: copies structure (classes/sections/fee structures), creates `enrollments` for promoted students; never mutates past-year rows.
- **Backups**: nightly `pg_dump` + WAL archiving (when infra allows); monthly restore drill.

## 6. Migrations policy

Expand → backfill → contract across **separate releases**. No column drops/renames in the same deploy as code that stops using them. Every migration reviewed for lock risk (use `CONCURRENTLY`, batched backfills).
