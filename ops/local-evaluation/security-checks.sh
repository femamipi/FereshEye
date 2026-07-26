#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
GENERATOR="$ROOT/ops/local-evaluation/generate-config.mjs"
TEMP_ROOT="$(mktemp -d)"
trap 'rm -rf "$TEMP_ROOT"' EXIT

assert_rejected() {
  local name="$1"
  shift
  if env LOCAL_EVAL_RUNTIME_DIR="$TEMP_ROOT/$name" "$@" node "$GENERATOR" >/dev/null 2>&1; then
    echo "Local evaluation guard accepted forbidden context: $name" >&2
    exit 1
  fi
}

assert_rejected production NODE_ENV=production
assert_rejected staging APP_ENV=staging
assert_rejected deployment-staging DEPLOYMENT_ENVIRONMENT=staging
assert_rejected ci CI=true
assert_rejected aws AWS_EXECUTION_ENV=AWS_ECS_FARGATE
assert_rejected ecs ECS_CONTAINER_METADATA_URI_V4=http://169.254.170.2/v4/metadata
assert_rejected production-issuer AUTH_ISSUER_URL=https://identity.production.example/

echo "Local evaluation guards rejected production, staging, CI, AWS, ECS, and production OIDC."
