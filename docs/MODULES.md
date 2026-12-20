# MODULES — Plug-in System & Feature Toggles

> Goal: **every feature is a module you can switch on/off from the Admin Panel**, and modules can be developed, tested, deployed (and later extracted) independently.

Architecture style: **modular monolith** (one deployable, strict internal boundaries). It behaves like microservices for _development & toggling_, without the ops cost. Extraction path is in `ARCHITECTURE.md §9`.

---

## 1. Two levels of toggles

| Level                  | Example                                      | Stored in      | Effect                                                                 |
| ---------------------- | -------------------------------------------- | -------------- | ---------------------------------------------------------------------- |
| **Module**             | `fees`, `library`, `hostel`                  | `module_state` | Routes, nav, jobs, widgets, permissions of the module appear/disappear |
| **Sub-feature (flag)** | `fees.online_payments`, `attendance.devices` | `feature_flag` | Individual capability inside an enabled module                         |

Rules:

1. **Core modules** (`core.*`) are `locked` — no toggle.
2. **Disable ≠ delete.** Data stays; UI and API return `403 MODULE_DISABLED`; background jobs pause.
3. **Dependencies are enforced.** You can't enable `fees` before `students`; you can't disable `students` while `fees` is on (UI shows the blocking list).
4. Every toggle is **audited** (who, when, before/after) and **instant** (cached registry invalidated via in-process event + DB `LISTEN/NOTIFY` for multi-instance).
5. Re-enabling restores everything exactly as it was.
6. **View only is separate from on/off.** While a school's EakPustak invoice is overdue, writes to the modules it pays for answer `403 MODULE_READ_ONLY` (ADR-026 (13)–(17)). A safety module sets `staysWritable: true` in its manifest; a single write that must keep working (a gateway webhook) sets `config: { worksReadOnly: true }` on its route.

## 2. Module manifest

Each module exports one manifest. The registry reads these at boot — no central switchboard to edit.

```ts
// apps/api/src/modules/fees/module.manifest.ts
import { defineModule } from '@usms/module-kit';

export default defineModule({
  key: 'fees',
  name: 'Fees & Payments',
  description: 'Fee structures, collection, receipts, dues, online payments',
  version: '1.0.0',
  group: 'money',
  icon: 'wallet',
  locked: false, // true for core.*
  defaultEnabled: false, // enabled during setup wizard
  dependsOn: ['students', 'academics'],
  optionalWith: ['communication'], // richer if present (e.g. reminders)

  permissions: [
    'fees:structure:read',
    'fees:structure:write',
    'fees:collection:create',
    'fees:receipt:cancel',
    'fees:report:read',
  ],

  flags: [
    { key: 'fees.online_payments', default: false, description: 'Pay via UPI/cards' },
    { key: 'fees.late_fine', default: true, description: 'Auto late fine' },
  ],

  settingsSchema: FeesSettingsSchema, // zod → renders settings form automatically

  routes: registerFeesRoutes, // (app) => void, mounted at /api/v1/fees
  jobs: registerFeesJobs, // queue workers, paused when disabled
  events: {
    publishes: ['fees.payment.received', 'fees.dues.generated'],
    subscribes: ['student.admitted', 'student.promoted', 'transport.route.assigned'],
  },
  widgets: ['fees.collection-today', 'fees.defaulters'], // dashboard tiles
});
```

Frontend counterpart:

```ts
// apps/web/src/modules/fees/module.client.ts
export default defineClientModule({
  key: 'fees',
  nav: [{ label: 'Fees', icon: 'Wallet', to: '/fees', permission: 'fees:collection:create' }],
  routes: () => import('./routes'), // lazy chunk, only loaded if enabled
  widgets: { 'fees.collection-today': () => import('./widgets/CollectionToday') },
  dashboard: () => import('./dashboard'), // "Waiting for you" lines and number tiles, loaded on the dashboard only
  commands: [{ id: 'fees.collect', label: 'Collect fee', shortcut: 'c f' }], // ⌘K; `quick` also puts it on the dashboard
});
```

## 3. Runtime flow

