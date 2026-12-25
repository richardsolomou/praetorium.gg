#!/usr/bin/env bash
# Verifies a packed snapshot, compiles the runtime the server serves, writes the offline bundle, and checks that the runtime
# projects every source record. Runs from the repository root in catalogue.yml's environment (CATALOGUE_DIR,
# CATALOGUE_SNAPSHOT_FILE, CATALOGUE_SNAPSHOT_POINTER_FILE) and writes under <build dir>.
#
# Usage: scripts/buildCatalogueRelease.sh <build dir>
set -euo pipefail

build="${1:?usage: scripts/buildCatalogueRelease.sh <build dir>}"
mkdir -p "$build/release" "$build/offline/assets"

node --expose-gc --import tsx scripts/benchmarkCatalogueMemory.ts source "$CATALOGUE_DIR" --verify > "$build/source-projections.jsonl" &
source_projections=$!
pnpm catalogue:snapshot verify
# The seed build records the compiler key the runtime is keyed by.
LOCAL_BUILD_DIR="$build/release" pnpm exec vite build --config vite.seed.config.ts
CATALOGUE_RUNTIME_STORE=off CATALOGUE_CACHE_DIR=off LOCAL_BUILD_DIR="$build/release" pnpm exec tsx scripts/compileCatalogueRuntime.ts
OFFLINE_DIR="$build/offline" pnpm exec tsx -e "import('./scripts/lib/offlineReferenceBundle.ts').then(({ writeReferenceBundle }) => writeReferenceBundle(process.env.OFFLINE_DIR, process.env.CATALOGUE_DIR))" &
offline_bundle=$!
node --expose-gc --import tsx scripts/benchmarkCatalogueMemory.ts runtime "$CATALOGUE_DIR" "$build/release/server/catalogue-runtime" --verify > "$build/runtime-projections.jsonl" &
runtime_projections=$!
wait "$source_projections"
wait "$offline_bundle"
wait "$runtime_projections"
pnpm exec tsx scripts/verifyCatalogueProjections.ts "$build/source-projections.jsonl" "$build/runtime-projections.jsonl"
