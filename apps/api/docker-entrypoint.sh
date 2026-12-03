#!/bin/sh
# Applies new migrations (and creates the first admin), then starts the API.
set -e
echo "[entrypoint] migrations…"
node dist/migrate.js
echo "[entrypoint] starting API"
exec "$@"
