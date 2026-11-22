# CONTRIBUTING — Daily Workflow & Conventions

We ship small, often, and safely. This doc is the "how".

## 1. Branching & commits

- Trunk-based: short-lived branches off `main`: `feat/<module>-<slice>`, `fix/<module>-<bug>`, `chore/…`, `docs/…`.
- **Conventional Commits** (enforced by commitlint): `feat(fees): add late-fine rule`, `fix(attendance): …`, `chore(deps): …`. Scope = module key or `platform`/`ui`/`web`/`api`.
- PRs ≤ ~400 changed lines. Squash-merge. PR template includes the **Definition of Done** (see `PHASES.md`).
- Never commit secrets, `.env`, real student data, or production dumps.

## 2. Code standards

- TypeScript `strict`, no `any` (lint error), no default exports except pages/manifests.
- Zod schema first → types inferred; share via `packages/shared`.
- Backend: routes thin → services hold logic → repo holds Prisma. No Prisma outside `repo/`.
- Frontend: server state in TanStack Query, UI state local/Zustand-lite; no fetch in components (use generated client hooks).
- Money in paise, dates ISO; never format in the API.
- Errors: throw typed `AppError(code)`; never return 200 with error bodies.
- Logging: structured, no PII.
- Naming: files `kebab-case.ts`, components `PascalCase.tsx`, permissions `module:resource:action`, flags `module.feature_name`.

## 3. The module rules (non-negotiable)

Read `MODULES.md §5`. In short: public API only · events for side effects · own your tables · no deep imports. CI will block violations.

## 4. New module checklist

- [ ] `pnpm gen:module <key>` (creates API/web/prisma/docs skeleton)
- [ ] `docs/modules/<key>.md` PRD stub: purpose, users, user stories, permissions, events, flags, data, out-of-scope
- [ ] Manifest: deps, permissions, flags, settings schema, widgets, events
- [ ] Prisma schema file + additive migration + idempotent seed
- [ ] Routes + services + repo + tests (unit + integration)
- [ ] Client manifest: nav, lazy routes, widgets, ⌘K commands
- [ ] Toggle contract test passes (auto-generated)
- [ ] Empty/loading/error states, mobile layout, a11y
- [ ] Added to catalog in `MODULES.md §9` and `FEATURES.md` status
- [ ] CHANGELOG entry

## 5. Feature flags in daily work

- Anything unfinished ships **dark**: `flag('fees.online_payments')` default **off**.
- Test with flag on in staging; enable for pilot roles; enable for all; **delete the flag next release**.
- Don't branch business logic on flags in many places — gate at the route/UI entry point.

## 6. Testing pyramid

| Layer                         | Tool                    | Rule                                                                                   |
| ----------------------------- | ----------------------- | -------------------------------------------------------------------------------------- |
| Unit                          | Vitest                  | Pure domain logic (fee calc, grade calc, clash detect) — 90% there                     |
| Integration                   | Vitest + Testcontainers | Module routes + DB; permissions allow/deny cases                                       |
| Contract                      | auto                    | Toggle contract, OpenAPI drift, boundary check                                         |
| E2E                           | Playwright              | 5–10 golden paths (login, mark attendance, collect fee, publish result, toggle module) |
| Visual/a11y                   | Storybook + axe         | New components                                                                         |
| Bug fix = failing test first. |

**Audit coverage check:** `AUDIT_COVERAGE=/tmp/audit.txt pnpm --filter @usms/api test` writes one line per successful write request (`yes`/`NO` + route) — every `NO` must be a true no-op (nothing changed). Compare the routes against `apps/api/openapi.json` to spot writes no test reaches; `test/audit-trail.test.ts` covers those.

## 7. Migrations (Prisma)

- `pnpm db:migrate:dev` locally; review the generated SQL.
- Additive first. Rename = add new + dual-write + backfill + switch reads + (later release) drop old.
- Large backfills are batched jobs, not migration statements.
- Seeds are idempotent (`upsert`).

## 8. Docs are code

- Update the relevant `docs/*.md` in the **same PR** (PRD/FEATURES status, API, DATABASE, DECISIONS).
- New significant choice → add an ADR to `DECISIONS.md`.
- Keep `CHANGELOG.md` (Keep-a-Changelog style) per release; each module also has its own.

## 9. Review checklist (reviewer)

Boundaries respected? Permission + scope on every route? Audit on writes? Money as paise? N+1 queries? Migration safe? Flag used? Tests meaningful? Mobile + dark mode checked? Copy friendly & accurate?

## 10. Working with AI assistants

See root `CLAUDE.md`. Ask for one slice at a time; paste the module doc; require tests + toggle contract in the same change.
