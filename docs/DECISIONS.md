# DECISIONS — Architecture Decision Records (ADR log)

Format: **Status** (Accepted/Proposed/Superseded) · **Context** · **Decision** · **Consequences**. Add new ADRs at the bottom; never rewrite history — supersede.

---
### ADR-001 — Modular monolith, not microservices (Accepted)
**Context:** Need independent, toggleable features and daily updates; small team; one school.
**Decision:** One deployable with strictly bounded modules (manifest, public API, events, own tables). Microservice-*ready*, not microservice-*now*.
**Consequences:** Simple ops/transactions; discipline enforced by lint; extraction path documented (`ARCHITECTURE §9`). Avoids distributed-systems cost until needed.

### ADR-002 — Runtime feature toggles at two levels (Accepted)
**Decision:** `module_state` (module on/off) + `feature_flag` (sub-features), DB-backed, audited, instantly applied; disable hides, never deletes.
**Consequences:** Admin controls product shape; every module needs a toggle contract test; dead flags must be removed.

### ADR-003 — Fastify + Zod + OpenAPI (Accepted)
**Context:** README mandates Node/TS, REST + OpenAPI, Zod.
**Decision:** Fastify with zod type-provider; OpenAPI generated from schemas; typed client generated for web.
**Consequences:** Single source of truth for validation; need codegen step in CI.

### ADR-004 — PostgreSQL + Prisma, schema-per-file (Accepted)
**Decision:** One Prisma schema file per module; shared-kernel tables referenced by FK, everything else by ID.
**Consequences:** Clear ownership; future DB split is easy. Verify the installed Prisma version supports multi-file schemas (GA in recent 6.x) before Phase 0.

### ADR-005 — pg-boss for jobs, SSE for realtime, no Redis in v1 (Accepted)
**Context:** README: add Redis/object storage only when a feature requires.
**Decision:** Postgres-backed queue; SSE for push; in-memory cache.
**Consequences:** Fewer moving parts. Revisit Redis for multi-instance cache/rate-limit or websockets.

### ADR-006 — Single-tenant per deployment (Accepted)
**Decision:** One school/trust per deployment; optional `campus` later. No `tenant_id` everywhere now.
**Consequences:** Simpler queries/security. If SaaS later: add tenant column via migration or deploy-per-school.

### ADR-007 — Money as integer paise; append-only fee ledger (Accepted)
**Consequences:** No float errors; receipts never deleted (cancel = reversal); easy reconciliation.

### ADR-008 — PWA first, native later (Accepted)
**Consequences:** One codebase; installable, push (where supported), offline reads. Native only if PWA limits hurt.

### ADR-009 — Monorepo with workspace packages; Docker context at repo root (Accepted)
**Context:** Starter compose uses `./apps/api` and `./apps/web` as build contexts.
**Decision:** pnpm workspaces; when `packages/*` are introduced, change compose to `context: .` + `dockerfile: apps/<x>/Dockerfile`.
**Consequences:** Shared types/UI; slightly bigger build contexts (use `.dockerignore` + turbo prune).

### ADR-010 — UI: Tailwind v4 + Radix/shadcn-style own components; 21st.dev as inspiration (Accepted)
**Decision:** Own the components in `packages/ui`; borrow patterns, verify licences, keep our tokens; original visual language (README forbids cloning).
**Consequences:** No heavy UI kit lock-in; more initial build effort; consistent theming.

### ADR-011 — Events via transactional outbox (Accepted)
**Consequences:** No lost side-effects; at-least-once delivery means idempotent subscribers; broker can be added on extraction.

### ADR-012 — Auth: short JWT + rotating refresh cookie; argon2id; TOTP for privileged roles (Accepted)

### ADR-013 — Academic year Apr–Mar default, all year-scoped data carries `academic_year_id` (Accepted)

### ADR-014 — Don't store full Aadhaar; store last-4 only unless legally required (Accepted)

---
### Template
```
### ADR-0XX — Title (Proposed)
Context:
Decision:
Consequences:
```
