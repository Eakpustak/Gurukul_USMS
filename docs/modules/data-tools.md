# Module: `data-tools` — Data import

- **Status:** In progress (Phase 1, slice 5) · spec: `docs/USMS-V2-IMPLEMENTATION-SPEC.md` §2, delivery steps 1–2
- **Phase:** 1 · **Version:** 0.1.0
- **Group:** tools · **On by default**
- **Depends on:** nothing. Entities plug in through `ctx.imports.provide()` (students, staff, fee opening balances); imports for a switched-off module are refused (`MODULE_DISABLED`).

## 1. Purpose

Bring a school's existing class lists in from Excel or CSV safely: download a template, upload, see a row-by-row check (dry run), then confirm. Nothing reaches the register until the user commits.

## 2. Users & stories

- As **Admin Staff**, I download a template that already lists our classes, fill it (or reuse our own sheet — common headers are recognised), and see exactly which rows will be added, skipped or need fixing.
- As **Admin Staff**, I download an error report that tells me row and column for each problem, fix those rows, and import them in a second file.

## 3. Scope

**In (0.1.0):** students import from `.xlsx` and `.csv` (≤ 2 MB, ≤ 2,000 rows), versioned template (`students-v1`), header aliases, dry run, duplicate policy (skip / report), commit with re-validation and idempotency key, error report, job history, expiry and purge.
**Done since:** staff import (`/staff/import`, matched by employee code). Fee opening balances (`/fees/opening-balances/import`, entity `fee_opening_balances`, fees slice 16): committing makes a batch the principal approves in fees, not records directly. Library books (`/library-books/import`, entity `library_books`, library-books slice 5): one row per copy, rows grouped into books by ISBN or title + author.
**Next:** manual column mapping, guardians-only imports, exports (filtered CSV/XLSX with scope and sensitive-field rules), background processing (pg-boss) for bigger files, "retry failed rows".
**Out (spec):** payments, exam results and attendance corrections are never bulk-imported generically.

## 4. Screens

| Screen                                             | Role(s)     | Notes                                                                                                                                                                               |
| -------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Import (`/students/import`, ⌘K, Students → Import) | Admin Staff | 1. Template (Excel/CSV, column guide) · 2. Upload + duplicate policy · 3. Summary, filter tabs, row results, error report, confirm. `?job=` survives refresh. Recent imports below. |

A sub-page of Students (no sidebar entry).

## 5. Data

`data_jobs` — `kind` (import), `entity` (students), `status` (validated → committing → committed | cancelled | expired | failed), `file_name`, `file_type`, `file_sha256`, `template_version`, `on_duplicate`, `rows` / `outcomes` (**personal data — set to NULL on commit, cancel, failure or expiry**), `issues` (row/column/code/message, never cell values), `summary`, `ignored_columns`, `result`, `idempotency_key` (unique), `requested_by`, `expires_at` (24 h), `committed_at`.

## 6. API (prefix `/api/v1/data`)

| Method | Path                                 | Permission                                                  | Notes                                                                                                       |
| ------ | ------------------------------------ | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| GET    | `/imports/templates/:entity?format=` | `data-tools:import:create` + the entity's manage permission | `xlsx` (drop-downs, text-formatted ID columns, "Read me" with this year's classes) or `csv` (header row).   |
| POST   | `/imports`                           | same                                                        | `{entity:'students', fileName, file (base64), onDuplicate: skip\|reject}` → job with per-row outcomes. 201. |
| GET    | `/imports`, `/imports/:id`           | `data-tools:job:read`                                       | History (no row data) / one job.                                                                            |
| POST   | `/imports/:id/commit`                | `data-tools:import:commit` + `students:student:manage`      | `{idempotencyKey}`. Re-validates against the register now; inserts valid rows in one transaction.           |
| POST   | `/imports/:id/cancel`                | `data-tools:import:create`                                  | Discards and purges.                                                                                        |
| GET    | `/imports/:id/errors.csv`            | `data-tools:job:read`                                       | Row, Column, Problem. Formula-safe cells.                                                                   |

## 7. Permissions

`data-tools:import:create`, `data-tools:import:commit`, `data-tools:job:read` → Admin Staff on new installs (Super Admin: all). Existing installs: grant from **Roles**.

## 8. Rules (who decides what)

- **Row rules live in the owning module** (an `ImportHandler`: columns, template version, `plan`, `commit`, optional Read-me sections). Students reuse the admission wizard's schema and staff reuse `StaffCreateSchema`, so imports and manual entry can never disagree. Upload/commit check the handler's own permission (e.g. `staff:staff:manage`) per request.
- Students are matched by **admission no. only**, never by name.
- Siblings: same guardian name + mobile → one guardian, across rows and the existing register.
- In-file duplicates (admission no., APAAR, PEN, section + roll) and clashes with the register are errors with the other row's number.
- Dates are day-first (`DD-MM-YYYY`, `DD/MM/YYYY`) or ISO; Excel date cells are read as dates; number-typed mobiles keep all digits.

## 9. File safety

`.xlsx`/`.csv` only (signature-checked); `.xls`, `.xlsm`/`.xlsb` and workbooks containing a VBA project are refused; zip-bomb guard (central-directory size ≤ 60 MB); formulas are never evaluated (cached value only); ≤ 60 columns; CSV decoded as UTF-8 with a Windows-1252 fallback.

## 12. Acceptance criteria (spec §10)

- [x] Versioned template per entity.
- [x] Invalid/oversized/malformed files rejected safely.
- [x] Dry run writes no business records.
- [x] Duplicate admission numbers detected (in file and in the register).
- [x] Commit requires permission and explicit confirmation; re-validates.
- [x] Repeated commit cannot create duplicates (idempotency key + single-commit state change).
- [x] Error report identifies row/column without cell values.
- [x] Audit and progress survive refresh (one `students.student.import` audit entry with job id, file hash, template version).
- [x] Checking a file (`data-tools.import.check`: entity, file hash, row counts — never cell values) and discarding it (`data-tools.import.cancel`) are audited, since uploaded rows hold personal data until commit, cancel or expiry.

## 14. Changelog

- 0.1.0 — student import from Excel/CSV with dry run, commit, error report and history.
