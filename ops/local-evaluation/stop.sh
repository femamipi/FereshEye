#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNTIME_DIR="${LOCAL_EVAL_RUNTIME_DIR:-${TMPDIR:-/tmp}/eagleeye-local-product-evaluation}"
export LOCAL_EVAL_RUNTIME_DIR="$RUNTIME_DIR"

for name in web api search-worker; do
  if [[ -f "$RUNTIME_DIR/$name.pid" ]]; then
    pid="$(cat "$RUNTIME_DIR/$name.pid")"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid"
    fi
    rm -f "$RUNTIME_DIR/$name.pid"
  fi
done

if [[ -f "$RUNTIME_DIR/keycloak.env" ]]; then
  docker compose \
    -f "$ROOT/docker-compose.yml" \
    -f "$ROOT/docker-compose.local-evaluation.yml" \
    stop local-oidc
fi
