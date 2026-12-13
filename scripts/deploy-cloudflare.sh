#!/usr/bin/env bash
set -Eeuo pipefail

ENV_FILE="${1:-.env.staging}"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing $ENV_FILE. Copy .env.example and configure staging secrets first." >&2
  exit 1
fi
if ! grep -Eq '^CLOUDFLARE_TUNNEL_TOKEN=[^[:space:]]{20,}$' "$ENV_FILE"; then
  echo "CLOUDFLARE_TUNNEL_TOKEN is missing or looks incomplete in $ENV_FILE." >&2
  exit 1
fi
command -v docker >/dev/null || { echo "Docker is required." >&2; exit 1; }
command -v curl >/dev/null || { echo "curl is required." >&2; exit 1; }
PORT="$(sed -n 's/^SHADOWID_PORT=//p' "$ENV_FILE" | tail -n 1)"
PORT="${PORT:-3100}"
if [[ ! "$PORT" =~ ^[0-9]{1,5}$ ]] || (( PORT < 1 || PORT > 65535 )); then
  echo "Invalid SHADOWID_PORT in $ENV_FILE." >&2
  exit 1
fi

# Validate configuration without printing interpolated secrets.
docker compose --env-file "$ENV_FILE" --profile cloudflare config --quiet

# Bring up only the private web and worker services first. The tunnel profile
# remains stopped until Oracle and storage pass the application's readiness check.
docker compose --env-file "$ENV_FILE" up -d --build

ready=0
for attempt in $(seq 1 36); do
  if curl --silent --show-error --fail http://127.0.0.1:$PORT/api/ready >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 5
done

if [[ "$ready" -ne 1 ]]; then
  echo "ShadowID is not ready. Cloudflare ingress was NOT started." >&2
  echo "Check Oracle credentials/migrations, storage health and: docker compose logs --tail=100 shadowid-web" >&2
  docker compose --env-file "$ENV_FILE" ps
  exit 1
fi

# The remotely-managed tunnel publishes the configured hostname to
# http://shadowid-web:3000 over the private Docker network.
docker compose --env-file "$ENV_FILE" --profile cloudflare up -d
docker compose --env-file "$ENV_FILE" ps
echo "Cloudflare Tunnel service started. Verify its Healthy status in Cloudflare and test the configured HTTPS hostname."
