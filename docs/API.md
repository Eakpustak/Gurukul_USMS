# API — Conventions & Endpoint Catalog (draft v0.1)

REST + OpenAPI 3.1, generated from Zod schemas. Base: `/api/v1`. Interactive docs at `/api/docs` (non-prod or admin-only in prod). Typed client generated into `packages/api-client`.

## 1. Conventions

| Topic       | Rule                                                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Versioning  | URL major (`/v1`); additive changes only inside a version                                                                                                                                        |
| Format      | JSON, `camelCase`, ISO-8601 dates (`2026-11-19`, `2026-11-19T09:30:00Z`)                                                                                                                         |
| IDs         | UUIDv7 strings                                                                                                                                                                                   |
| Money       | integer **paise** (`amountPaise`)                                                                                                                                                                |
| Auth        | `Authorization: Bearer <access>`; refresh via httpOnly cookie `usms_rt`                                                                                                                          |
| Pagination  | Cursor: `?limit=50&cursor=…` → `{ data, page: { nextCursor, hasMore } }` (offset allowed for admin tables: `?page=&pageSize=`)                                                                   |
| Filtering   | `?filter[classId]=…&filter[status]=active` · search `?q=` · sort `?sort=-createdAt`                                                                                                              |
| Sparse      | `?fields=id,name` (where supported)                                                                                                                                                              |
| Idempotency | `Idempotency-Key` header **required** on payment/collection POSTs                                                                                                                                |
| Concurrency | `ETag`/`If-Match` on editable resources (409 on conflict)                                                                                                                                        |
| Errors      | `application/problem+json` with stable `code`                                                                                                                                                    |
| Rate limits | per-IP + per-user; `429` + `Retry-After`                                                                                                                                                         |
| School      | Signed-in: the token's school (`sch` claim). Sign-in/refresh: `X-School: <slug>` header, else subdomain `<slug>.BASE_DOMAIN`, else `DEFAULT_SCHOOL`. A token at another school → `401` (ADR-020) |
| Request ID  | `X-Request-Id` in/out; logged & shown in error UI                                                                                                                                                |
| Module off  | `403 { code: "MODULE_DISABLED", module: "library" }`                                                                                                                                             |
| Permission  | `403 { code: "FORBIDDEN", required: "fees:receipt:cancel" }`                                                                                                                                     |
| Bulk        | `POST …/bulk` with `{ items: [] }` → per-item result array (207-style body, 200 status)                                                                                                          |
| Files       | Upload → `POST /files` (multipart) → returns `fileId`; downloads via short-lived signed URL                                                                                                      |

**Standard error codes:** `DEPENDENCY_ACTIVE` · `DEPENDENCY_MISSING` · `MODULE_LOCKED` · `VALIDATION_ERROR` · `UNAUTHENTICATED` · `FORBIDDEN` · `NOT_FOUND` · `CONFLICT` · `MODULE_DISABLED` · `FLAG_DISABLED` · `RATE_LIMITED` · `PAYMENT_FAILED` · `IDEMPOTENCY_REPLAY` · `INTERNAL`.

## 2. Platform endpoints

