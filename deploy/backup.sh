#!/usr/bin/env bash
# Nightly backup: database + uploaded files, encrypted, kept 30 days and 12 months, copied off this host.
# Usage (cron on the server, as the user that deploys):
#   15 1 * * *  /opt/usms/backup.sh >> /opt/usms/backups/backup.log 2>&1
# Settings, in /opt/usms/backup.env (chmod 600, never in git):
#   BACKUP_PASSPHRASE_FILE  file with the passphrase (chmod 600). Keep a copy AWAY from this server:
#                           without it no backup can be opened.
#   BACKUP_REMOTE           rclone target, e.g. r2:usms-backups. Without it backups stay on this host only.
#   BACKUP_HEARTBEAT_URL    optional: opened after a good backup, so a monitor can alert when one is missed.
set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
cd "$APP_DIR"
# shellcheck disable=SC1091
[ -f backup.env ] && . ./backup.env
log() { printf '[backup %s] %s\n' "$(date -u +%FT%TZ)" "$*"; }
fail() { log "FAILED: $*"; exit 1; }

[ -s "${BACKUP_PASSPHRASE_FILE:-}" ] || fail "BACKUP_PASSPHRASE_FILE is not set or empty"
command -v gpg >/dev/null || fail "gpg is not installed"
[ -z "${BACKUP_REMOTE:-}" ] || command -v rclone >/dev/null || fail "BACKUP_REMOTE is set but rclone is not installed"

exec 9> .backup.lock
flock -n 9 || fail "another backup is running"

TAG="$(cat .deployed_tag 2>/dev/null || echo none)"
compose() { sudo -n env IMAGE_PREFIX="${IMAGE_PREFIX:-unused}" IMAGE_TAG="$TAG" docker compose -f docker-compose.prod.yml --env-file .env "$@"; }
seal() { gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" --symmetric --cipher-algo AES256 --output "$1"; }

mkdir -p backups/daily backups/monthly
NAME="usms-$(date -u +%Y%m%dT%H%M%SZ)"
WORK="backups/.partial-$NAME"
mkdir "$WORK"
trap 'rm -rf "$WORK"' EXIT

# Piped straight into gpg: nothing readable touches the disk. pipefail catches a failed dump.
log "database"
compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' | seal "$WORK/$NAME.db.gpg"
log "uploaded files"
compose exec -T api tar -C /data -cf - files | seal "$WORK/$NAME.files.gpg"
for f in "$WORK"/*.gpg; do
  [ "$(stat -c %s "$f")" -gt 200 ] || fail "$(basename "$f") is suspiciously small"
done
(cd "$WORK" && sha256sum "$NAME".*.gpg > "$NAME.sha256")

# Only a complete set is ever given its final name.
mv "$WORK"/* backups/daily/
if [ "$(date -u +%d)" = 01 ]; then cp -p backups/daily/"$NAME".* backups/monthly/; fi

# Keep the newest 30 nights and 12 months. Only this script's own files match.
keep() { # dir count
  { ls -1 "$1"/usms-*.sha256 2>/dev/null || true; } | sort -r | tail -n "+$(($2 + 1))" | while read -r old; do
    rm -f "${old%.sha256}.db.gpg" "${old%.sha256}.files.gpg" "$old"
  done
}
keep backups/daily 30
keep backups/monthly 12

if [ -n "${BACKUP_REMOTE:-}" ]; then
  log "copying off this host"
  rclone copy backups/daily "$BACKUP_REMOTE/daily"
  rclone copy backups/monthly "$BACKUP_REMOTE/monthly"
  rclone delete --min-age 31d --include 'usms-*' "$BACKUP_REMOTE/daily"
  rclone delete --min-age 370d --include 'usms-*' "$BACKUP_REMOTE/monthly"
else
  log "WARNING: BACKUP_REMOTE is not set, so this backup is only on this host"
fi
[ -z "${BACKUP_HEARTBEAT_URL:-}" ] || curl -fsS -m 20 -o /dev/null "$BACKUP_HEARTBEAT_URL" || log "heartbeat failed"
log "done: $NAME ($(du -ch backups/daily/"$NAME".*.gpg | tail -1 | cut -f1))"
