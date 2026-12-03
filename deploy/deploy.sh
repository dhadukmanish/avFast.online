#!/usr/bin/env bash
# Rebuild and restart only the avfast-online stack, then check health.
set -euo pipefail
cd "$(dirname "$0")/.."
git fetch -q origin main && git reset -q --hard origin/main
docker compose -f docker-compose.prod.yml up -d --build
for i in $(seq 1 40); do
  curl -fsS http://127.0.0.1:${WEB_PORT:-8097}/api/health >/dev/null 2>&1 && { echo "healthy ✔ $(git rev-parse --short HEAD)"; docker image prune -f >/dev/null; exit 0; }
  sleep 5
done
echo "NOT healthy"; docker compose -f docker-compose.prod.yml logs --tail 80 api; exit 1
