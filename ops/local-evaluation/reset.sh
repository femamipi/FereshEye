#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNTIME_DIR="${LOCAL_EVAL_RUNTIME_DIR:-${TMPDIR:-/tmp}/eagleeye-local-product-evaluation}"

"$ROOT/ops/local-evaluation/stop.sh"
rm -rf "$RUNTIME_DIR"
echo "Removed only ephemeral local evaluation configuration and logs."
echo "Shared Docker development data was preserved; start.sh reapplies fixtures idempotently."
