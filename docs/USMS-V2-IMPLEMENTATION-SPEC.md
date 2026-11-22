# USMS V2 — Feature Expansion & Implementation Specification

**Status:** Proposed implementation baseline  
**Scope:** Bulk data operations, digital library, lightweight learning workflows, notices, and operational automation  
**Compatibility:** Extends the existing modular-monolith architecture and module-toggle model. This document does not claim these features are implemented.

## 1. Product rules

1. Prefer one-screen tasks and sensible defaults over workflow builders.
2. Reuse existing modules (`core.files`, `core.notifications`, `students`, `academics`, `homework`, `communication`, `reports`, `data-tools`).
3. Keep physical library circulation separate from the digital resource library.
4. Class, section, subject and academic-year assignments must be enforced by the API.
5. Preview before irreversible or high-impact bulk actions.
6. Every write, import commit, export generation, publish/archive action and bulk operation is auditable.
7. Background work must be visible, cancellable where safe, retryable and idempotent.

## 2. Bulk import and export

### 2.1 Supported entities

**Initial P0:** students, guardians, staff. **P1:** classes/sections/subjects mapping, attendance (only after format and duplicate rules are finalized), fee opening balances (separate controlled import). Do not allow bulk import of payments, exam results or attendance corrections in the first release without dedicated reconciliation and approval rules.

### 2.2 Import user experience

1. Choose entity and download a versioned CSV/XLSX template.
2. Upload file; show detected columns and allow column mapping.
3. Validate without writing data (dry run).
4. Show total, valid, warning, error, duplicate, create/update/skip counts.
5. Show row-level errors with row number, field, code and readable message.
6. User confirms commit; server revalidates against current database state.
7. Show completion summary and downloadable error report.

### 2.3 Import safety

- Configure file size, row count and processing-time limits.
- Validate MIME type and file signature; reject macro-enabled files and formula execution.
- Treat spreadsheet cells as untrusted; neutralize formula injection on exports.
- Match students by admission number, staff by staff code; never match students by name alone.
- Duplicate policies are explicit: reject, skip or update only when allowed and selected.
- Never overwrite IDs, audit metadata, payment history or academic history through generic import.
- Commit uses an idempotency key and records file hash, template version, actor and options.
- Large jobs run in `pg-boss`; progress persists across page refresh.
- Retry only failed rows, not successful rows. Expire stale dry-run results and require revalidation.

### 2.4 Export

- Export current filtered data or a saved view; choose allowed columns and CSV/XLSX format.
- PDF is for formatted reports and printable lists, not raw data interchange.
- Apply identical row-level permissions and class scopes as list APIs.
- Exclude sensitive fields by default; require explicit permission and confirmation for sensitive exports.
- Large exports run asynchronously with expiring, short-lived download links.
- Audit filters, columns, row count, file hash, requester and download events.

### 2.5 Bulk actions

P1: assign class/section, promote through the existing promotion service, update lifecycle status, archive/restore. Preview affected count, require confirmation, return per-record outcomes and write audit entries. Never implement promotion as a raw `class_id` update.

## 3. Digital library

### 3.1 Boundary

The digital library is a searchable repository of school learning resources, not the physical book issue/return system. Use `core.files` for storage and `academics` for class/section/subject references.

### 3.2 Resource types

PDF, eBook/document, worksheet, notes, question paper, presentation, image and external learning link. Prioritize PDF and external links initially. Allow-list MIME types/extensions, scan uploads, enforce size limits and never serve uploaded files as executable content.

### 3.3 Resource metadata

- Required title; description; resource type; subject; academic year; uploader/owner.
- One or more class assignments and optional section assignments (no section means all sections in that class).
- Visibility: assigned students, assigned teachers or both.
- Status: draft, published, archived; optional `available_from` and `available_until`.
- Exactly one of `file_id` or validated `external_url`.
- Created/updated/published/archived timestamps and actor IDs.

### 3.4 Assignment semantics