> **Implemented in Phase 0:** `/health`, `/ready`, `POST /auth/login|refresh|logout`, `GET|PATCH /me`, `GET /system/bootstrap`, `GET /system/modules[/:key]`, `PATCH /system/modules/:key`, `PATCH /system/flags/:key`, `GET /stream`, `GET /roles`, `GET /permissions`, `PUT /roles/:id/permissions`, `GET /audit-logs`. Extra error codes in use: `DEPENDENCY_ACTIVE` (with `blockedBy`), `MODULE_LOCKED`. Live spec: `apps/api/openapi.json` (regenerate with `pnpm openapi && pnpm gen:client`). Module details: `docs/modules/core-*.md`.
>
> **Phase 1 so far:** `GET|PATCH /settings/school`, `GET|POST /academic-years`, `PATCH /academic-years/:id`, `POST /academic-years/:id/current` (see `docs/modules/core-settings.md`). Bootstrap `settings` now includes `academicYear`. `academics`: `GET|POST /academics/classes`, `POST /academics/classes/quick-setup`, `PATCH|DELETE /academics/classes/:id`, `POST /academics/classes/:id/sections`, `PATCH|DELETE /academics/sections/:id`, `GET|POST /academics/subjects`, `POST /academics/subjects/starter`, `PATCH|DELETE /academics/subjects/:id`, `PUT /academics/classes/:id/subjects` (see `docs/modules/academics.md`). `students`: `GET|POST /students`, `GET /students/next-admission-no`, `GET /students/guardians?phone=`, `GET|PATCH /students/:id`, `PUT /students/:id/enrollment`, `POST /students/:id/guardians`, `PATCH|DELETE /students/:id/guardians/:guardianId`, `GET /students/promotion/preview`, `POST /students/promotion`, `POST /academics/rollover` (see `docs/modules/students.md`). `staff`: `GET|POST /staff`, `GET /staff/next-employee-code`, `GET /staff/roles`, `GET|PATCH /staff/:id`, `PUT /staff/:id/class-teacher`, `POST /staff/:id/access`, `PUT /staff/:id/access/roles`, `POST /staff/:id/access/reset|revoke`; core `POST /me/password` (see `docs/modules/staff.md`). Error code `PASSWORD_CHANGE_REQUIRED`. Files: `GET /files/:id?exp&sig[&dl=1]` (signed, no token); students `PUT|DELETE /students/:id/photo`, `POST /students/:id/documents`, `DELETE /students/:id/documents/:documentId`, `GET /students/id-cards?sectionId=` (see `docs/modules/core-files.md`). `data-tools`: `GET|PUT /settings/numbering[/admission]`; `GET /data/imports/templates/:entity` (`students`, `staff`), `GET|POST /data/imports`, `GET /data/imports/:id`, `POST /data/imports/:id/commit|cancel`, `GET /data/imports/:id/errors.csv` (see `docs/modules/data-tools.md`).
>
> **Phase 2 so far:** `attendance`: `GET /attendance/day`, `GET|PUT /attendance/sections/:sectionId/:date`, `GET /attendance/children/:studentId?month` (parent view), `GET /attendance/register/:sectionId?month` (monthly register), `GET /attendance/summary?month` (school month summary), `GET /attendance/my-class` (class-teacher view), `GET /attendance/students/:studentId/year?yearId=` (one student's year), `GET|POST /attendance/corrections`, `POST /attendance/corrections/:id/approve|reject|withdraw` (teacher correction requests), `GET|POST /attendance/leave-requests`, `GET /attendance/leave-requests/mine`, `POST /attendance/leave-requests/:id/approve|reject|withdraw` (see `docs/modules/attendance.md`). `core.notifications`: `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all` (see `docs/modules/core-notifications.md`). `communication`: `GET|POST /notices`, `GET /notices/manage`, `GET /notices/audiences`, `GET|PATCH|DELETE /notices/:id`, `POST /notices/:id/publish|archive|read`; audiences `all|roles|parents|sections` (see `docs/modules/communication.md`). `events`: `GET|POST /events`, `GET /events/audiences`, `GET|PUT|DELETE /events/:id` (see `docs/modules/events.md`). Parent portal: `GET /auth/methods`, `POST /auth/otp/request|verify`, `POST /auth/google` (staff and parents), `POST /auth/login` with `{ phone, password }`, `GET|PUT /settings/sign-in` (see `docs/modules/core-auth.md`); `POST /students/guardians/:guardianId/access[/revoke|/password]`, `GET /students/my-children` (see `docs/modules/students.md` §8d). Error code `SERVICE_UNAVAILABLE` (503) when phone sign-in isn't configured.
>
> **Phase 3 so far:** `fees`: `GET|POST /fees/heads`, `PATCH|DELETE /fees/heads/:id`, `GET /fees/structures?yearId=`, `PUT /fees/structures/:classId`, `GET /fees/plan?yearId=`, `POST /fees/installments`, `POST /fees/installments/quick-setup`, `PATCH|DELETE /fees/installments/:id`, `PUT /fees/plan/:headId`, `GET|POST /fees/concessions`, `POST /fees/concessions/:id/decide|cancel`, `GET /fees/students/:studentId`, `GET|PUT /fees/settings`, `GET|POST /fees/installments/:id/raise`, `GET /fees/students/:studentId/dues`, `GET|POST /fees/payments`, `GET /fees/payments/:id`, `GET /fees/payments/:id/receipt`, `POST /fees/payments/:id/clear|bounce|cancel`, `GET /fees/cashbook`, `POST /fees/cashbook/cash-outs|close`, `POST /fees/cashbook/closes/:id/approve|reopen`, `POST /fees/students/:studentId/dues/:dueId/fine-waivers`, `GET /fees/children/:studentId`, `GET /fees/children/:studentId/receipts/:paymentId`, `GET /fees/reports/collection`, `GET /fees/reports/defaulters`, `POST /fees/reminders`, `GET|PUT /fees/online/settings`, `POST /fees/online/settings/check`, `GET /fees/online/orders`, `GET /fees/children/:studentId/online`, `POST /fees/children/:studentId/online-orders`, `GET /fees/children/:studentId/online-orders/:orderId`, `POST /fees/children/:studentId/online-orders/:orderId/confirm`, `POST /fees/online/webhooks/:provider/:school` (signed, no session), `POST /fees/payments/:id/refund`, `GET /fees/dashboard`, `GET|POST /fees/adjustments`, `POST /fees/adjustments/:id/decide|cancel`, `GET|POST /fees/carry-forward`, `GET|POST /fees/refunds`, `POST /fees/refunds/:id/decide|pay|cancel`, `GET /fees/opening-balances`, `PATCH /fees/opening-balances/:id`, `POST /fees/opening-balances/:id/decide|cancel` (opening balances are imported through `/data/imports`, entity `fee_opening_balances`), `GET /fees/reconciliation`, `POST /fees/reconciliation/statements|rematch`, `POST /fees/reconciliation/lines/:id/match|reopen|explain`, `POST /fees/reconciliation/items/explain` (see `docs/modules/fees.md`). The planned `/fees/structures` list below is now per class.

> **Phase 4 so far:** `exams`: `GET|POST /exams`, `GET|PATCH|DELETE /exams/:id`, `PUT /exams/:id/classes/:classId/papers` (date sheets); `GET|PUT /exams/settings`, `GET /exams/:id/mark-sheets`, `GET|PUT /exams/papers/:paperId/sections/:sectionId/marks` (marks entry, slice 2), `POST /exams/papers/:paperId/sections/:sectionId/status` (submit → check → lock, slice 3), `GET /exams/grading`, `PUT /exams/grading/rules`, `POST /exams/grade-scales`, `PUT|DELETE /exams/grade-scales/:scaleId` (grading, slice 4), `GET|POST /exams/results`, `PUT|DELETE /exams/results/:resultId`, `GET /exams/results/:resultId/sheet?sectionId=` (results, slice 5), `POST /exams/results/:resultId/classes/:classId/publish`, `GET /exams/children/:studentId/results` (publishing and parents, slice 6), `GET|PUT /exams/report-cards/settings`, `PUT|DELETE /exams/report-cards/images/:image`, `GET|PUT /exams/results/:resultId/sections/:sectionId/remarks`, `GET /exams/results/:resultId/sections/:sectionId/report-cards.pdf?studentId=`, `GET /exams/children/:studentId/results/:resultId/report-card.pdf` (report cards, slice 7; see `docs/modules/exams.md`); `GET|POST /exams/co-scholastic`, `POST /exams/co-scholastic/starters`, `PUT|DELETE /exams/co-scholastic/:areaId`, `GET|PUT /exams/results/:resultId/sections/:sectionId/co-scholastic` (co-scholastic, slice 8); `GET|PUT /exams/hall-tickets/settings`, `GET /exams/:id/sections/:sectionId/hall-tickets.pdf?studentId=`, `GET /exams/children/:studentId/hall-tickets`, `GET /exams/children/:studentId/exams/:examId/hall-ticket.pdf` (hall tickets, slice 9); date sheet papers take `parts` and the marks grid takes `parts` per row (paper parts, slice 10). `timetable`: `GET|POST /timetable/bell-schedules`, `PUT|DELETE /timetable/bell-schedules/:id` (bell schedules, slice 1), `GET /timetable/sections/:sectionId/grid`, `PUT /timetable/sections/:sectionId/cells` (weekly grid, slice 2; `GET|POST /timetable/versions`, `PUT|DELETE /timetable/versions/:id`, `POST /timetable/versions/:id/publish` and `?versionId=` on bells and the grid: versions with a start date, slice 3; `GET /timetable/teacher-week`, `GET /timetable/today`: teacher views, slice 4; see `docs/modules/timetable.md`).

> **Platform console (ADR-025):** under `/api/v1/platform`, separate from every school route. The session is the httpOnly `usms_platform` cookie, and every call needs the header `X-USMS-Platform: 1`. Endpoints: `POST /login` (`{ email, password }` → `{ status: 'signed-in', operator }` or `{ status: 'totp', challenge }`), `POST /login/totp` (`{ challenge, code }`), `POST /logout`, `GET /me`, `POST /me/password`, `POST /me/totp/setup|enable|disable`, `GET|POST /schools` (a create returns the first Super Admin's temporary password once), `PATCH /schools/:id` (`{ name?, status? }`), `POST /schools/:id/delete` (`{ confirm, password, code? }`: closed now, erased after 30 days), `POST /schools/:id/restore`, `GET /services?schoolId=` (email / sms / google: platform default, the school's own, `inUse`), `PUT /services/:kind` (`{ schoolId?, settings, secret? }`, secret write-only), `DELETE /services/:kind?schoolId=`, `POST /services/:kind/test` (`{ schoolId?, to }`), `GET|POST /billing/products`, `PATCH /billing/products/:id` (packages / add-ons; prices in paise per student per year before GST; `status: archived`), `GET /billing/invoices?schoolId=` (newest first, plus `blocked: [{ schoolId, schoolName, reason }]`), `GET /billing/invoices/:id` (everything printed: supplier, bill-to, SAC, rate, lines, CGST / SGST / IGST, round off, total), `GET|POST /billing/invoices/:id/payments` (`{ mode: bank|upi|cheque, receivedOn, amountPaise, tdsPaise, reference, bankName?, instrumentDate?, note? }`; never more than owed, counting uncleared cheques; returns `{ balance, data }`), `POST /billing/payments/:id/clear` (`{ clearedOn }`, cheques), `POST /billing/payments/:id/void` (`{ reason }`). Invoices carry `balance: { status: unpaid|part|paid, paidPaise, tdsPaise, pendingPaise, balancePaise }`. `GET|PUT /billing/settings` (EakPustak's invoice details: `{ legalName, gstin, stateCode, address, email?, gstRateBp, sac, invoicePrefix }`; `settings: null` until set), `GET|PUT|DELETE /schools/:id/plan` (ADR-026: `{ packageId, packagePricePaise?, addons: [{ productId, pricePaise? }], freeModules, billingStartsOn, countMonth, countDay, billTo: { name, address, stateCode, gstin? }, note? }`, omitted prices keep the school's own or take the catalogue's), `GET /audit?limit=`. School lists carry counts only (students, staff, logins, modules on, last sign-in) and setup guide progress `{ done, total }`, and `plan` (`{ packageName, perStudentPaise }` or null).

| Method                | Path                                                                               | Notes                                                                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET                   | `/health`, `/ready`                                                                | unauthenticated, no `/api` prefix                                                                                                                                         |
| POST                  | `/auth/login` · `/auth/refresh` · `/auth/logout` · `/auth/logout-all`              |                                                                                                                                                                           |
| POST                  | `/auth/otp/request` · `/auth/otp/verify`                                           | parent phone OTP                                                                                                                                                          |
| POST                  | `/auth/password/forgot` · `/auth/password/reset`                                   |                                                                                                                                                                           |
| POST                  | `/auth/2fa/setup` · `/auth/2fa/verify`                                             |                                                                                                                                                                           |
| GET                   | `/me` · PATCH `/me`                                                                | profile, theme, locale                                                                                                                                                    |
| GET                   | `/system/bootstrap`                                                                | **enabled modules, flags, effective permissions, nav, settings** (one call on app load)                                                                                   |
| GET                   | `/system/modules` · GET `/system/modules/:key`                                     | admin                                                                                                                                                                     |
| PATCH                 | `/system/modules/:key`                                                             | `{ enabled, config?, roles? }` — dependency-checked                                                                                                                       |
| PATCH                 | `/system/flags/:key`                                                               | `{ enabled, rollout?, schedule? }`                                                                                                                                        |
| GET                   | `/stream`                                                                          | SSE                                                                                                                                                                       |
| GET/POST/PATCH/DELETE | `/roles`, `/roles/:id/permissions`, `/users`, `/users/:id/roles`                   |                                                                                                                                                                           |
| GET/PATCH             | `/settings/school`, `/settings/:scope`                                             |                                                                                                                                                                           |
| GET/POST/PATCH        | `/academic-years`, `/terms`, `/holidays`                                           |                                                                                                                                                                           |
| GET                   | `/audit-logs`                                                                      | filters: actor, entity, action, date                                                                                                                                      |
| POST                  | `/files` · GET `/files/:id/url`                                                    |                                                                                                                                                                           |
| GET                   | `/notifications` · POST `/notifications/:id/read` · POST `/notifications/read-all` | ✅ own inbox only, newest first, `{ data, page, unread }`; SSE `notification` after commit (see `docs/modules/core-notifications.md`)                                     |
| GET/PUT               | `/setup`                                                                           | setup guide for new schools: steps from enabled modules, done by data or marked by hand; hide/show (see `docs/modules/core-settings.md` §10a)                             |
| GET                   | `/search?q=`                                                                       | global search: `{type, id, title, subtitle, path, imageUrl}`; only enabled modules, each applying the caller's permissions and scopes (teachers: own-class students only) |

## 3. Module endpoints (catalog)

> Shape: `GET /x` list · `POST /x` create · `GET /x/:id` · `PATCH /x/:id` · `DELETE /x/:id` unless noted. Permission pattern `module:resource:action`.

**academics** — `/classes` `/sections` `/subjects` `/class-subjects` · `POST /academic-years/:id/rollover`

**students** — `/students` (+`/bulk-import`, `/export`) · `/students/:id/guardians` · `/students/:id/documents` · `/students/:id/timeline` · `POST /students/promote` · `POST /students/:id/status` · `/guardians`

**staff** — `/staff` (+`/bulk-import`) · `/staff/:id/documents`

**attendance** — ✅ `GET /attendance/day?date` · `GET|PUT /attendance/sections/:sectionId/:date` (past days: amend + reason) · `GET /attendance/children/:studentId?month` (parent, own children) · ✅ `/attendance/leave-requests` (parent asks; class teacher/office decide) · ✅ `GET /attendance/register/:sectionId?month` (monthly section register) · ✅ `GET /attendance/summary?month` (school month: % per section, below 75 %) · ✅ `/attendance/corrections` (teacher asks; office approves → amendment) · ✅ `GET /attendance/my-class` (class-teacher view) · `GET /attendance/reports/{daily,student}`

**timetable** — `/timetable/periods` `/timetable/slots` `/timetable/substitutions` · `GET /timetable/sections/:id` · `GET /timetable/teachers/:id`

**homework** — ✅ `GET /homework/options` · `GET /homework?sectionId&from&to` · `POST /homework` (tells the section's parents) · `PATCH|DELETE /homework/:id` · `GET /homework/children/:studentId` (parent, own children) (slice 1) · ✅ `GET /homework/:id/hand-ins` · `GET /homework/children/:studentId/:homeworkId` · `PUT …/hand-in` · `POST|DELETE …/hand-in/files[/:fileId]` · `POST …/hand-in/submit` (slice 2) · ✅ `PUT /homework/:id/hand-ins/:studentId/review` · `POST /homework/:id/hand-ins/:studentId/send-back` · `POST /homework/:id/close|reopen` · `POST /homework/:id/files` · `DELETE /homework/:id/files/:fileId` (slice 3) · ✅ `POST /homework/:id/resources` · `DELETE /homework/:id/resources/:resourceId` (link library material, slice 4; `docs/modules/homework.md §6`). Planned: materials

**library (digital resources v1)** — ✅ `GET /library/options` · `GET|POST /library/resources` (filters class, subject, category, status, q) · `GET|PATCH|DELETE /library/resources/:id` (delete = drafts) · `PUT /library/resources/:id/file` · `POST /library/resources/:id/publish|archive` · `GET /library/children/:studentId` (parent) (slice 1; `docs/modules/library.md §6`). Homework links: see **homework** slice 4. Planned: availability dates, version history, activity counts

**diary** — ✅ `GET /diary/options` · `GET /diary/page?sectionId&date` · `POST /diary/lines` (makes the day's draft page) · `PATCH|DELETE /diary/lines/:id` (published pages keep the earlier wording) · `POST /diary/pages/:id/publish` (tells the section's parents once) · `GET /diary/children/:studentId` (parent, last 7 days) (slice 1) · ✅ `POST /diary/pages/:id/ack` (ask parents to tap Seen) · `GET /diary/pages/:id/acks` · `POST /diary/children/:studentId/pages/:pageId/seen` (parent) (slice 2; `docs/modules/diary.md §6`).

**leave (staff)** — ✅ `GET /leave/options` · `GET|POST /leave/types` · `POST /leave/types/starters` · `PATCH /leave/types/:id` · `GET /leave/requests?staffId&status` · `GET /leave/balance?staffId` · `POST /leave/requests` (tells the principal) · `POST /leave/requests/:id/approve|decline|cancel` (slice 1; `docs/modules/leave.md §6`). Student leave is under **attendance**.

**exams** — `/exams` `/exams/:id/papers` `/exams/:id/marks` (grid PUT) · `POST /exams/:id/lock` `/publish` · `GET /exams/:id/report-cards` (PDF/zip) · `/exams/grade-scales` · `GET /exams/:id/hall-tickets`

**fees** — `/fees/heads` `/fees/structures` `/fees/concessions` · `GET /fees/students/:id/ledger` · `POST /fees/invoices/generate` · `POST /fees/payments` (idempotent) · `POST /fees/payments/:id/cancel` · `GET /fees/payments/:id/receipt` (PDF) · `POST /fees/online/orders` · `POST /fees/online/webhook` (signature-verified, no auth) · `GET /fees/reports/{collection,dues,defaulters,day-end}` · `POST /fees/reminders`

**communication** — `/notices` (+`/:id/read`) · `/broadcasts` (+`/:id/send`, `/deliveries`) · `/templates` · `/messages` · `/ptm/slots` `/ptm/bookings` · `POST /alerts/emergency`

**admissions** — `/admissions/enquiries` `/admissions/applications` (+`/:id/stage`, `/:id/convert`) · `/admissions/seat-matrix` · public: `POST /public/admissions/enquiry` (rate-limited, captcha)

**certificates** — `/certificates/templates` · `POST /certificates/issue` · `GET /certificates/:id/pdf` · public: `GET /public/verify/:token`

**leave / events / helpdesk / alumni / library / transport / hostel / inventory / health / visitors / payroll / expenses / reports / data-tools** — added per module doc when started. `reports`: `/reports/widgets/:key`, `/reports/saved`. `data-tools`: `GET /data/imports/templates/:entity` · `POST /data/imports` (create dry-run job) · `GET /data/imports/:id` (validation/progress/result) · `POST /data/imports/:id/commit` · `POST /data/imports/:id/cancel` · `GET /data/imports/:id/errors.csv` · `POST /data/exports` · `GET /data/exports/:id` · `GET /data/exports/:id/download` · `POST /data/bulk-actions/students` · `POST /data/backups` (Super Admin only).

## 4. Example payloads

**Bootstrap**

```json
{
  "user": { "id": "…", "name": "Meera Das", "roles": ["teacher"], "locale": "en", "theme": "dark" },
  "modules": [
    { "key": "students", "enabled": true, "version": "1.2.0" },
    { "key": "fees", "enabled": false }
  ],
  "flags": { "attendance.devices": false, "fees.online_payments": false },
  "permissions": ["students:profile:read:own-class", "attendance:session:mark:own-class"],
  "settings": {
    "school": { "name": "EakPustak Gurukul" },
    "academicYear": { "id": "…", "label": "2026-27" }
  }
}
```

**Collect fee**

```http
POST /api/v1/fees/payments
Idempotency-Key: 5f1b…
{ "studentId": "…", "mode": "UPI", "reference": "TXN123",
  "lines": [{ "invoiceLineId": "…", "amountPaise": 450000 }] }
→ 201 { "id": "…", "receiptNo": "R-2627-001284", "amountPaise": 450000, "status": "completed" }
```

**Toggle module**

```http
PATCH /api/v1/system/modules/library   { "enabled": true }
→ 200 { "key": "library", "enabled": true, "enabledDependencies": ["students"], "flags": { … } }
→ 409 { "code": "DEPENDENCY_ACTIVE", "blockedBy": ["fees"] }   // when disabling students
```

## 5. Webhooks & integrations (adapters)

Provider-agnostic interfaces so vendors are swappable: `PaymentGateway`, `SmsProvider`, `WhatsAppProvider`, `EmailProvider`, `PushProvider`, `StorageDriver`, `BiometricDevice`. Each adapter lives in its module's `integrations/` folder, configured via module settings + env secrets. `PaymentGateway` is built (fees slice 11, ADR-023): Razorpay, Cashfree and PhonePe PG (slice 18); per-school keys sealed at rest; webhooks at `/api/v1/fees/online/webhooks/:provider/:school`. Webhooks: verify signature → store raw event → process async → idempotent.

## 6. Contract workflow

1. Define Zod schema in `packages/shared` → 2. route uses it → 3. `pnpm openapi` emits `openapi.json` → 4. `pnpm gen:client` regenerates `packages/api-client` → 5. CI fails if the generated files are stale or if a breaking change lacks a version bump.
