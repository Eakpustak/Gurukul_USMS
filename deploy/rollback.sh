#!/usr/bin/env bash
# Usage (on the server): ./rollback.sh [image-tag]
# Re-deploys the previous release (or the given tag) from images already on this host.
# Schema stays compatible because migrations are expand-only (DEVOPS.md §5).
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

CURRENT="$(cat .deployed_tag 2>/dev/null || true)"
TARGET="${1:-$(tail -n 1 .deploy_history 2>/dev/null || true)}"
[ -n "$TARGET" ] || { echo "No previous release recorded. Pass an image tag."; exit 1; }

PREFIX="$(sudo -n docker inspect --format '{{.Config.Image}}' "$(sudo -n docker compose -f docker-compose.prod.yml ps -q api)" | sed 's|/usms-api:.*||')"
echo "Rolling back to $TARGET ($PREFIX)"
# Uses images already on this host (no registry login needed).
SKIP_PULL=1 bash ./deploy.sh "$TARGET" "$PREFIX" rollback < /dev/null
# Forget both the target and the release we just left, so the next rollback walks further back
# instead of returning to the broken one.
grep -vxF -e "$TARGET" -e "${CURRENT:-__none__}" .deploy_history > .deploy_history.tmp 2>/dev/null || true
mv .deploy_history.tmp .deploy_history