- Assign to one or more classes, sections and optionally subjects.
- School-wide publication requires explicit permission.
- Resolve access against the student's active enrollment for the selected academic year.
- New students entering an assigned class gain access automatically; students leaving lose access according to enrollment history.
- Teachers default to their own classes/sections.
- Reuse resources in homework without duplicating files.
- File replacement creates a revision; do not silently mutate historical assignment evidence.

### 3.5 User experience

**Student:** Library page scoped to current class, search by title/subject/type, PDF preview, download only when permitted, clear empty state.  
**Teacher:** upload/add link, metadata, multi-select class/section/subject, draft/publish, edit/archive own resources, attach existing resource to homework.  
**Admin/Librarian:** manage permitted resources, filter by uploader/class/status, publish for school and view aggregate usage.

### 3.6 Lightweight automation

- Publishing creates deduplicated in-app notifications for the targeted audience.
- Scheduled publication/expiry uses background jobs.
- Expired resources become unavailable without deleting records.
- Assignment changes invalidate caches and update access immediately.
- Reuse existing notification preferences and delivery engine.
- No approval workflow by default; restrict publishing only through permission.

## 4. Homework and notices integration

Homework reuses its existing module: teacher chooses class, section, subject, due date and instructions; attaches a file or library resource; students submit text/files; teacher reviews and gives feedback. Notices reuse `communication`: target school/classes/sections/roles/individuals, support draft/publish/schedule/expiry, use `core.files` attachments and existing read receipts/notifications. Do not create parallel engines.

## 5. Automation catalogue

| Trigger                 | Automatic action                              | Guardrail                                   |
| ----------------------- | --------------------------------------------- | ------------------------------------------- |
| Import committed        | Update records and emit entity events         | Preview + explicit commit                   |
| Resource published      | Notify assigned audience                      | Deduplicate recipients                      |
| Resource reaches expiry | Hide from student access                      | Preserve record and audit                   |
| Homework published      | Show to assigned students                     | Validate enrollment scope                   |
| Notice published        | Notify target audience                        | Respect preferences                         |
| Student promoted        | Recalculate class-based resource access       | Use promotion service                       |
| Export generated        | Notify requester with expiring link           | Permission check at generation and download |
| Background job fails    | Retry with bounded backoff and expose failure | Idempotent handlers                         |

No generic visual workflow builder is in scope. These predefined event-driven rules are testable and visible to administrators.

## 6. Data model additions (Prisma-level proposal)

### `library_resource`

`id`, `school_id`, `title`, `description`, `resource_type`, nullable `subject_id`, `academic_year_id`, nullable `file_id`, nullable `external_url`, `status`, `visibility`, `available_from`, `available_until`, `created_by`, `published_by`, `published_at`, `archived_at`, timestamps and soft-delete fields. Enforce exactly one of `file_id` or `external_url`. Index school/status/year, school/subject and title search.

### `library_resource_assignment`

`id`, `resource_id`, `class_id`, nullable `section_id`, `academic_year_id`, `created_by`, `created_at`. Unique resource/class/section/year; handle null-section uniqueness in schema or service logic.

### `library_resource_revision`

`id`, `resource_id`, `file_id`, `revision_number`, `created_by`, `created_at`, `change_note`; unique resource/revision.

### `data_job`

`id`, `school_id`, `job_type` (import/export/bulk_action), `entity`, `status`, `requested_by`, `idempotency_key`, source/result file IDs, options/filters/column JSON, row counters, error summary, start/completion/expiry timestamps. Unique school/idempotency key when present.

### `data_job_row_error`

`id`, `job_id`, `row_number`, `field`, `error_code`, `message`, redacted `raw_value`; index job/row. Use existing `core.files`; never store file bytes in Postgres. Confirm current tenancy and naming conventions before migration.

## 7. API contract additions

All routes under `/api/v1`; define Zod schemas in shared contracts and generate OpenAPI.

**Data tools:** `GET /data/imports/templates/:entity`; `POST /data/imports` (dry-run); `GET /data/imports/:id`; `POST /data/imports/:id/commit`; `POST /data/imports/:id/cancel`; `GET /data/imports/:id/errors.csv`; `POST /data/exports`; `GET /data/exports/:id`; `GET /data/exports/:id/download`; `POST /data/bulk-actions/students`.

