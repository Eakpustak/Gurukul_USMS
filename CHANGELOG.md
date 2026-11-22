# Changelog
All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com), versioning: [SemVer](https://semver.org).

## [Unreleased] — Phase 0: Foundation
### Added
- Monorepo: pnpm workspaces + Turborepo, strict TS 5.9, ESLint (flat) + Prettier, Husky + commitlint, `pnpm check`.
- `packages/shared` (Zod contracts, error codes, permission matrix), `packages/module-kit` (`defineModule`, dependency-graph logic), `packages/ui` (design system v0), `packages/api-client` (generated from OpenAPI).
- `apps/api`: Fastify 5 + Zod type provider, Zod-validated config, pino with PII redaction, RFC 9457 errors with request IDs, `/health` + `/ready`, OpenAPI 3.1 at `/api/docs`, module registry with boot-time sync, transactional outbox, SSE hub, `LISTEN/NOTIFY` registry invalidation.
- Core modules: `core.auth` (argon2id, 15-min JWT, rotating refresh cookie with reuse detection, lockout, CSRF Origin check), `core.rbac` (seeded system roles, per-request effective permissions), `core.audit` (append-only, DB-trigger enforced), `core.modules` (toggle API with dependency checks, flags, bootstrap).
- `demo` module ("Thought of the day") to exercise the toggle loop.
- Prisma 7 multi-file schema, first migrations, idempotent seed (modules, permissions, roles, first Super Admin).
- `apps/web`: React 19 + Vite 8 + Tailwind v4 + TanStack Router/Query. Login, dashboard bento, Modules, Roles (permission matrix), Audit log, ⌘K palette, `g x` shortcuts and `?` sheet, live module updates over SSE, dark/light/system theme + accent picker, mobile drawer.
- `pnpm gen:module <key>` scaffolder; auto toggle-contract test for every non-locked module; `pnpm boundaries`.
- Docker: repo-root build context (ADR-009), nginx with CSP + API proxy; GitHub Actions CI (lint, typecheck, boundaries, tests on Postgres, OpenAPI drift, build, audit, image build).
- Deployment: `.github/workflows/deploy.yml` (main → staging, tag `v*` → production with approval + school-hours freeze, manual redeploy/rollback), reusable `_deploy.yml` (SSH with pinned host key, GHCR token over stdin), `docker-compose.prod.yml` with Caddy auto-TLS, `deploy/deploy.sh` (pre-deploy DB backup, health-gated, auto-rollback), `deploy/rollback.sh`, `deploy/.env.production.example`. `ci.yml` is now reusable. Images are multi-arch (amd64 + arm64 for OCI Ampere); prod web binds to `127.0.0.1:${WEB_PORT}` behind a host nginx (`deploy/nginx-site.conf.example`), Caddy is opt-in; staging + production can share one server. Guide: `docs/DEPLOY-OCI.md`.
- Module docs: `core-auth`, `core-rbac`, `core-audit`, `core-modules`, `demo`. ADR-015…018.
### Removed
- Stray duplicate `download` and `env.example` files (copies of `.gitignore` / `.env.example`).

## [0.0.0] — Documentation
### Added
- Full documentation set: PRD, FEATURES, MODULES, ARCHITECTURE, PHASES, DESIGN, DATABASE, API, RBAC, SECURITY, DEVOPS, CONTRIBUTING, DECISIONS.
- `CLAUDE.md` working agreement for AI-assisted development.
### Changed
- Renamed `download` → `.gitignore`, `env.example` → `.env.example` (matches README).

## [Unreleased] — USMS V2 documentation update
- Expanded data-tools requirements for CSV/XLSX imports, dry-run validation, duplicate detection, exports, job history and safe bulk actions.
- Promoted digital learning resources to P1 while keeping physical book circulation separate as P2.
- Added class/section/subject assignment, student access rules, PDF preview, publishing, expiry and homework integration.
- Added proposed API endpoints, RBAC permissions, data-model guidance, automation rules and acceptance criteria.
- Added `docs/USMS-V2-IMPLEMENTATION-SPEC.md`.
## [Unreleased] — V2 scope expansion
- Expanded parent and student portal, teacher productivity, daily diary and circular acknowledgement requirements.
- Added question bank, paper builder, competency/remedial learning and configurable board/grading requirements.
- Added cashbook, counter closing, settlement reconciliation, fee disputes and later procurement/asset controls.
- Added guardian pickup authorisation, gate-pass validation, consent/privacy request workflows and sensitive-access logging.
- Added India-specific configurable identifiers, RTE/scholarship tracking and versioned government export requirements.
- Updated RBAC, security, PRD, roadmap and implementation specification.
- Documentation only: no application features are implemented by this change.

