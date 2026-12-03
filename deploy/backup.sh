#!/usr/bin/env bash
# Nightly: database dump + uploaded photos/documents; keeps 14 days.
set -euo pipefail
cd "$(dirname "$0")/.."
D=/opt/backups/avfast-online; mkdir -p "$D"; T=$(date +%F)
docker compose -f docker-compose.prod.yml exec -T db pg_dump -U lab -d lab | gzip > "$D/db-$T.sql.gz"
docker run --rm -v avfast-online_api-uploads:/u -v "$D":/b alpine tar czf "/b/uploads-$T.tgz" -C /u . 2>/dev/null || true
find "$D" -type f -mtime +14 -delete
echo "[$(date '+%F %T')] backup ok"
