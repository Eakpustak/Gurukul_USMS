# DEVOPS — Environments, CI/CD, Backups, Runbooks

## 1. Environments
| Env | Purpose | Deploy | Data |
|---|---|---|---|
| `local` | Dev | `docker compose up --build` (or `pnpm dev` + Compose DB) | Seeded fake data |
| `staging` | Verify every merge | Auto on push to `main` | Anonymised copy / fake |
| `production` | Real school | Tag `vX.Y.Z` → manual approve | Real |

Config via env only. `.env.example` is the contract (Zod-validated at boot; app refuses to start on bad config).

## 2. Local quick start
```bash
cp .env.example .env
docker compose up --build        # db + api + web
# web  → http://localhost:5173   api → http://localhost:4000/health
pnpm db:migrate && pnpm db:seed  # once apps exist
```
Useful: `pnpm check` (lint+types+test+boundaries) · `pnpm gen:module <key>` · `pnpm openapi && pnpm gen:client` · `pnpm db:studio`.

## 3. Docker
- Multi-stage builds, non-root user, pinned base images, `HEALTHCHECK` on `/ready`.
- Compose services: `db`, `api`, `web` (+ optional `minio`, `worker`, `proxy` via profiles).
- Prod: `docker-compose.prod.yml` adds Caddy (auto-TLS), resource limits, restart policies, log rotation, volumes on a backed-up disk.
- When workspace packages arrive: build context = repo root (ADR-009).

## 4. CI (GitHub Actions)
`pull_request`: install (cached) → lint → typecheck → unit → integration (Testcontainers) → boundaries (dependency-cruiser) → build → OpenAPI/client drift check → a11y/e2e smoke (Playwright) → security (audit, gitleaks, CodeQL, Trivy).
`main`: above + build & push images (`ghcr.io/<org>/usms-{api,web}:sha`) → deploy staging → smoke test.
`tag v*`: promote same images to production after approval; run migrations; smoke test; notify.

## 5. Release & rollback
- Releases are **images**, not git pulls on the server. Same artifact staging → prod.
- Deploy windows: avoid 07:00–15:00 IST on school days unless hotfix.
- Migrations: expand/contract → rollback = redeploy previous image (schema stays compatible).
- Instant mitigation: flip a **feature flag** or **disable the module** in the Admin Panel.
- Keep last 5 images; one-command rollback `./tools/rollback.sh <tag>`.

## 6. Backups & restore
| What | How | Frequency | Retention |
|---|---|---|---|
| Postgres | `pg_dump` (custom format) → encrypted → off-host (S3/R2/other VPS) | Nightly (+ WAL archiving if available) | 30 daily / 12 monthly |
| Files | Object-store versioning or `rclone` sync | Nightly | 30 days |
| Config/secrets | Secret manager + offline copy | On change | — |
**Restore drill every term** (restore to scratch DB, run smoke test, record time). RPO ≤ 24 h (target 1 h with WAL), RTO ≤ 4 h.

## 7. Monitoring & alerts
- Uptime ping on `/ready` (+ status page), CPU/RAM/disk alerts, Postgres connections/slow queries, queue depth, 5xx rate, payment webhook failures, backup success heartbeat.
- Logs: JSON (pino) → file/Loki; request-id correlation. Sentry for errors.
- Dashboards: API latency p50/p95, DB, job queues, SMS cost/day.

## 8. Incident runbook (short)
1. **Detect** (alert/report) → open incident note with time.
2. **Stabilise**: disable offending module/flag; scale or restart; rollback image if needed.
3. **Communicate**: banner in app + notice to staff; parents only if impact > 30 min or data affected.
4. **Fix & verify** on staging → deploy.
5. **If personal data possibly exposed**: preserve logs, rotate secrets, assess within 72 h, notify as required by law.
6. **Post-mortem** within 3 days (blameless): timeline, root cause, actions → `docs/incidents/`.

## 9. Capacity (v1 estimate)
1 VM: 4 vCPU / 8 GB RAM / 100 GB SSD handles ~5k students comfortably. Postgres tuned (`shared_buffers` 2 GB, `pg_stat_statements` on). Scale path: separate worker container → managed Postgres → read replica for reports.

## 10. Cost levers
Self-hosted Postgres; pg-boss instead of Redis; Cloudflare R2/MinIO for files; SMS only for critical alerts (use in-app/WhatsApp for the rest); PDF generation cached.
