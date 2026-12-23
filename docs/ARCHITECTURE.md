# ARCHITECTURE — EakPustak Gurukul

> Style: **Modular monolith**, microservice-ready. One deployable, many strictly-bounded modules, each toggleable at runtime. Status: Draft v0.1.

---

## 1. Tech stack

| Layer          | Choice                                                                                        | Why                                      |
| -------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Language       | **TypeScript** everywhere                                                                     | One language, shared types               |
| Monorepo       | **pnpm workspaces + Turborepo**                                                               | Fast installs, cached builds             |
| Web            | **React 19 + Vite + TypeScript**                                                              | Fast DX, SPA/PWA                         |
| Routing / data | **TanStack Router + TanStack Query**                                                          | Type-safe routes, caching, optimistic UI |
| Tables / forms | **TanStack Table**, **react-hook-form + Zod**                                                 | Strong data tables, shared validation    |
| Styling        | **Tailwind CSS v4** + CSS-variable design tokens                                              | Themeable, fast                          |
| UI primitives  | **Radix UI / shadcn-style** components in `packages/ui` + curated **21st.dev**-style patterns | Accessible, copy-paste ownership         |
| Motion         | **Motion (Framer Motion)**                                                                    | Micro-interactions                       |
| Icons / misc   | lucide-react, cmdk, sonner, vaul                                                              | ⌘K, toasts, drawers                      |
| API            | **Fastify** + `fastify-type-provider-zod`                                                     | Fast, schema-first, typed                |
| API contract   | **REST + OpenAPI 3.1** (generated from Zod)                                                   | Docs + generated typed client            |
| Validation     | **Zod** (shared in `packages/shared`)                                                         | Single source of truth                   |
| DB             | **PostgreSQL 17**                                                                             | Relational, JSONB, LISTEN/NOTIFY         |
| ORM            | **Prisma** (multi-file schema, one file per module)                                           | Productivity + migrations                |
| Jobs / queue   | **pg-boss** (Postgres-backed)                                                                 | No Redis needed initially                |
| Realtime       | **SSE** (server-sent events)                                                                  | Simple, proxy-friendly                   |
| Auth           | JWT access + rotating refresh (httpOnly cookie), **argon2id**                                 | Secure & stateless-ish                   |
| Files          | Local volume → **S3-compatible** (MinIO / R2 / S3)                                            | Swap by env var                          |
| PDF            | Server-side **Playwright/Chromium** or `@react-pdf/renderer`                                  | Receipts, report cards, certificates     |
| Observability  | **pino** logs, Sentry, `/health` + `/ready`, OpenTelemetry (later)                            |                                          |
| Testing        | Vitest, Testcontainers, Playwright (e2e), MSW                                                 |                                          |
| CI/CD          | GitHub Actions → Docker images → Compose on VPS                                               |                                          |

> README says "Redis/object storage when a real feature requires them" — we follow that: **no Redis in v1** (pg-boss + in-memory cache). Add Redis when we need cross-instance cache/rate-limit or sockets.

## 2. System context

```mermaid
flowchart LR
  subgraph Users
    A[Admin / Office]:::u
    T[Teacher]:::u
    P[Parent / Student PWA]:::u
  end
  subgraph USMS["USMS (Docker Compose)"]
    W[Web SPA / PWA<br/>React + Vite]
    API[API<br/>Fastify + Modules]
    Q[(pg-boss jobs)]
    DB[(PostgreSQL)]
    F[(File storage)]
  end
  A --> W
  T --> W
  P --> W
  W -- REST/OpenAPI + SSE --> API
  API --> DB
  API --> Q
  Q --> DB
  API --> F
  API -- webhooks/API --> PG[Payment Gateway]
  API -- API --> SMS[SMS / WhatsApp / Email]
  PG -- webhook --> API
  classDef u fill:#1c1c2a,stroke:#6c5ce7,color:#fff;
```

## 3. Container view

