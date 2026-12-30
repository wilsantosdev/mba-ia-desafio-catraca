#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$ROOT_DIR/scripts/_container.sh"

cd "$ROOT_DIR"

if [ ! -d "$ROOT_DIR/node_modules" ]; then
  echo "[gates] Instalando dependências (npm ci)..."
  npm ci
fi

echo "[gates] 1/4 Typecheck..."
npm run typecheck

echo "[gates] 2/4 Lint..."
npm run lint

echo "[gates] 3/4 Build..."
npm run build

echo "[gates] 4/4 Testes automatizados contra PostgreSQL..."

if [ -n "${TEST_DATABASE_URL:-}" ]; then
  DATABASE_URL="$TEST_DATABASE_URL" npm test
  echo "[gates] Todos os gates passaram!"
  exit 0
fi

RUNTIME="$(detect_runtime)"
if [ "$RUNTIME" = "none" ]; then
  echo "Erro: nenhum runtime de container ativo para subir o PostgreSQL de testes." >&2
  exit 1
fi

TEST_SUFFIX="$$"
TEST_DB_NAME="catraca-test-db-${TEST_SUFFIX}"
TEST_DB_PORT="${CATRACA_TEST_DB_PORT:-$((55400 + ($$ % 400)))}"

cleanup() {
  if [ "$RUNTIME" = "docker" ]; then
    docker rm -f "$TEST_DB_NAME" >/dev/null 2>&1 || true
  else
    container stop "$TEST_DB_NAME" >/dev/null 2>&1 || true
    container rm "$TEST_DB_NAME" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

if [ "$RUNTIME" = "docker" ]; then
  docker run -d --rm \
    --name "$TEST_DB_NAME" \
    -p "127.0.0.1:${TEST_DB_PORT}:5432" \
    -e POSTGRES_USER=catraca \
    -e POSTGRES_PASSWORD=catraca \
    -e POSTGRES_DB=catraca_test \
    postgres:17 >/dev/null

  for i in $(seq 1 40); do
    if docker exec "$TEST_DB_NAME" pg_isready -U catraca -d catraca_test >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  DB_URL="postgres://catraca:catraca@127.0.0.1:${TEST_DB_PORT}/catraca_test"
else
  container run -d \
    --name "$TEST_DB_NAME" \
    -p "127.0.0.1:${TEST_DB_PORT}:5432" \
    -e POSTGRES_USER=catraca \
    -e POSTGRES_PASSWORD=catraca \
    -e POSTGRES_DB=catraca_test \
    postgres:17 >/dev/null

  for i in $(seq 1 40); do
    if container exec "$TEST_DB_NAME" pg_isready -U catraca -d catraca_test >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  DB_URL="postgres://catraca:catraca@127.0.0.1:${TEST_DB_PORT}/catraca_test"
fi

DATABASE_URL="$DB_URL" npm test
echo "[gates] Todos os gates passaram!"