```mermaid
sequenceDiagram
  participant Admin
  participant UI as Admin Panel
  participant API as core.modules API
  participant DB as Postgres
  participant Reg as Module Registry (in-memory)
  participant Web as All Web Clients

  Admin->>UI: Toggle "Library" ON
  UI->>API: PATCH /api/v1/system/modules/library {enabled:true}
  API->>Reg: validate deps / permissions
  API->>DB: update module_state + audit_log (tx)
  API->>Reg: reload()  (+ NOTIFY for other instances)
  API-->>UI: 200 {module, effective flags}
  Web->>API: GET /api/v1/system/bootstrap (on focus / SSE "modules.changed")
  API-->>Web: enabled modules, nav, flags, permissions
  Web->>Web: rebuild nav + lazy routes
```

**Backend enforcement** (defence in depth):

- Fastify plugin per module is mounted **always**, but wrapped with `requireModule('<key>')` → `403 MODULE_DISABLED`.
- Permissions of a disabled module are excluded from the user's effective permission set.
- Queue workers check `registry.isEnabled(key)` before processing; jobs stay queued.
- Event subscriptions of disabled modules are skipped (events kept in outbox until re-enabled, configurable).

**Frontend enforcement**:

- `GET /system/bootstrap` returns `{ modules, flags, permissions, settings }`.
- Router is built from enabled client modules only; deep links to disabled modules → friendly "module is off" page (admins see "Enable it" button).

## 4. Data model (core.modules)

```
module_state   (key PK, enabled bool, version text, config jsonb,
                enabled_at, enabled_by, updated_at)
feature_flag   (key PK, module_key FK, enabled bool, rollout jsonb,   -- {roles:[], percent:100}
                schedule jsonb,                                       -- {from,to}
                updated_by, updated_at)
module_event_outbox (id, module_key, type, payload jsonb, created_at, processed_at)
```

## 5. Boundary rules (enforced by ESLint `boundaries` + CI)

1. A module may import **only** from: its own folder, `@usms/shared`, `@usms/module-kit`, and **public APIs** of modules in its `dependsOn` or `optionalWith` (`modules/<x>/index.ts`). An `optionalWith` module can be off: call its API only after `ctx.registry.isEnabled('<x>')`, and work without it (homework hides library links while Library is off).
2. **No deep imports** (`modules/fees/internal/*` from outside = CI failure).
3. **Cross-module reads** go through the other module's exported service functions, never its tables.
4. **Cross-module writes/side-effects** go through **events** (`events.publish('student.admitted', …)`).
5. **DB**: each module owns its tables (prefixed: `fees_*`, `lib_*`). Foreign keys allowed only to the **shared kernel** tables: `students`, `guardians`, `staff`, `classes`, `sections`, `academic_years`, `users`. Everything else references by ID without FK.
6. **Prisma**: one schema file per module under `prisma/schema/<module>.prisma`. Every table carries `school_id` with row-level security (ADR-020, `DATABASE.md §1`); module/flag state is per school.
7. **Frontend**: a module's pages/components/hooks stay in its folder; shared UI lives in `packages/ui`.
8. **No module reads another's feature flags directly** — use `ctx.modules.isEnabled('x')`.
9. **Platform-mediated plug-ins** — when a generic feature needs every module's data, modules _provide_ into the platform instead of the feature importing them: `ctx.search.provide(key, fn)` (⌘K), `ctx.imports.provide(handler)` (bulk import), `ctx.scopes` (own-class), `ctx.setup.step(def)` (setup guide for new schools). The platform skips providers whose module is switched off; each provider applies the caller's permissions and scopes itself.

## 6. Module lifecycle & versioning

- Each module has its own `CHANGELOG.md` and semver `version` in its manifest.
- Migrations are **additive** (expand/contract); a module's migrations run on boot for _all_ modules (schema always present), but only enabled modules expose behaviour.
- Breaking a module's public API → bump major + migration note in `docs/DECISIONS.md`.
- Seed data (default roles/permissions/flags) is idempotent and runs on enable.

## 7. Creating a new module (≈ 10 minutes)

```bash
pnpm gen:module library --group campus --depends students
```

Generates:

```
apps/api/src/modules/library/
  module.manifest.ts   index.ts (public API)   routes/  services/  repo/  events/  jobs/  __tests__/  README.md
apps/web/src/modules/library/
  module.client.ts     routes/  components/  hooks/  api/  widgets/
prisma/schema/library.prisma
docs/modules/library.md   (PRD stub — required before code)
```

