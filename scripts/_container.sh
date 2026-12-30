#!/usr/bin/env bash
# Shared container runtime detection (Docker Compose standard vs Apple Container CLI)
set -euo pipefail

detect_runtime() {
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    echo "docker"
  elif command -v container >/dev/null 2>&1 && container system status >/dev/null 2>&1; then
    echo "apple-container"
  else
    echo "none"
  fi
}

wait_for_http() {
  local url="$1"
  local max_attempts="${2:-60}"
  local attempt=1
  while [ "$attempt" -le "$max_attempts" ]; do
    if curl -fsS "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
    attempt=$((attempt + 1))
  done
  return 1
}
