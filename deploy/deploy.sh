#!/usr/bin/env bash
# Usage: printf '%s\n' "$GHCR_TOKEN" | deploy.sh <image-tag> <image-prefix> <ghcr-user>
# Runs on the server (called by .github/workflows/deploy.yml). Idempotent.
#   1. pull the new images        2. back up the database
#   3. start the new release      4. wait for /ready (api healthcheck)
#   5. on failure: restore the previous release automatically
set -euo pipefail

TAG="${1:?image tag (commit sha) required}"
PREFIX="${2:?image prefix required, e.g. ghcr.io/owner}"
GHCR_USER="${3:?registry user required}"

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"
umask 077

log() { printf '[deploy %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }

[ -f .env ] || { log "missing $APP_DIR/.env — copy deploy/.env.production.example and fill it in"; exit 1; }
for v in PUBLIC_ORIGIN POSTGRES_PASSWORD JWT_SECRET; do
  grep -qE "^${v}=.+" .env || { log "$v is empty in .env"; exit 1; }
done

# Token arrives on stdin so it never shows up in `ps` or shell history.
IFS= read -r GHCR_TOKEN || true
if [ -n "${GHCR_TOKEN:-}" ]; then
  printf '%s\n' "$GHCR_TOKEN" | sudo -n docker login ghcr.io -u "$GHCR_USER" --password-stdin >/dev/null
  trap 'sudo -n docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
fi
unset GHCR_TOKEN

compose() { sudo -n env IMAGE_PREFIX="$PREFIX" IMAGE_TAG="$1" docker compose -f docker-compose.prod.yml --env-file .env "${@:2}"; }

PREVIOUS="$(cat .deployed_tag 2>/dev/null || true)"
log "deploying $TAG (previous: ${PREVIOUS:-none})"

if [ "${SKIP_PULL:-0}" = 1 ]; then log "using images already on this host"; else compose "$TAG" pull api web; fi

# Pre-deploy backup. Migrations are expand-only (MODULES.md §6), but a dump makes any surprise recoverable.
# Contains personal data: kept on this host with 0600 perms; off-host encrypted backups are the nightly job (DEVOPS.md §6).
mkdir -p backups
if [ -n "$(compose "$TAG" ps --status running -q db 2>/dev/null)" ]; then
  dump="backups/pre-${TAG:0:12}-$(date -u +%Y%m%dT%H%M%SZ).dump"
  log "backing up database → $dump"
  compose "$TAG" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$dump"
  ls -1t backups/pre-*.dump 2>/dev/null | tail -n +11 | xargs -r rm -f   # keep the last 10
fi

# The api container runs `prisma migrate deploy` before it starts listening.
compose "$TAG" up -d --remove-orphans

wait_healthy() {
  local id status
  id="$(compose "$1" ps -q api)"
  for _ in $(seq 1 60); do
    status="$(sudo -n docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo missing)"
    [ "$status" = healthy ] && return 0
    [ "$status" = unhealthy ] && return 1
    sleep 3
  done
  return 1
}

if ! wait_healthy "$TAG"; then
  log "api did not become healthy — last logs:"
  compose "$TAG" logs --tail 80 api || true
  if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$TAG" ]; then
    log "rolling back to $PREVIOUS"
    compose "$PREVIOUS" up -d --remove-orphans
    wait_healthy "$PREVIOUS" && log "rolled back to $PREVIOUS" || log "ROLLBACK ALSO UNHEALTHY — manual action needed"
  fi
  exit 1
fi

[ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$TAG" ] && echo "$PREVIOUS" >> .deploy_history
echo "$TAG" > .deployed_tag
log "✓ $TAG is live"

# Keep the last 5 releases' images (DEVOPS.md §5); drop older ones.
for app in api web; do
  sudo -n docker images "$PREFIX/usms-$app" --format '{{.Tag}}' \
    | grep -vxE "$TAG|${PREVIOUS:-__none__}|latest|main" \
    | tail -n +4 | while read -r old; do sudo -n docker rmi "$PREFIX/usms-$app:$old" >/dev/null 2>&1 || true; done
done
sudo -n docker image prune -f >/dev/null
