#!/bin/bash
# usage: stack.sh <label> <portbase>
set -e
cd "$(dirname "$0")/.."
P=$2
export LOCAL_APP_PORT=$((P+1)) LOCAL_INTERNAL_PORT=$((P+2)) LOCAL_POSTGRES_PORT=$((P+3)) LOCAL_CENTRIFUGO_PORT=$((P+4)) LOCAL_VALKEY_PORT=$((P+5)) LOCAL_READY_PORT=$((P+6))
export LOCAL_PUBLIC_URL=http://127.0.0.1:$((P+1)) LOCAL_VITE_ORIGIN= LOCAL_DATA_DIR=/tmp/praetorium-e2e-kat-$1 LOCAL_TEST_MODE=true NO_COLOR=
export EXPO_PUSH_ACCESS_TOKEN=unused-e2e-token BATTLEBASE_URL=http://127.0.0.1:9 BATTLEBASE_APP_URL=http://127.0.0.1:9 NEWRECRUIT_URL=http://127.0.0.1:9
export CATALOGUE_DIR=$PWD/catalogue-data npm_config_verify_deps_before_run=false
exec node --import tsx scripts/localDev.ts
