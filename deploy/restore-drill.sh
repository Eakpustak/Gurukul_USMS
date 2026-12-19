#!/usr/bin/env bash
# Restore drill (once a term): opens the newest backup in a throwaway Postgres, checks it, removes it.
# Never touches the live database or files. Usage: restore-drill.sh [path/to/usms-<time>]
set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
cd "$APP_DIR"
# shellcheck disable=SC1091
[ -f backup.env ] && . ./backup.env
log() { printf '[drill %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
fail() { log "FAILED: $*"; exit 1; }
docker_() { sudo -n docker "$@"; }
unseal() { gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" --decrypt "$1"; }

[ -s "${BACKUP_PASSPHRASE_FILE:-}" ] || fail "BACKUP_PASSPHRASE_FILE is not set or empty"
SET="${1:-$({ ls -1 backups/daily/usms-*.sha256 2>/dev/null || true; } | sort | tail -1)}"
SET="${SET%.sha256}"
[ -f "$SET.db.gpg" ] || fail "no backup found"
START=$(date +%s)
log "using $SET"
(cd "$(dirname "$SET")" && sha256sum --quiet -c "$(basename "$SET").sha256") || fail "checksum differs"

# Same owner name as the live database: the dump holds privileges granted by it.
DBU="$(grep -E '^POSTGRES_USER=' .env | tail -1 | cut -d= -f2- | tr -d "\"'")"
[ -n "$DBU" ] || fail "POSTGRES_USER is empty in .env"
BOX="usms-restore-drill-$$"
trap 'docker_ rm -f "$BOX" >/dev/null 2>&1 || true' EXIT
# No published port, and the data lives in memory only.
docker_ run -d --name "$BOX" --network none --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER="$DBU" -e POSTGRES_DB=drill postgres:17-alpine >/dev/null
for _ in $(seq 1 60); do
  docker_ exec "$BOX" pg_isready -h 127.0.0.1 -U "$DBU" -d drill >/dev/null 2>&1 && break
  sleep 1
done
q() { docker_ exec "$BOX" psql -h 127.0.0.1 -U "$DBU" -d drill -v ON_ERROR_STOP=1 -Atc "$1"; }

# The request role belongs to the cluster, not the dump, so it has to exist first.
q 'CREATE ROLE usms_app NOLOGIN' >/dev/null
log "restoring the database"
unseal "$SET.db.gpg" | docker_ exec -i "$BOX" pg_restore -h 127.0.0.1 -U "$DBU" -d drill --no-owner --exit-on-error

SCHOOLS=$(q 'SELECT count(*) FROM schools')
USERS=$(q 'SELECT count(*) FROM users')
STUDENTS=$(q 'SELECT count(*) FROM students')
FAILED=$(q 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL')
OPEN=$(q "SELECT count(*) FROM information_schema.columns c JOIN pg_class t ON t.relname = c.table_name AND t.relnamespace = c.table_schema::regnamespace WHERE c.table_schema = 'public' AND c.column_name = 'school_id' AND t.relkind = 'r' AND NOT t.relrowsecurity AND has_table_privilege('usms_app', t.oid, 'SELECT')")
[ "$SCHOOLS" -gt 0 ] || fail "no schools in the backup"
[ "$USERS" -gt 0 ] || fail "no users in the backup"
[ "$FAILED" = 0 ] || fail "$FAILED unfinished migrations"
[ "$OPEN" = 0 ] || fail "$OPEN school tables came back without row-level security"

log "reading the files archive"
FILES=$(unseal "$SET.files.gpg" | tar -tf - | grep -vc '/$' || true)
WANT=$(q 'SELECT count(*) FROM files WHERE deleted_at IS NULL')
[ "$FILES" -ge "$WANT" ] || fail "the database lists $WANT files but the archive has $FILES"

log "PASSED in $(($(date +%s) - START))s: $SCHOOLS schools, $USERS logins, $STUDENTS students, $FILES files"
log "Write the date, time taken and result in docs/DEVOPS.md §6."