**Digital library:** `GET/POST /library/resources`; `GET/PATCH/DELETE /library/resources/:id`; `PUT /library/resources/:id/assignments`; `POST /library/resources/:id/publish`; `POST /library/resources/:id/archive`; `GET /library/my-resources`; `GET /library/resources/:id/file-url`; `GET /library/reports/activity`.

Never accept arbitrary storage paths. Return short-lived signed URLs only after authorization. Validate external URLs and block private, loopback, link-local and metadata-service destinations to reduce SSRF risk; avoid server-side fetching unless a hardened fetcher is implemented.

## 8. Permissions

Add `data-tools:import:create`, `data-tools:import:commit`, `data-tools:export:create`, `data-tools:job:read`, `data-tools:bulk-action:execute`, `library:resource:read`, `library:resource:create`, `library:resource:update`, `library:resource:publish`, `library:resource:delete`, `library:resource:assign`, `library:activity:read`. Enforce scopes in repository queries and again when resolving file URLs. Students only see published resources assigned to active enrollment or explicitly shared school-wide. Teachers manage resources within `own-class`; broader publishing needs explicit permission. Exports use identical scopes and sensitive-field allow-lists.

## 9. UI navigation

- **Admin:** Data Tools (Import, Export, Job History); Digital Library (All Resources, Assignments, Activity); quick actions for Import Students, Export Students, Upload Resource, Publish Notice.
- **Teacher:** My Classes → Library Resources and Homework; upload defaults to assigned class/section.
- **Student:** Learning → Digital Library, Homework, Notices; library defaults to current class/year.
  Use tabs and contextual actions; do not add a top-level nav item for every small operation.

## 10. Acceptance criteria

### Bulk import

- [ ] Versioned template per supported entity.
- [ ] Invalid/oversized/malformed files rejected safely.
- [ ] Dry run writes no business records.
- [ ] Duplicate admission numbers detected.
- [ ] Commit requires permission and explicit confirmation.
- [ ] Repeated commit cannot create duplicates.
- [ ] Error report identifies row/field without leaking sensitive values.
- [ ] Audit and progress survive refresh.

### Bulk export

- [ ] Filters and columns match output.
- [ ] No records outside caller scope.
- [ ] Sensitive fields omitted by default.
- [ ] Spreadsheet formula injection neutralized.
- [ ] Download expires and is re-authorized.
- [ ] Request and download audited.

### Digital library

- [ ] Teacher uploads PDF and assigns one or more authorized classes.
- [ ] Student sees resource only when enrollment matches.
- [ ] Section assignment does not leak to other sections.
- [ ] Draft/archived resources hidden from students.
- [ ] Scheduled availability/expiry survives restart.
- [ ] File URL is short-lived and access-controlled.
- [ ] Homework can link resource without re-upload.
- [ ] Publish/assignment changes audited; notifications deduplicated.

### Delivery quality

- [ ] Mobile layout at 360 px; loading/empty/error/denied states.
- [ ] Unit, integration, authorization and end-to-end tests pass.
- [ ] Additive/reversible migrations; OpenAPI and changelog updated.
- [ ] Feature flags remain off until each slice is complete.

## 11. Delivery sequence

1. Data job model, template download, student CSV dry-run and commit.
2. XLSX, guardians/staff import, row-level errors and job history.
3. Filtered CSV/XLSX exports with scope enforcement and audit.
4. Library metadata, file upload and class/section assignments.
5. Student library view, PDF preview, signed download and search.
6. Publish notifications, scheduling/expiry and homework integration.
7. Bulk student actions and saved export presets.

Ship each slice behind its module/feature flag. Do not implement the whole scope in one oversized PR.

## 12. Daily school operations and parent/teacher portals

### 12.1 Daily diary and circular acknowledgement

- A teacher can post a daily class diary entry containing classwork, homework summary, reminders and an optional attachment.
- Entries target a class/section and academic date; corrections create an edit history rather than erasing the original.
- Parents see only their linked child's class/section entries. Teachers see only assigned classes unless granted broader access.
- Circulars can require acknowledgement. Store guardian, child, circular version, acknowledgement timestamp and channel; reminder jobs are deduplicated.
- Do not treat a read receipt as legally valid consent. Consent forms need explicit purpose, notice version, guardian identity verification and affirmative action.

