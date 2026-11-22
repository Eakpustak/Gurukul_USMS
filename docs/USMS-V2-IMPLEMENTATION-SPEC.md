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
| Trigger | Automatic action | Guardrail |
|---|---|---|
| Import committed | Update records and emit entity events | Preview + explicit commit |
| Resource published | Notify assigned audience | Deduplicate recipients |
| Resource reaches expiry | Hide from student access | Preserve record and audit |
| Homework published | Show to assigned students | Validate enrollment scope |
| Notice published | Notify target audience | Respect preferences |
| Student promoted | Recalculate class-based resource access | Use promotion service |
| Export generated | Notify requester with expiring link | Permission check at generation and download |
| Background job fails | Retry with bounded backoff and expose failure | Idempotent handlers |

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