| Container            | Tech                      | Responsibility                                                                               |
| -------------------- | ------------------------- | -------------------------------------------------------------------------------------------- |
| `web`                | React SPA served by nginx | UI, PWA, lazy-loaded module chunks                                                           |
| `api`                | Node 22 + Fastify         | REST API, module registry, auth, SSE, workers (same process in v1; separable via `WORKER=1`) |
| `db`                 | Postgres 17               | All data, queue tables, outbox                                                               |
| `storage` (optional) | MinIO                     | Files (docs, photos, PDFs)                                                                   |
| `proxy` (prod)       | Caddy / Traefik           | TLS, compression, rate limit                                                                 |

## 4. Repository layout (target)

```
Gurukul_USMS-main/
├─ apps/
│  ├─ api/                         # Fastify server
│  │  ├─ src/
│  │  │  ├─ main.ts                # boot: config → db → registry → http
│  │  │  ├─ platform/              # cross-cutting (NOT business modules)
│  │  │  │  ├─ config/  logger/  errors/  http/  db/  events/  queue/  sse/
│  │  │  │  └─ registry/           # module registry & guards
│  │  │  ├─ platform-admin/        # EakPustak operator console API, /api/v1/platform (ADR-025)
│  │  │  └─ modules/
│  │  │     ├─ core-auth/ core-rbac/ core-settings/ core-modules/ core-audit/ core-files/ core-notifications/
│  │  │     └─ students/ academics/ attendance/ fees/ exams/ ... (one folder each)
│  │  ├─ prisma → ../../prisma (symlink or config)
│  │  └─ Dockerfile
│  └─ web/
│     ├─ src/
│     │  ├─ app/                   # shell: providers, router, layout, command palette
│     │  ├─ modules/<key>/         # routes, components, hooks, api, widgets, module.client.ts
│     │  └─ lib/                   # client utils, auth, query client
│     ├─ public/                   # PWA manifest, icons
│     └─ Dockerfile
├─ packages/
│  ├─ shared/                      # Zod schemas, DTO types, enums; permission keys in permission-keys/ (no Zod, so the web shell can read them)
│  ├─ module-kit/                  # defineModule(), types, test helpers
│  ├─ ui/                          # design system (tokens, components)
│  ├─ api-client/                  # generated typed client (from OpenAPI)
│  └─ config/                      # eslint, tsconfig, prettier, tailwind preset
├─ prisma/
│  ├─ schema/                      # base.prisma + <module>.prisma per module
│  ├─ migrations/
│  └─ seed/                        # per-module idempotent seeders
├─ docs/                           # you are here
├─ tools/                          # gen:module, scripts
├─ docker-compose.yml  docker-compose.prod.yml
├─ turbo.json  pnpm-workspace.yaml  package.json
└─ .env.example
```

> ⚠️ When `packages/*` arrive, Docker build **context moves to repo root** (`context: .`, `dockerfile: apps/api/Dockerfile`) because the apps depend on workspace packages. (ADR-009)

## 5. Backend architecture

### 5.1 Layering inside a module

```
routes/      HTTP only: parse (Zod) → call service → map response. No business logic.
services/    Use-cases & business rules. Pure TS, receives deps via ctx.
repo/        Prisma queries for this module's tables only.
events/      publishers + subscribers (typed event contracts).
jobs/        queue workers & schedulers.
index.ts     PUBLIC API of the module (the only thing other modules may import).
```

### 5.2 Request lifecycle

```
Request → requestId → rate-limit → auth(JWT) → loadUser+permissions
        → requireModule(key) → requirePermission(perm, scope)
        → Zod validate → route handler → service (tx) → repo
        → audit hook (writes) → serialize → problem+json on error
```

### 5.3 Module registry

Boots all manifests → validates dependency graph (no cycles) → reads `module_state` → exposes `registry.isEnabled(key)`, `registry.flags(key)`, `registry.list()`. Reloads on toggle (`LISTEN/NOTIFY` for multi-instance). Details: `MODULES.md`.

### 5.4 Events (in-process, outbox-backed)

- Typed contracts in `packages/shared/events`. `publish(type, payload)` writes to **`event_outbox` in the same DB transaction**, then a dispatcher delivers to subscribers (at-least-once, idempotent handlers).
- Why: guarantees no lost side-effects, and later the dispatcher can push to a broker (NATS/Redis Streams) if a module is extracted.
- Example: `student.admitted` → `fees` creates fee plan; `communication` sends welcome; `library` creates member.

