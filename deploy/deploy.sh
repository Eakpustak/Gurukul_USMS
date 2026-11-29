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
# `up` itself fails when api turns unhealthy (web waits for it). Under `set -e` that used to end the script right
# here: no api logs, no rollback, web left stopped. Carry on instead; wait_healthy below decides and rolls back.
if ! compose "$TAG" up -d --remove-orphans; then
  log "compose up reported a failure — checking api health before deciding"
fi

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
  log "api did not become healthy — container state and last logs:"
  compose "$TAG" ps -a api web || true
  compose "$TAG" logs --no-color --tail 200 api || true
  if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$TAG" ]; then
    log "rolling back to $PREVIOUS"
    compose "$PREVIOUS" up -d --remove-orphans || log "compose up for $PREVIOUS reported a failure — checking health"
    wait_healthy "$PREVIOUS" && log "rolled back to $PREVIOUS" || log "ROLLBACK ALSO UNHEALTHY — manual action needed"
  fi
  exit 1
fi

[ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$TAG" ] && echo "$PREVIOUS" >> .deploy_history
echo "$TAG" > .deployed_tag
log "✓ $TAG is live"

# ---------------------------------------------------------------------------------------------
# Post-deploy cleanup. The release is already live, so nothing below may fail the deploy:
# cleanup runs in a subshell with `set +e` and its exit status is ignored.
#
# Removes every image on this host that no container uses (running or stopped), including old
# Gurukul releases and other apps' unused images, then dangling images and build cache.
# Keeps: images used by any container, and the current + previous Gurukul release (rollback.sh
# redeploys the previous one with SKIP_PULL=1, so it must still be on disk).
# Never touches containers, volumes or data: no `--volumes`, no `volume prune`, no `rmi -f`.
# ---------------------------------------------------------------------------------------------
docker_avail_kb() {
  local root
  root="$(sudo -n docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)"
  df -Pk "$root" 2>/dev/null | awk 'NR == 2 { print $4 }'
}

cleanup_images() {
  set +e +o pipefail
  local before after ref id t app removed=0 keep

  before="$(docker_avail_kb)"
  log "cleanup: disk usage before"
  sudo -n docker system df 2>/dev/null

  # Image IDs to keep: whatever any container is using, plus this and the previous release.
  local containers
  if ! containers="$(sudo -n docker ps -aq 2>/dev/null)"; then
    log "cleanup: could not list containers — skipping image removal to be safe"
    return 0
  fi
  keep="$(
    printf '%s\n' "$containers" | xargs -r sudo -n docker inspect --format '{{.Image}}' 2>/dev/null
    for t in "$TAG" "${PREVIOUS:-}"; do
      [ -n "$t" ] || continue
      for app in api web; do
        sudo -n docker image inspect --format '{{.Id}}' "$PREFIX/usms-$app:$t" 2>/dev/null
      done
    done
  )"
  keep="$(printf '%s\n' "$keep" | grep -v '^$' | sort -u)"
  if [ -z "$keep" ]; then
    log "cleanup: could not resolve the images to keep — skipping image removal to be safe"
  else
    # One line per tag (or per untagged image). Plain `rmi` refuses images a container uses.
    while read -r id ref; do
      [ -n "$id" ] || continue
      printf '%s\n' "$keep" | grep -qxF "$id" && continue
      [ "$ref" = "<none>:<none>" ] && ref="$id"
      if sudo -n docker rmi "$ref" >/dev/null 2>&1; then
        removed=$((removed + 1))
        log "cleanup: removed $ref"
      fi
    done < <(sudo -n docker images --no-trunc --format '{{.ID}} {{.Repository}}:{{.Tag}}' 2>/dev/null)
  fi

  sudo -n docker image prune -f >/dev/null 2>&1    # dangling layers left behind
  sudo -n docker builder prune -af >/dev/null 2>&1 # unused build cache

  after="$(docker_avail_kb)"
  log "cleanup: disk usage after"
  sudo -n docker system df 2>/dev/null
  if [ -n "$before" ] && [ -n "$after" ]; then
    log "cleanup: removed $removed image tag(s), reclaimed $(((after - before) / 1024)) MB (free: $((after / 1024)) MB)"
  else
    log "cleanup: removed $removed image tag(s)"
  fi
  return 0
}

( cleanup_images ) || log "cleanup failed — ignored, $TAG is still live"
exit 0
