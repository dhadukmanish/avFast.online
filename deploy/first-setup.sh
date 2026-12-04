#!/usr/bin/env bash
# One-time (safe to re-run) setup of AvFast.online on the avfast VPS (same server as avfast.in).
# Run as root ON THE SERVER:
#   curl -fsSL https://raw.githubusercontent.com/dhadukmanish/avFast.online/main/deploy/first-setup.sh | bash
#
# Touches only: /opt/avfast-online, the docker stack "avfast-online", the nginx site avfast.online,
# its certbot certificate, and two root cron lines (backup, auto-deploy). avfast.in is never touched.
# nginx is only reloaded after `nginx -t` passes.
set -euo pipefail

DOMAIN=avfast.online
APP_DIR=/opt/avfast-online
REPO=https://github.com/dhadukmanish/avFast.online.git
PORT=8097
SERVER_IP=89.116.122.175
SITE=/etc/nginx/sites-available/$DOMAIN
COMPOSE="docker compose -f docker-compose.prod.yml"

say() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

say "1/8 Docker"
if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker…"
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || { apt-get update -qq && apt-get install -y -qq docker-compose-plugin; }
systemctl enable --now docker >/dev/null 2>&1 || true

say "2/8 Port check ($PORT)"
if ss -ltn "( sport = :$PORT )" | grep -q LISTEN; then
  if docker ps --format '{{.Names}} {{.Ports}}' | grep -q "avfast-online.*127.0.0.1:$PORT"; then
    echo "Port $PORT is ours — continuing."
  else
    echo "Port $PORT is used by something else. Stopping — nothing was changed."; ss -ltnp | grep ":$PORT" || true; exit 1
  fi
else
  echo "Port $PORT is free."
fi

say "3/8 Code"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --all --quiet && git -C "$APP_DIR" reset --hard origin/main
else
  git clone "$REPO" "$APP_DIR"
fi
cd "$APP_DIR"

say "4/8 Secrets (.env)"
NEW_PASS=""
if [ ! -f .env ]; then
  rnd() { openssl rand -base64 "$1" | tr -d '/+=\n'; }
  NEW_PASS="Av-$(rnd 9)"
  cat > .env <<ENV
POSTGRES_PASSWORD=$(rnd 24)
JWT_SECRET=$(rnd 48)
SEED_ADMIN_USERNAME=admin
SEED_ADMIN_PASSWORD=$NEW_PASS
PUBLIC_URL=https://$DOMAIN
WEB_PORT=$PORT
ENV
  chmod 600 .env
  echo ".env created."
else
  echo ".env already exists — kept."
fi

say "5/8 Build & start (first time 3-6 min)"
$COMPOSE up -d --build
for i in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then echo "API healthy ✔"; break; fi
  [ "$i" = 60 ] && { echo "API not healthy:"; $COMPOSE logs --tail 80 api; exit 1; }
  sleep 5
done

say "6/8 nginx"
command -v nginx >/dev/null || { echo "nginx is not installed on this server — stopping."; exit 1; }
# Another site already claiming avfast.online (e.g. a parking page) would win: report it, move it aside.
for f in $(grep -lsE "server_name[^;]*\b$DOMAIN\b" /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf 2>/dev/null || true); do
  real=$(readlink -f "$f")
  if [ "$real" != "$SITE" ]; then
    mkdir -p /root/nginx-moved-by-avfast-online
    echo "Moving old config $f (→ $real) to /root/nginx-moved-by-avfast-online/"
    cp "$real" /root/nginx-moved-by-avfast-online/ && rm -f "$f"
  fi
done
mkdir -p /var/www/certbot
CERT=/etc/letsencrypt/live/$DOMAIN/fullchain.pem
write_conf() {
  if [ -f "$CERT" ]; then
    sed -e "s#__DOMAIN__#$DOMAIN#g" -e "s#__PORT__#$PORT#g" -e "s#__SERVER_IP__#$SERVER_IP#g" deploy/nginx-https.conf > "$SITE"
    [ -f /etc/letsencrypt/options-ssl-nginx.conf ] || sed -i '/options-ssl-nginx.conf/d' "$SITE"
    [ -f /etc/letsencrypt/ssl-dhparams.pem ] || sed -i '/ssl-dhparams.pem/d' "$SITE"
  else
    sed -e "s#__DOMAIN__#$DOMAIN#g" -e "s#__PORT__#$PORT#g" deploy/nginx-http.conf > "$SITE"
  fi
  ln -sf "$SITE" /etc/nginx/sites-enabled/$DOMAIN
  if nginx -t; then systemctl reload nginx; else
    echo "nginx -t failed — removing our site, nothing reloaded."; rm -f /etc/nginx/sites-enabled/$DOMAIN "$SITE"; exit 1
  fi
}
write_conf

say "7/8 HTTPS certificate"
if [ ! -f "$CERT" ]; then
  command -v certbot >/dev/null || { apt-get update -qq && apt-get install -y -qq certbot; }
  certbot certonly --webroot -w /var/www/certbot -d "$DOMAIN" -d "www.$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --cert-name "$DOMAIN" \
    || certbot certonly --webroot -w /var/www/certbot -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --cert-name "$DOMAIN" \
    || echo "!! Certificate failed. Check that the DNS A record of $DOMAIN points to this server, then re-run this script."
  [ -f "$CERT" ] && write_conf
else
  echo "Certificate already exists."
fi

say "8/8 Cron: nightly backup + auto-deploy from GitHub"
chmod +x deploy/*.sh
mkdir -p /opt/backups/avfast-online
# (no crontab yet → `crontab -l` fails; must not stop the script under set -e / pipefail)
CUR=$(crontab -l 2>/dev/null || true)
NEW="$CUR"
echo "$CUR" | grep -q avfast-online/deploy/backup.sh || NEW="$NEW"$'\n'"40 2 * * * $APP_DIR/deploy/backup.sh >> /var/log/avfast-online-backup.log 2>&1"
echo "$CUR" | grep -q avfast-online/deploy/auto-deploy.sh || NEW="$NEW"$'\n'"*/5 * * * * $APP_DIR/deploy/auto-deploy.sh >> /var/log/avfast-online-deploy.log 2>&1"
[ "$NEW" != "$CUR" ] && printf '%s\n' "$NEW" | sed '/^$/d' | crontab -
echo "cron ok"

say "Done"
curl -s -o /dev/null -w "https://$DOMAIN → HTTP %{http_code}\n" "https://$DOMAIN/" || true
curl -s -o /dev/null -w "http://$DOMAIN/iclock/ping (devices) → HTTP %{http_code}\n" "http://$DOMAIN/iclock/ping" || true
if [ -n "$NEW_PASS" ]; then
  echo "--------------------------------------------------"
  echo " Admin login:  admin / $NEW_PASS"
  echo " (also in $APP_DIR/.env — change it after first login)"
  echo "--------------------------------------------------"
fi
echo "Next: bash $APP_DIR/deploy/import-ac.sh   (copies companies, sites, clients, agencies from avfast.in once)"
