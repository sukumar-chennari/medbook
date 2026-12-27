#!/bin/sh
# Starts the live setup, or updates it while visitors are using it (`make live`).
# The same script is for practice on your own computer and later for the server.
set -eu
cd "$(dirname "$0")/.."

# ---------- The first time: settings with new random passwords ----------
if [ ! -f .env.live ]; then
  secret() { openssl rand -hex 24; }
  umask 077 # only you can read the file
  cat > .env.live <<SETTINGS
# Settings of the live setup. Written by infra/live.sh. NEVER commit this file.
# These are for practice. On the server: your own DOMAIN, LISTEN_ADDRESS=0.0.0.0, no
# COMPOSE_PROFILES, and a real mail server.
DOMAIN=medbook.localhost
LISTEN_ADDRESS=127.0.0.1
COMPOSE_PROFILES=practice

MONGO_DB_NAME=medbook
MONGO_ROOT_USERNAME=medbook_admin
MONGO_ROOT_PASSWORD=$(secret)
MONGO_APP_PASSWORD=$(secret)
REDIS_PASSWORD=$(secret)
JWT_ACCESS_SECRET=$(secret)

SMTP_URL=smtp://mailpit:1025
MAIL_FROM=MedBook <no-reply@example.com>
LOG_LEVEL=info
SETTINGS
  echo "Wrote .env.live with new random passwords."
fi
DOMAIN=$(sed -n 's/^DOMAIN=//p' .env.live)

# ---------- The first time: a practice certificate ----------
# We sign it ourselves, so the browser warns you. A real one can only be had for a real domain.
if [ ! -f infra/certs/fullchain.pem ]; then
  case $DOMAIN in
    *.localhost) ;;
    *) echo "There is no certificate for $DOMAIN in infra/certs yet." && exit 1 ;;
  esac
  mkdir -p infra/certs
  openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=$DOMAIN" \
    -addext "subjectAltName=DNS:$DOMAIN" \
    -keyout infra/certs/privkey.pem -out infra/certs/fullchain.pem 2>/dev/null
  echo "Made a practice certificate for $DOMAIN."
fi

live() { docker compose -f infra/docker-compose.prod.yml --env-file .env.live "$@"; }

# ---------- Start or update ----------
live build api-1 web # the worker uses the same image as the API
live up -d --wait mongo redis
# One after the other, and the next one only when the last one is healthy. So during an update one
# copy of the API is always there, and visitors notice nothing.
for part in api-1 api-2 worker; do
  live up -d --wait --no-deps "$part"
done
# The web app comes after the API, because new screens may need new endpoints.
live run --rm -T web
live up -d --wait # Nginx, and whatever else is not running yet
live exec -T nginx nginx -s reload

echo
echo "MedBook is live on https://$DOMAIN"
