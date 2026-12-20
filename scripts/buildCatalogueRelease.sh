#!/usr/bin/env bash
# The release block both catalogue workflows run on a packed snapshot: verify it, compile the runtime the server serves,
# write the offline bundle, and check the runtime projects every source record. catalogue.yml runs it on the snapshot it
# publishes; catalogue-vs-only.yml on the staged VS-only one, which nothing publishes.
#
# Usage: scripts/buildCatalogueRelease.sh <build dir>
# Runs from the repository root with the calling job's catalogue environment: CATALOGUE_DIR, CATALOGUE_SNAPSHOT_FILE,
# CATALOGUE_SNAPSHOT_POINTER_FILE, and CATALOGUE_DISABLED_SOURCES when a source is left out. Writes
# <build dir>/release (seed build and runtime), <build dir>/offline and the two projection files.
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