### 12.2 Parent portal minimum useful scope

- Multi-child switcher backed by verified guardian-student relationships.
- Attendance, timetable, daily diary, homework, digital library, published results, fee ledger/receipts, leave requests, PTM booking and notices.
- Transport information only when transport is enabled; pickup authorisation only when visitor/gate controls are enabled.
- Guardian contact correction requests enter an admin review queue; parents cannot directly overwrite identity or finance records.
- Parent-facing complaint/grievance status and communication history.

### 12.3 Teacher workspace

- Today's timetable/classes, attendance shortcuts, homework/learning resources, pending marks and notices.
- Daily teaching diary, lesson plans, chapter progress, substitution board and class-level student notes.
- Student notes must have explicit visibility (private staff note vs parent-visible remark) and separate permissions.
- Avoid a separate workflow engine: use existing attendance, homework, exams, library and notification modules.

## 13. Assessment and academic quality

- Add a question bank with subject, class, chapter, learning-outcome, question-type, difficulty, marks and source metadata.
- Paper builder supports templates, section/marks constraints, manual selection and printable output. Random selection is optional and deterministic once a paper is generated.
- Assessment records distinguish raw marks, grade mapping, weightage and published result; preserve the grading-rule version used for each result.
- Competency and holistic-progress fields are configurable by school/board. Do not hardcode CBSE/ICSE/Odisha rules or infer a student's ability from opaque scores.
- Remedial groups are teacher-created or teacher-approved; recommendations are advisory and explainable.

## 14. Finance and office operations

- Add a daily cashbook with opening balance, collections, refunds, expenses, closing balance, cashier and counter; enforce a close/reopen permission and audit reason.
- Reconcile UPI/bank gateway settlements against payment records using provider reference + amount + date. Unmatched items go to an exception queue; never silently mark a payment paid based only on a client callback.
- Support multiple counters/cashier shifts, configurable receipt series, fee waiver/refund approvals and fee-dispute tickets.
- Add fee ageing and collection reports. Department budgets, purchase requests, vendor quotes, asset register and depreciation are later finance/admin slices.
- Keep payments append-only/ledger-based. Corrections use reversal/adjustment entries, never destructive edits to settled transactions.

## 15. India-specific configuration and data governance

- Board, grading, promotion, academic calendar, holidays, language and report-card formats are configuration, not hardcoded conditionals.
- Store UDISE+, APAAR/ABC and PEN identifiers only when the school has a defined purpose and lawful basis. Do not collect full Aadhaar by default; current data model's `aadhaar_last4`-only rule remains the baseline.
- UDISE+ and other government exports must be schema-versioned and validated against the official format in force at implementation time. Do not claim government integration merely because a CSV export exists.
- Track RTE seats/concessions, scholarships, TC/migration records and affiliation documents only to the extent required by the pilot school.
- Add a consent register with purpose, notice version, guardian verification, evidence, collection channel, timestamp and withdrawal. A notice acknowledgement is not a substitute for consent.
- Add data correction, portability/export and erasure/anonymisation request handling with identity checks, legal-retention checks and audit history. Do not automatically erase accounting, statutory or dispute records that must be retained.
- Add field-level/sensitive access logs for health, discipline and restricted family records; retention policies and backup/restore drills are operational requirements.

## 16. Access-control additions

Suggested permission families (exact keys to be added to the permission registry):

- `diary:entry:read|create|update|publish` with own-class scope; `communication:acknowledgement:read|record`.
- `parent-portal:child:read` constrained to verified guardian links; `guardian:contact-correction:create` and `guardian:contact-correction:approve`.
- `exams:question:manage`, `exams:paper:build`, `exams:competency:manage` with subject/class scopes.
- `fees:cashbook:read|close|reopen`, `fees:reconciliation:read|resolve`, `fees:waiver:approve`, `fees:dispute:manage`.
- `privacy:consent:read|record|withdraw`, `privacy:request:create|review|complete`, `privacy:sensitive-access:read`.
- `visitors:gate-pass:read|create|approve` and `visitors:pickup:verify`.
  Permission keys are illustrative; keep the existing `module:resource:action` convention and apply scopes in repository queries.

