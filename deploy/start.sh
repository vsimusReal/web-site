#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
if [ ! -f .env.server ]; then
    python3 - <<'PY'
import secrets
with open(".env.server", "x") as config:
    for key in ("DB_PASSWORD","JWT_SECRET","VERIFICATION_SECRET","MAIL_TOKEN","STORAGE_SECRET","ML_TOKEN"):
        print(key, secrets.token_hex(32), sep="=", file=config)
    print("DOMAIN=",file=config)
    print("GMAIL_ADDRESS=",file=config)
    print("GMAIL_APP_PASSWORD=",file=config)
PY
fi
chmod 600 .env.server
if [ "${1:-}" = "init" ]; then
    echo "Edit DOMAIN, GMAIL_ADDRESS and GMAIL_APP_PASSWORD in .env.server"
    exit 0
fi
if ! grep -Eq '^DOMAIN=[A-Za-z0-9.-]+[.][a-zA-Z]+$' .env.server || ! grep -q '^GMAIL_ADDRESS=.' .env.server || ! grep -q '^GMAIL_APP_PASSWORD=.' .env.server; then
    echo "Fill in DOMAIN, GMAIL_ADDRESS and GMAIL_APP_PASSWORD in .env.server and run again."
    exit 1
fi
export COMPOSE_PARALLEL_LIMIT=1
docker compose --env-file .env.server -f compose.server.yml up -d --build --wait
docker compose --env-file .env.server -f compose.server.yml exec -T api wget -qO- http://127.0.0.1:8080/db-health
echo
echo "Check https://$(sed -n 's/^DOMAIN=//p' .env.server)/api/db-health"
