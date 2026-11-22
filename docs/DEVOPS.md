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
docker compose exec api ./node_modules/.bin/tsx prisma/seed/index.ts   # first run: creates the Super Admin from SEED_ADMIN_*
```
Without Docker (any Postgres ≥ 16):
```bash
pnpm install && pnpm db:generate
pnpm db:migrate && pnpm db:seed
pnpm dev                         # api :4000 (tsx watch) + web :5173 (Vite proxy → api)
pnpm check                       # lint + typecheck + boundaries + tests (needs TEST_DATABASE_URL)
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
- Keep last 5 images; one-command rollback on the server: `deploy/rollback.sh [tag]` (or GitHub → *Build and Deploy USMS* → *Run workflow* with an older `image_tag`). A failed health check after deploy rolls back automatically.

## 5a. Deployment pipeline (`.github/workflows/deploy.yml`)
> Step-by-step for an OCI VM that already runs nginx: **[DEPLOY-OCI.md](./DEPLOY-OCI.md)**.
| Trigger | What happens |
|---|---|
| Push to `main` | `ci.yml` (reusable) → build + push `ghcr.io/<owner>/usms-{api,web}:<sha>` and `:main` → deploy **staging** |
| Push tag `v*` | No rebuild: verify `:<sha>` exists, tag it `:vX.Y.Z` + `:latest` → deploy **production** (waits for environment approval) |
| *Run workflow* | Deploy any already-built `<sha>` to staging/production — also the rollback path. `hotfix=true` bypasses the school-hours freeze |

Production deploys are refused Mon–Sat 07:00–15:00 IST unless `hotfix=true`. The server never builds anything; it pulls images.

**GitHub setup (once):** Settings → Environments → create `staging` and `production` (give `production` required reviewers). In each add
secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` (private key of a deploy-only user), `DEPLOY_KNOWN_HOSTS` (output of `ssh-keyscan -H <host>` — host key is pinned, no trust-on-first-use), `GHCR_PULL_TOKEN` (PAT with `read:packages` only), and vars `DEPLOY_APP_DIR` (default `/opt/usms`) and `PUBLIC_URL` (e.g. `https://usms.example.school`, used for the smoke test).

**Server setup (once per environment):** Ubuntu/Debian VM with Docker Engine + Compose plugin; a `deploy` user in the `docker` group with the public key in `authorized_keys`; DNS `A` record → server; ports 80/443 open.
```bash
sudo install -d -o deploy -m 700 /opt/usms
# copy deploy/.env.production.example → /opt/usms/.env, fill it in, chmod 600
# first deploy runs from CI; then, once:
cd /opt/usms && docker compose -f docker-compose.prod.yml --env-file .env exec api ./node_modules/.bin/tsx prisma/seed/index.ts
# then remove SEED_ADMIN_* from .env
```
Server files (shipped by every deploy): `docker-compose.prod.yml` (db, api, web on `127.0.0.1:${WEB_PORT}` for a host nginx, optional Caddy auto-TLS via `COMPOSE_PROFILES=caddy`, log rotation, memory limits), `deploy.sh` (pull → pre-deploy `pg_dump` into `backups/` → up → wait healthy → auto-rollback), `rollback.sh`, `Caddyfile`. State: `.deployed_tag`, `.deploy_history`.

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
