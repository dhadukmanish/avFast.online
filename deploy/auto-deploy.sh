#!/usr/bin/env bash
# Cron every 5 minutes: deploy when GitHub main has a new commit.
set -euo pipefail
cd "$(dirname "$0")/.."
exec 9>/tmp/avfast-online-autodeploy.lock
flock -n 9 || exit 0
git fetch -q origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] && exit 0
echo "[$(date '+%F %T')] new commit $(git rev-parse --short origin/main) — deploying"
bash deploy/deploy.sh
