#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$ROOT_DIR/scripts/_container.sh"

PROJECT="${CATRACA_PROJECT:-catraca}"
PORT="${CATRACA_PORT:-3000}"
PARTNER_API_KEY="${PARTNER_API_KEY:-catraca-partner-key-dev-2026}"
RUNTIME="$(detect_runtime)"

if [ "$RUNTIME" = "none" ]; then
  echo "Erro: nenhum runtime de container ativo (Docker ou Apple Container)." >&2
  exit 1
fi

echo "Subindo Catraca (runtime=${RUNTIME}, project=${PROJECT}, port=${PORT})..."

if [ "$RUNTIME" = "docker" ]; then
  cd "$ROOT_DIR"
  CATRACA_PORT="$PORT" PARTNER_API_KEY="$PARTNER_API_KEY" \
    docker compose -p "$PROJECT" up -d --build --wait
else
  NET_NAME="${PROJECT}-net"
  DB_NAME="${PROJECT}-db"
  APP_NAME="${PROJECT}-app"
  IMG_NAME="${PROJECT}-app:latest"

  # Ensure builder is started for container build
  if ! container builder status >/dev/null 2>&1; then
    container builder start >/dev/null
  fi

  # Create network if missing
  if ! container network ls 2>/dev/null | awk '{print $1}' | grep -qx "$NET_NAME"; then
    container network create "$NET_NAME" >/dev/null
  fi

  # Build image from repo root
  container build --progress plain -t "$IMG_NAME" -f "$ROOT_DIR/Dockerfile" "$ROOT_DIR"

  # Start or reuse DB container
  if container ls -a 2>/dev/null | awk '{print $1}' | grep -qx "$DB_NAME"; then
    container stop "$DB_NAME" >/dev/null 2>&1 || true
    container rm "$DB_NAME" >/dev/null 2>&1 || true
  fi
  container run -d \
    --name "$DB_NAME" \
    --network "$NET_NAME" \
    -e POSTGRES_USER=catraca \
    -e POSTGRES_PASSWORD=catraca \
    -e POSTGRES_DB=catraca \
    postgres:17 >/dev/null

  # Wait for Postgres inside DB container
  for i in $(seq 1 40); do
    if container exec "$DB_NAME" pg_isready -U catraca -d catraca >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done

  DB_IP="$(container inspect "$DB_NAME" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); const item=Array.isArray(d)?d[0]:d; const nets=(item.status&&item.status.networks)||item.networks||[]; const ip=(nets[0]&&nets[0].ipv4Address)||''; console.log(ip.split('/')[0]);")"
  if [ -z "$DB_IP" ]; then
    echo "Erro: não foi possível obter o IP do container PostgreSQL ($DB_NAME)." >&2
    exit 1
  fi

  if container ls -a 2>/dev/null | awk '{print $1}' | grep -qx "$APP_NAME"; then
    container stop "$APP_NAME" >/dev/null 2>&1 || true
    container rm "$APP_NAME" >/dev/null 2>&1 || true
  fi

  container run -d \
    --name "$APP_NAME" \
    --network "$NET_NAME" \
    -p "${PORT}:3000" \
    -e NODE_ENV=production \
    -e PORT=3000 \
    -e "DATABASE_URL=postgres://catraca:catraca@${DB_IP}:5432/catraca" \
    -e "PARTNER_API_KEY=${PARTNER_API_KEY}" \
    -e "SESSION_SECRET=${SESSION_SECRET:-catraca-session-secret-dev-2026}" \
    -e "GATEWAY_MODE=${GATEWAY_MODE:-simulated}" \
    "$IMG_NAME" >/dev/null
fi

if ! wait_for_http "http://127.0.0.1:${PORT}/health" 60; then
  echo "Erro: aplicação não ficou saudável em http://127.0.0.1:${PORT}/health" >&2
  if [ "$RUNTIME" = "docker" ]; then
    docker compose -p "$PROJECT" logs --tail=50 >&2 || true
  else
    container logs "${PROJECT}-app" >&2 || true
  fi
  exit 1
fi

echo "Catraca no ar em http://localhost:${PORT} (seed carregada, gateway simulado)."