Checklist is in `CONTRIBUTING.md §4`.

## 8. Admin Panel UX for modules

- **Modules page**: grid of cards grouped by category; toggle switch, status chip (On / Off / Needs setup / Update available), dependency chips, "Settings" drawer, "Docs" link.
- Toggling shows an **impact preview**: "Turning off _Fees_ hides: 14 pages, 3 dashboard widgets, 22 permissions. Data is kept."
- **Setup wizard** on first run: pick the modules the school needs → registry enables dependencies automatically.
- **Role-restricted modules**: enable for specific roles only (e.g., library visible to staff but not students yet).

## 9. Module catalog (keys, dependencies)

| Key                                                                                                                         | Depends on                       | Optional with                          | Group      |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------------------- | ---------- |
| `core.auth`, `core.rbac`, `core.settings`, `core.modules`, `core.audit`, `core.files`, `core.notifications`, `core.privacy` | —                                | —                                      | core 🔒    |
| `students`                                                                                                                  | `academics`                      | `certificates`, `communication`        | lifecycle  |
| `academics`                                                                                                                 | —                                | —                                      | academics  |
| `admissions`                                                                                                                | `students`, `academics`          | `fees`, `communication`                | lifecycle  |
| `certificates`                                                                                                              | `students`, `academics`          | —                                      | lifecycle  |
| `rte`                                                                                                                       | `students`, `academics`          | `fees`                                 | lifecycle  |
| `attendance`                                                                                                                | `students`, `academics`          | `communication`, `leave`               | academics  |
| `timetable`                                                                                                                 | `academics`, `staff`             | `leave`                                | academics  |
| `homework`                                                                                                                  | `students`, `academics`, `staff` | `communication`, `library`             | academics  |
| `diary`                                                                                                                     | `students`, `academics`, `staff` | `communication`, `homework`            | academics  |
| `exams`                                                                                                                     | `students`, `academics`          | `communication`                        | academics  |
| `fees`                                                                                                                      | `students`, `academics`          | `communication`, `transport`, `hostel` | money      |
| `payroll`                                                                                                                   | `staff`                          | `leave`, `expenses`                    | money      |
| `expenses`                                                                                                                  | —                                | `payroll`, `inventory`                 | money      |
| `staff`                                                                                                                     | —                                | —                                      | people     |
| `leave`                                                                                                                     | `staff`                          | `timetable`                            | people     |
| `communication`                                                                                                             | `students`                       | —                                      | comms      |
| `privacy` (capabilities exposed through locked `core.privacy`)                                                              | `students`, `guardians`          | `communication`                        | core 🔒    |
| `events`                                                                                                                    | —                                | `communication`                        | engagement |
| `gallery`                                                                                                                   | `events`                         | —                                      | engagement |
| `helpdesk`                                                                                                                  | `students`                       | `communication`                        | engagement |
| `alumni`                                                                                                                    | `students`                       | —                                      | engagement |
| `library`                                                                                                                   | `students`, `staff`              | `fees`                                 | campus     |
| `transport`                                                                                                                 | `students`                       | `fees`, `communication`                | campus     |
| `hostel`                                                                                                                    | `students`                       | `fees`                                 | campus     |
| `inventory`                                                                                                                 | —                                | `expenses`                             | campus     |
| `health`                                                                                                                    | `students`                       | —                                      | campus     |
| `visitors`                                                                                                                  | —                                | `students`                             | campus     |
| `reports`                                                                                                                   | —                                | (reads any enabled module's widgets)   | insight    |
| `data-tools`                                                                                                                | —                                | —                                      | tools      |
| `demo` (Phase 0 dummy, removable)                                                                                           | —                                | —                                      | engagement |

> `students` ↔ `academics`: classes/sections live in `academics` (shared kernel); `academics` is therefore a dependency of nearly everything and is enabled by the setup wizard.

## 10. Testing a module in isolation

- Unit tests: pure domain/services, no DB.
- Integration: Testcontainers Postgres, module mounted alone with its declared dependencies.
- **Toggle contract test** (auto-generated per module): enabled → routes 2xx; disabled → `403 MODULE_DISABLED`; data intact after re-enable.
- **Boundary test**: ESLint boundaries + dependency-cruiser in CI.