## 17. API additions (proposal)

- Diary: `GET/POST /diary/entries`, `PATCH /diary/entries/:id`, `POST /diary/entries/:id/publish`.
- Acknowledgements: `POST /communication/circulars/:id/acknowledgements`, `GET /communication/circulars/:id/acknowledgements` (staff-scoped).
- Guardian requests: `POST /guardians/me/contact-corrections`, `GET /admin/guardian-corrections`, `POST /admin/guardian-corrections/:id/decision`.
- Question bank/papers: `GET/POST /exams/questions`, `POST /exams/papers`, `POST /exams/papers/:id/finalize`.
- Cashbook/reconciliation: `GET/POST /fees/cashbook/sessions`, `POST /fees/cashbook/sessions/:id/close`, `GET /fees/reconciliation/exceptions`, `POST /fees/reconciliation/exceptions/:id/resolve`.
- Privacy: `GET/POST /privacy/consents`, `POST /privacy/requests`, `POST /privacy/requests/:id/review`, `POST /privacy/requests/:id/complete`.
- Gate: `POST /visitors/pickup/verify`, `GET/POST /visitors/gate-passes`.
  All endpoints require Zod validation, permission checks, idempotency where applicable, audit events and OpenAPI updates.

## 18. Additional data entities (proposal only)

- `diary_entry`, `diary_entry_revision`, `circular_acknowledgement`.
- `guardian_contact_correction_request`, `guardian_pickup_authorisation` (valid-from/to, authorised person, relationship, verification status, created-by).
- `question_bank_item`, `question_bank_tag`, `exam_paper`, `exam_paper_item`, `grading_rule_version`.
- `cashbook_session`, `cashbook_entry`, `settlement_batch`, `reconciliation_exception`, `fee_dispute`.
- `consent_record`, `consent_notice_version`, `privacy_request`, `retention_policy`, `sensitive_access_event`.
- `purchase_request`, `vendor_quote`, `asset_record`, `department_budget` (later phase).
  Use existing school/academic-year conventions, foreign keys, indexes and audit hooks; finalize schema only after checking the current Prisma model and module ownership.

## 19. Prioritisation and explicit non-goals

**Release-critical:** core setup, student/staff records, safe import/export, attendance, notices, parent portal basics, fees/receipts/reconciliation, digital library, homework, exams/results, consent and backup/restore.
**Next:** diary, circular acknowledgements, teacher productivity, question bank/paper builder, pickup authorisation, privacy requests, cashbook, scholarship/RTE tracking and government export packs.
**Later:** budgeting/procurement/assets, transport GPS, physical library circulation, hostel, alumni, helpdesk and advanced analytics.
**Do not build now:** generic visual workflow builder, microservices, AI-generated decisions, face recognition, native apps before a proven PWA, or multi-tenant SaaS before the single-school product is stable.

## 20. Expanded acceptance criteria

- [ ] Parent can switch only among verified linked children; all endpoints enforce the same relationship.
- [ ] Diary entries are scoped by active class/section and preserve revision history.
- [ ] Circular acknowledgement is distinct from explicit consent and is versioned.
- [ ] Guardian contact changes require review; pickup permissions have expiry and gate verification.
- [ ] Question paper finalization freezes its selected questions and grading-rule version.
- [ ] Cashbook cannot close with unexplained imbalance unless an authorized override records a reason.
- [ ] Settlement exceptions require authorized resolution and create ledger adjustments, never destructive payment edits.
- [ ] Consent withdrawal and privacy requests are tracked; statutory retention exceptions are documented.
- [ ] Sensitive access is logged; full Aadhaar is not collected by default.
- [ ] Board/government exports are versioned, tested against current official templates and clearly labelled by format/version.
- [ ] Backup restore is tested in a clean environment before production launch.
