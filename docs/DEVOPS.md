# DEVOPS — Environments, CI/CD, Backups, Runbooks

## 1. Environments

| Env          | Purpose            | Deploy                                                   | Data                   |
| ------------ | ------------------ | -------------------------------------------------------- | ---------------------- |
| `local`      | Dev                | `docker compose up --build` (or `pnpm dev` + Compose DB) | Seeded fake data       |
| `staging`    | Verify every merge | Auto on push to `main`                                   | Anonymised copy / fake |
| `production` | Real school        | Tag `vX.Y.Z` → manual approve                            | Real                   |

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

Useful: `pnpm check` (lint+types+test+boundaries) · `pnpm platform:operator <email> "<name>"` (platform console operator, prints a temporary password; console at `/platform`) · `pnpm gen:module <key>` · `pnpm openapi && pnpm gen:client` · `pnpm db:studio`.

## 3. Docker

- Multi-stage builds, non-root user, pinned base images, `HEALTHCHECK` on `/ready`.
- Compose services: `db`, `api`, `web` (+ optional `minio`, `worker`, `proxy` via profiles).
- Prod: `docker-compose.prod.yml` (images from GHCR, web on `127.0.0.1:${WEB_PORT}` behind the server's nginx + certbot TLS, restart policies, log rotation).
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
- After each healthy deploy, `deploy.sh` removes every image no container uses (also other apps' unused images), dangling images and build cache — keeping the current and previous release for rollback. Never touches volumes or containers; cleanup failures never fail the deploy. One-command rollback on the server: `deploy/rollback.sh [tag]` (or GitHub → _Build and Deploy USMS_ → _Run workflow_ with an older `image_tag`). A failed health check after deploy rolls back automatically.

## 5a. Deployment pipeline (current)

Push to `main` → `ci.yml` → build multi-arch images to `ghcr.io/<owner>/usms-{api,web}:{sha,latest}` → SSH to the OCI server → `deploy.sh` (pull, pre-deploy DB backup, start, wait healthy, auto-rollback). One environment for now; a separate staging server can be added when the school goes live. Setup: **[DEPLOY-OCI.md](./DEPLOY-OCI.md)**.

## 6. Backups & restore

| What                                                                                                                            | How                                                                           | Frequency                              | Retention             |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------- | --------------------- |
| Postgres                                                                                                                        | `pg_dump` (custom format) → encrypted → off-host (S3/R2/other VPS)            | Nightly (+ WAL archiving if available) | 30 daily / 12 monthly |
| Uploaded files (`files` volume, `/data/files`)                                                                                  | `tar`/`restic` of the volume → encrypted → off-host (same target as Postgres) | Nightly, together with the DB dump     | 30 daily / 12 monthly |
| Files                                                                                                                           | Object-store versioning or `rclone` sync                                      | Nightly                                | 30 days               |
| Config/secrets                                                                                                                  | Secret manager + offline copy                                                 | On change                              | —                     |
| **Restore drill every term** (restore to scratch DB, run smoke test, record time). RPO ≤ 24 h (target 1 h with WAL), RTO ≤ 4 h. |

**Set up (`deploy/backup.sh`, once per server).** Install `gpg` and `rclone`, configure an rclone remote, then create `/opt/usms/backup.env` (`chmod 600`) with `BACKUP_PASSPHRASE_FILE`, `BACKUP_REMOTE` and optionally `BACKUP_HEARTBEAT_URL`. Keep the passphrase in a second place: without it no backup opens. Add the cron line from the top of the script. Each night it pipes the database dump and the uploaded files straight into AES-256 encryption (nothing readable touches the disk), checks them, keeps 30 nights and 12 months, and copies them off the server. Without `BACKUP_REMOTE` it warns, because a backup on the same server doesn't survive losing the server.

**Restore drill (`deploy/restore-drill.sh`, every term).** Opens the newest backup in a throwaway Postgres with no network, checks the checksum, schools, logins, migrations and row-level security, and that the files archive holds every file the database lists. The live system isn't touched.

| Drill date                  | Backup | Time taken | Result | By  |
| --------------------------- | ------ | ---------- | ------ | --- |
| _not run on the server yet_ |        |            |        |     |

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

**Load test:** `LOAD_EMAIL=… LOAD_PASSWORD=… pnpm load:test --url <staging> --school <slug> --users 500 --seconds 60`. It only reads, and passes when p95 ≤ 300 ms and under 1 % of requests fail. Use staging with made-up data, from another machine, with `API_RATE_LIMIT_PER_MIN` raised there (every virtual user shares one address). Not run on staging yet.

## 10. Cost levers

Self-hosted Postgres; pg-boss instead of Redis; Cloudflare R2/MinIO for files; SMS only for critical alerts (use in-app/WhatsApp for the rest); PDF generation cached.
