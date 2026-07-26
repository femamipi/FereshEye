#!/usr/bin/env bash
set -euo pipefail

RUNTIME_DIR="${LOCAL_EVAL_RUNTIME_DIR:-${TMPDIR:-/tmp}/eagleeye-local-product-evaluation}"
ENV_FILE="$RUNTIME_DIR/runtime.env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "Local evaluation has not been initialized. Run ./ops/local-evaluation/start.sh." >&2
  exit 1
fi
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
printf 'Username: %s\nPassword: %s\n' \
  'analyst@eagleeye.local' \
  "$LOCAL_EVAL_USER_PASSWORD"
