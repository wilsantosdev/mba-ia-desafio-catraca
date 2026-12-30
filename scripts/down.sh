#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$ROOT_DIR/scripts/_container.sh"

PROJECT="${CATRACA_PROJECT:-catraca}"
RUNTIME="$(detect_runtime)"

if [ "$RUNTIME" = "none" ]; then
  echo "Aviso: nenhum runtime de container ativo." >&2
  exit 0
fi

echo "Derrubando Catraca (runtime=${RUNTIME}, project=${PROJECT})..."

if [ "$RUNTIME" = "docker" ]; then
  cd "$ROOT_DIR"
  docker compose -p "$PROJECT" down -v --remove-orphans
else
  for name in "${PROJECT}-app" "${PROJECT}-db"; do
    if container ls -a 2>/dev/null | awk '{print $1}' | grep -qx "$name"; then
      container stop "$name" >/dev/null 2>&1 || true
      container rm "$name" >/dev/null 2>&1 || true
    fi
  done
  NET_NAME="${PROJECT}-net"
  if container network ls 2>/dev/null | awk '{print $1}' | grep -qx "$NET_NAME"; then
    container network rm "$NET_NAME" >/dev/null 2>&1 || true
  fi
fi

echo "Catraca derrubada com sucesso."
