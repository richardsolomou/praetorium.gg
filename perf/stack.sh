#!/usr/bin/env bash
# Run in its own systemd scope. Pass a unique label and a free application port.
set -euo pipefail
cd "$(dirname "$0")/.."
# Charge the production build to Hedge without holding a slot for the live server.
export ROSTER_RETURN_PNPM="$(command -v pnpm)"
export PATH="$PWD/perf/bin:$PATH"
export LOCAL_APP_PORT="$2" LOCAL_READY_PORT="$3"
export LOCAL_DATA_DIR="/tmp/praetorium-e2e-roster-return-$1" LOCAL_TEST_MODE=true
export LOCAL_PUBLIC_URL="http://127.0.0.1:$LOCAL_APP_PORT"
export EXPO_PUSH_ACCESS_TOKEN=unused-e2e-token BATTLEBASE_URL=http://127.0.0.1:9
export BATTLEBASE_APP_URL=http://127.0.0.1:9 NEWRECRUIT_URL=http://127.0.0.1:9
export CATALOGUE_DIR="$PWD/catalogue-data" npm_config_verify_deps_before_run=false
exec node --import tsx scripts/localDev.ts
