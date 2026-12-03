#!/usr/bin/env bash
# Forgot the admin password: bash /opt/avfast-online/deploy/reset-admin.sh NewPassword
set -euo pipefail
cd "$(dirname "$0")/.."
P="${1:?usage: reset-admin.sh NewPassword}"
H=$(docker compose -f docker-compose.prod.yml exec -T api node -e "import('bcryptjs').then(b=>console.log(b.default.hashSync(process.argv[1],10)))" "$P")
docker compose -f docker-compose.prod.yml exec -T db psql -U lab -d lab -v h="$H" -c "update users set password_hash = :'h', is_active = true, token_version = token_version + 1 where username = 'admin'"
echo "admin password changed."
