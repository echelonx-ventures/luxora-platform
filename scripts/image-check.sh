#!/usr/bin/env bash
# Builds the production image and runs it with docker-compose.yml, on a project of its own that it
# removes afterwards: the app and its proxy become healthy, a page is served through the proxy over
# HTTPS, a backup is made, and the data survives the containers being replaced.
#   bash scripts/image-check.sh      (LX_CHECK_HTTPS and LX_CHECK_HTTP change the ports it uses)
set -euo pipefail
cd "$(dirname "$0")/.."
P="lxcheck$$"; TMP="$(mktemp -d)"
export LX_CHECK_HTTPS="${LX_CHECK_HTTPS:-18443}" LX_CHECK_HTTP="${LX_CHECK_HTTP:-18080}"
rand() { node -e 'console.log("Aa1" + require("crypto").randomBytes(24).toString("hex"))' 2>/dev/null || echo "Aa1$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"; }
cat > "$TMP/env" <<EOF
ACME_EMAIL=check@example.com
PLATFORM_EMAIL=platform@example.com
ADMIN_EMAIL=admin@example.com
PLATFORM_PASSWORD=$(rand)
ADMIN_PASSWORD=$(rand)
LUXORA_PEPPER=$(rand)
EOF
# the proxy with a certificate of its own making, on ports nothing else uses
sed -e 's/^\ttls {$/\ttls internal {/' Caddyfile > "$TMP/Caddyfile"
grep -q 'tls internal {' "$TMP/Caddyfile"
cat > "$TMP/override.yml" <<EOF
services:
  proxy:
    ports: !override
      - "127.0.0.1:${LX_CHECK_HTTPS}:443"
      - "127.0.0.1:${LX_CHECK_HTTP}:80"
    volumes: !override
      - $TMP/Caddyfile:/etc/caddy/Caddyfile:ro
EOF
dc() { docker compose -p "$P" --env-file "$TMP/env" -f docker-compose.yml -f "$TMP/override.yml" "$@"; }
finish() { code=$?; [ $code = 0 ] || dc logs --tail 60 || true; dc down -v --rmi local --remove-orphans >/dev/null 2>&1 || true; rm -rf "${TMP:?}"; exit $code; }
trap finish EXIT
# the address a new platform calls its own: the proxy asks for a certificate for no other
ask() { curl -sk -m 10 --resolve "luxora.localhost:${LX_CHECK_HTTPS}:127.0.0.1" -o /dev/null -w '%{http_code}' "https://luxora.localhost:${LX_CHECK_HTTPS}$1"; }
through() { for _ in $(seq 1 30); do [ "$(ask /readyz)" = 200 ] && return 0; sleep 1; done; echo "✗ the proxy does not serve the app"; return 1; }
tenant() { dc exec -T luxora node -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync("data/luxora.db",{readOnly:true});console.log(d.prepare("SELECT created_at c FROM tenants ORDER BY id LIMIT 1").get().c, require("crypto").createHash("sha256").update(require("fs").readFileSync("data/master.json")).digest("hex"))'; }

dc build
dc up -d --wait --wait-timeout 240
echo "✓ every service is healthy"
through; [ "$(ask /)" = 200 ]; echo "✓ the site answers through the proxy over HTTPS"
[ "$(dc exec -T luxora id -u)" != 0 ]; echo "✓ the app does not run as root"
for _ in $(seq 1 30); do dc exec -T luxora sh -c 'ls data/backups/*/manifest.json' >/dev/null 2>&1 && break; sleep 1; done
dc exec -T luxora sh -c 'ls data/backups/*/manifest.json' >/dev/null; echo "✓ a backup was made"
before="$(tenant)"
dc up -d --force-recreate --wait --wait-timeout 240 luxora
through; [ "$(tenant)" = "$before" ]; echo "✓ the data and the keys survive a replaced container"
