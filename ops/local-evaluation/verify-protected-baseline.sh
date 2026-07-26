#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASELINE="${LOCAL_EVAL_BASELINE_COMMIT:-f9f93d99d4e0c517e5477e4907076c1307926670}"
cd "$ROOT"

protected=(
  infra
  .github/workflows
  packages/db/migrations
  ARCHITECTURE.md
  Dockerfile
  Dockerfile.api
  Dockerfile.worker
  Dockerfile.search-worker
)

if ! git diff --quiet "$BASELINE" -- "${protected[@]}"; then
  echo "Protected files differ from baseline $BASELINE." >&2
  git diff --name-only "$BASELINE" -- "${protected[@]}" >&2
  exit 1
fi

if rg -l --hidden \
  'BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|LOCAL_EVAL_(USER|KEYCLOAK_ADMIN|API_DB|WORKER_DB|SEARCH_DB)_PASSWORD=[^$[:space:]]' \
  --glob '!.git/**' \
  --glob '!node_modules/**' \
  .; then
  echo "A private key or populated local credential appears to be committed." >&2
  exit 1
fi

for output in apps/web/dist apps/api/dist; do
  if [[ -d "$output" ]] &&
    rg -q 'analyst@eagleeye\.local|eagleeye-local|LOCAL_DEVELOPMENT_ONLY' "$output"; then
    echo "Production build output contains local evaluation identity material: $output" >&2
    exit 1
  fi
done

RUNTIME_DIR="${LOCAL_EVAL_RUNTIME_DIR:-${TMPDIR:-/tmp}/eagleeye-local-product-evaluation}"
if [[ -f "$RUNTIME_DIR/runtime.env" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$RUNTIME_DIR/runtime.env"
  set +a
  for value in \
    "$LOCAL_EVAL_API_DB_PASSWORD" \
    "$LOCAL_EVAL_WORKER_DB_PASSWORD" \
    "$LOCAL_EVAL_SEARCH_DB_PASSWORD" \
    "$LOCAL_EVAL_SEARCH_CURSOR_SECRET" \
    "$LOCAL_EVAL_KEYCLOAK_ADMIN_PASSWORD" \
    "$LOCAL_EVAL_USER_PASSWORD"; do
    for output in apps/web/dist apps/api/dist; do
      if [[ -d "$output" ]] && rg -Fq "$value" "$output"; then
        echo "Build output contains an ephemeral local evaluation credential." >&2
        exit 1
      fi
    done
  done
fi

echo "Protected files match baseline; no committed private key or populated local credential found."
