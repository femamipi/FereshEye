#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNTIME_DIR="${LOCAL_EVAL_RUNTIME_DIR:-${TMPDIR:-/tmp}/eagleeye-local-product-evaluation}"
COMPOSE=(docker compose -f "$ROOT/docker-compose.yml" -f "$ROOT/docker-compose.local-evaluation.yml")

guard_local_only() {
  if [[ "${NODE_ENV:-development}" == "production" ||
        "${CI:-false}" == "true" ||
        -n "${AWS_EXECUTION_ENV:-}" ||
        -n "${ECS_CONTAINER_METADATA_URI:-}" ||
        -n "${ECS_CONTAINER_METADATA_URI_V4:-}" ||
        "${APP_ENV:-development}" =~ ^(staging|production)$ ||
        "${DEPLOYMENT_ENVIRONMENT:-development}" =~ ^(staging|production)$ ]]; then
    echo "Local evaluation is disabled in production, staging, CI, ECS, and AWS." >&2
    exit 1
  fi
}

wait_for_url() {
  local name="$1"
  local url="$2"
  for _ in {1..90}; do
    if curl --silent --fail "$url" >/dev/null; then
      return
    fi
    sleep 2
  done
  echo "$name did not become ready: $url" >&2
  exit 1
}

start_process() {
  local name="$1"
  shift
  if [[ -f "$RUNTIME_DIR/$name.pid" ]] && kill -0 "$(cat "$RUNTIME_DIR/$name.pid")" 2>/dev/null; then
    return
  fi
  nohup "$@" >"$RUNTIME_DIR/logs/$name.log" 2>&1 &
  echo "$!" >"$RUNTIME_DIR/$name.pid"
}

guard_local_only
cd "$ROOT"
export LOCAL_EVAL_RUNTIME_DIR="$RUNTIME_DIR"
node "$ROOT/ops/local-evaluation/generate-config.mjs" >/dev/null
set -a
# shellcheck disable=SC1091
source "$RUNTIME_DIR/runtime.env"
set +a

"${COMPOSE[@]}" up -d postgres redis rabbitmq opensearch
"${COMPOSE[@]}" up -d --force-recreate local-oidc
wait_for_url "Local OIDC" \
  "http://localhost:8080/realms/eagleeye-local/.well-known/openid-configuration"
wait_for_url "OpenSearch" "http://localhost:9200"

npm run build --workspace @eagleeye/db
DATABASE_URL="postgres://eagleeye:eagleeye@localhost:5432/eagleeye" \
  npm run migrate --workspace @eagleeye/db
DATABASE_URL="postgres://eagleeye:eagleeye@localhost:5432/eagleeye" \
  npm run seed --workspace @eagleeye/db

"${COMPOSE[@]}" exec -T postgres psql \
  -v ON_ERROR_STOP=1 \
  -v local_evaluation=enabled \
  -v api_password="$LOCAL_EVAL_API_DB_PASSWORD" \
  -v worker_password="$LOCAL_EVAL_WORKER_DB_PASSWORD" \
  -v search_password="$LOCAL_EVAL_SEARCH_DB_PASSWORD" \
  -U eagleeye \
  -d eagleeye <"$ROOT/ops/local-evaluation/seed.sql"

API_DATABASE_URL="postgres://eagleeye_api:${LOCAL_EVAL_API_DB_PASSWORD}@localhost:5432/eagleeye" \
WORKER_DATABASE_URL="postgres://eagleeye_worker:${LOCAL_EVAL_WORKER_DB_PASSWORD}@localhost:5432/eagleeye" \
SEARCH_DATABASE_URL="postgres://eagleeye_search_worker:${LOCAL_EVAL_SEARCH_DB_PASSWORD}@localhost:5432/eagleeye" \
DATABASE_URL="postgres://eagleeye:eagleeye@localhost:5432/eagleeye" \
  node "$ROOT/packages/db/dist/cli.js" principals

npm run build --workspace @eagleeye/search-worker

start_process search-worker env \
  NODE_ENV=development \
  DATABASE_URL="postgres://eagleeye_search_worker:${LOCAL_EVAL_SEARCH_DB_PASSWORD}@localhost:5432/eagleeye" \
  OPENSEARCH_URL=http://localhost:9200 \
  REDIS_URL=redis://localhost:6379 \
  SEARCH_HEALTH_PORT=18082 \
  npm run dev --workspace @eagleeye/search-worker
wait_for_url "Search worker" "http://localhost:18082/health/ready"

start_process api env \
  NODE_ENV=development \
  API_PORT=4000 \
  AUTH_ENABLED=true \
  AUTH_ISSUER_URL=http://localhost:8080/realms/eagleeye-local \
  AUTH_AUDIENCE=eagleeye-api \
  AUTH_JWKS_URL=http://localhost:8080/realms/eagleeye-local/protocol/openid-connect/certs \
  DATABASE_URL="postgres://eagleeye_api:${LOCAL_EVAL_API_DB_PASSWORD}@localhost:5432/eagleeye" \
  CORS_ORIGINS=http://localhost:5173 \
  SEARCH_ENABLED=true \
  OPENSEARCH_URL=http://localhost:9200 \
  REDIS_URL=redis://localhost:6379 \
  SEARCH_CURSOR_SECRET="$LOCAL_EVAL_SEARCH_CURSOR_SECRET" \
  npm run dev --workspace @eagleeye/api
wait_for_url "API" "http://localhost:4000/health/ready"

start_process web env \
  NODE_ENV=development \
  VITE_API_BASE_URL=http://localhost:4000 \
  VITE_OIDC_AUTHORIZATION_URL=http://localhost:8080/realms/eagleeye-local/protocol/openid-connect/auth \
  VITE_OIDC_TOKEN_URL=http://localhost:8080/realms/eagleeye-local/protocol/openid-connect/token \
  VITE_OIDC_CLIENT_ID=eagleeye-web \
  VITE_OIDC_REDIRECT_URI=http://localhost:5173 \
  npm run dev --workspace @eagleeye/web
wait_for_url "Web application" "http://localhost:5173"

echo "EagleEye local evaluation is ready at http://localhost:5173"
echo "Run ./ops/local-evaluation/show-login.sh to display the ephemeral local login."