### 5.5 Background jobs

`pg-boss` queues per module (`fees.reminders`, `communication.sms`, `reports.scheduled`). Cron-like schedules registered by the module manifest; paused when module disabled.

**Today (ADR-022):** daily jobs run on a small in-process scheduler (`platform/scheduler`, `ctx.scheduler.daily(...)`) with a `scheduled_runs` claim row per school, job and IST day, so they run once across instances. First user: `fees.reminders` (09:00 IST). It moves onto pg-boss when platform jobs land.

### 5.6 Realtime

SSE `/api/v1/stream` (auth'd): `notification`, `modules.changed`, `attendance.updated`, `payment.received`. Client auto-reconnects with `Last-Event-ID`.

### 5.7 Errors

RFC 9457 `application/problem+json`:

```json
{
  "type": "https://usms.dev/errors/MODULE_DISABLED",
  "title": "Module disabled",
  "status": 403,
  "code": "MODULE_DISABLED",
  "detail": "Library is switched off.",
  "requestId": "01JC…",
  "errors": []
}
```

### 5.8 Config

Zod-validated env at boot (fail fast). Secrets only via env/secret store. `.env.example` is the contract.

## 6. Frontend architecture

- **App shell** (sidebar, topbar, ⌘K, theme, toasts) built from `/system/bootstrap`.
- **Module client manifests** register nav, routes (lazy), widgets, commands. Disabled modules → chunk never downloaded.
- **Server state**: TanStack Query with typed client from OpenAPI; optimistic updates + undo toasts.
- **Forms**: RHF + Zod schema imported from `packages/shared` (same rules as server).
- **Tables**: one `<DataTable>` abstraction (server pagination, column visibility, saved views, CSV export).
- **Permissions**: `<Can perm="fees:receipt:cancel">` + `useCan()`; server is still the source of truth.
- **PWA**: Workbox, app manifest, offline shell, read-cache for notices/attendance/timetable; install prompt for parents. *Not built yet:* only the manifest ships, with no service worker; the Android app (ADR-030) came first. Carried from the Phase 2 exit check.
- **i18n**: `i18next`, namespaces per module, English/Hindi/Odia.
- **Performance**: route-level code-split, image lazy-load, virtualised long lists, bundle budgets in CI.

## 7. Data architecture

- Postgres, UUIDv7 primary keys, `created_at/updated_at/deleted_at` (soft delete where needed), `created_by/updated_by`.
- Money as **integer paise** (`bigint`) — never floats.
- Academic-year scoped tables carry `academic_year_id`.
- Table prefix per module; shared-kernel tables unprefixed (see `MODULES.md §5`).
- Full model: `DATABASE.md`.
- Migrations: **expand → migrate → contract**; never destructive in the same release.

## 8. Security architecture (summary)

AuthN (JWT+refresh, 2FA) → AuthZ (RBAC + scopes) → Audit → Validation (Zod) → Rate limit → Secure headers/CSP → Encrypted backups. Full: `SECURITY.md`.

## 9. Evolution: modular monolith → services

| Step | Trigger                                   | Action                                                                                                                                                    |
| ---- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Now                                       | One process, modules in-proc, events via outbox                                                                                                           |
| 1    | Heavy jobs (PDF, bulk SMS)                | Run same image with `WORKER=1` as separate container                                                                                                      |
| 2    | One module needs independent scaling/team | Extract: copy module folder → own service; replace in-proc `index.ts` calls with HTTP client generated from its OpenAPI; swap outbox dispatcher to broker |
| 3    | Separate data ownership                   | Move that module's tables to its own DB (no FKs into it — already true by rule 5)                                                                         |

Because modules already talk via **public APIs + events** and own their tables, step 2–3 is mechanical, not a rewrite.

## 10. Environments & deploy

`local` (Compose) → `staging` (auto-deploy on `main`) → `production` (tag release, manual approve). Details: `DEVOPS.md`.

## 11. Key decisions

See `DECISIONS.md` (ADR-001…).
