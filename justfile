set dotenv-load

default:
    @just --list

install:
    corepack enable
    pnpm install

# Start or reuse this worktree's persistent Vite, object storage, and Docker Postgres and Centrifugo stack
dev:
    pnpm dev

dev-status:
    pnpm exec tsx scripts/dev.ts status

dev-stop:
    pnpm exec tsx scripts/dev.ts stop

dev-restart:
    pnpm exec tsx scripts/dev.ts restart

# Stop this worktree's stack, remove its database, and remove the browser-test stacks it or a deleted worktree left behind; run once its PR has merged
teardown:
    pnpm exec tsx scripts/teardown.ts

# Export production roster selections without account data or notes
rosters-fetch snapshot="data-dev/production-rosters.json":
    node --env-file-if-exists=.env.local --import tsx scripts/productionRosters.ts fetch "{{ snapshot }}"

# Replace this worktree's running development database with a dump of production's, secrets left out; every account signs in with the preview password
production-copy:
    pnpm exec tsx scripts/productionCopy.ts

# Screenshot pages or a scripted walk of this worktree at five sizes, starting its stack when none runs: just capture /factions
[positional-arguments]
capture *args:
    pnpm exec tsx scripts/capture.ts "$@"

# Check saved selections against a catalogue, optionally comparing a baseline
rosters-audit *args:
    pnpm exec tsx scripts/productionRosters.ts audit {{ args }}

# The native application against this worktree's running preview
mobile *args:
    url="${EXPO_PUBLIC_APP_URL:-$(node --import tsx scripts/mobileAppUrl.ts ios)}" && EXPO_PUBLIC_APP_URL="$url" pnpm mobile {{ args }}

mobile-ios:
    url="${EXPO_PUBLIC_APP_URL:-$(node --import tsx scripts/mobileAppUrl.ts ios)}" && EXPO_PUBLIC_APP_URL="$url" pnpm --dir mobile ios

mobile-android:
    url="${EXPO_PUBLIC_APP_URL:-$(node --import tsx scripts/mobileAppUrl.ts android)}" && EXPO_PUBLIC_APP_URL="$url" pnpm --dir mobile android

format:
    pnpm format

lint:
    pnpm lint

# What CI's static lane finds in the files this branch changes, uncommitted ones too: formatting, type-aware lint, vocabulary and changesets
lint-changed $base="origin/main":
    #!/usr/bin/env bash
    set -euo pipefail
    from="$(git merge-base "$base" HEAD)"
    # The linter ignores the vendored components, so counting them would claim a check that never ran.
    code=('*.ts' '*.tsx' '*.js' ':!src/components/ui')
    # Through a file, so a Git failure stops the recipe instead of reading as no changes, and with NULs, so Git quotes no name.
    list="$(mktemp)"
    trap 'rm -f "$list"' EXIT
    git diff -z --name-only --diff-filter=d "$from" > "$list"
    git ls-files -z --others --exclude-standard >> "$list"
    changed=()
    while IFS= read -r -d '' file; do changed+=("$file"); done < "$list"
    if [ "${#changed[@]}" -eq 0 ]; then echo "No changed files to check."; exit 0; fi
    # A change of only images or other files the formatter doesn't know leaves it nothing to check.
    pnpm --silent exec oxfmt --check --no-error-on-unmatched-pattern "${changed[@]}"
    pnpm --silent vocabulary:check
    pnpm --silent changesets:check
    git diff -z --name-only --diff-filter=d "$from" -- "${code[@]}" > "$list"
    git ls-files -z --others --exclude-standard -- "${code[@]}" >> "$list"
    files=()
    while IFS= read -r -d '' file; do files+=("$file"); done < "$list"
    # Without a path the linter would check the whole repository.
    if [ "${#files[@]}" -eq 0 ]; then echo "No changed code to lint."; exit 0; fi
    pnpm --silent lint:files "${files[@]}"
    echo "Lint passes on ${#files[@]} changed file(s)."

build:
    pnpm build

typecheck:
    pnpm typecheck

test *args:
    pnpm exec vitest run {{ args }}
    pnpm test:python

# Fast tests without databases or subprocess-backed snapshot verification
test-unit *args:
    pnpm test:unit {{ args }}

# Database, service, authentication and snapshot integration tests; database suites need DATABASE_URL
test-integration *args:
    pnpm test:integration {{ args }}

# Rebalance the CI integration machines from the median suite times several full CI runs recorded (main skips the lane when the pull request ran it in full)
integration-durations +runs:
    for run in {{ runs }}; do gh run download "$run" --pattern 'integration-times-*' --dir "${TMPDIR:-/tmp}/praetorium-integration-times-$run"; done
    pnpm exec tsx scripts/integrationDurations.ts $(for run in {{ runs }}; do ls "${TMPDIR:-/tmp}/praetorium-integration-times-$run"/*/*.json; done)

# Time a busy round's end, every table reporting while every player reads the standings, against a throwaway Postgres
load-test-round *args:
    pnpm exec tsx scripts/loadTestRound.ts {{ args }}

# Format, lint, database, catalogue pins, build, typecheck, all Vitest and Python tests
check:
    pnpm check

# Prepare a local catalogue from the shared snapshot or pinned public sources
catalogue-prepare:
    pnpm exec tsx scripts/syncCatalogue.ts --prepare

# Activate the exact release snapshot; downloading requires private store access
catalogue-sync:
    pnpm catalogue:sync

# Validate the pinned snapshot and exercise its catalogue release flows
catalogue-preflight:
    pnpm catalogue:sync
    pnpm exec vitest run scripts/lib/offlineReferenceBundle.test.ts src/server/catalogueEditions.test.ts
    pnpm exec playwright test --grep @catalogue

# Follow the publisher's newest catalogue instead of the release pin
catalogue-latest:
    pnpm catalogue:sync --latest

# Download the verified release-pinned archive for an offline deployment
catalogue-bundle output="catalogue-snapshot.zip":
    CATALOGUE_SNAPSHOT_FILE="{{ output }}" pnpm catalogue:snapshot download

# Create a complete Git bundle at an explicit location outside this worktree
repository-backup destination:
    sh scripts/backupRepository.sh "{{ destination }}"

# Verify the pinned revisions without fetching
catalogue-check:
    pnpm catalogue:check

# Build catalogue/'s pinned sources and corrections without changing the active snapshot
catalogue-materialize *args:
    pnpm catalogue:materialize {{ args }}

# Compare configured pins with approved branch heads without activating them
catalogue-upstream:
    pnpm exec tsx scripts/syncCatalogue.ts --upstream

# Compile upstream sources into Praetorium's canonical datasheet catalogue
catalogue-compile:
    pnpm catalogue:compile

# Report canonical catalogue gaps; pass --details for every finding
catalogue-audit *args:
    pnpm exec tsx scripts/auditCanonicalCatalogue.ts {{ args }}

# Check that VS Data prices every unit the synced catalogue lists
points:
    pnpm catalogue:points

# Measure agent retrieval against the verified active snapshot
reference-evaluate:
    pnpm reference:evaluate

# Exercise the deployed agent reference, including its JavaScript-free HTML
reference-verify origin:
    pnpm reference:verify "{{ origin }}"

# Zip the ChatGPT directory plugin into dist/ for upload; its manifest, mcp.json and logo stay outside plugin/ because Claude's directory refuses an OAuth-bearing server list there and any text naming an image
plugin-zip:
    mkdir -p dist && rm -f dist/praetorium-plugin.zip
    cd plugin && zip -qr ../dist/praetorium-plugin.zip . -x '.claude-plugin/*'
    cd chatgpt && zip -qr ../dist/praetorium-plugin.zip .

e2e-install:
    pnpm exec playwright install chromium --only-shell

# Browsers against isolated local object storage and Docker Postgres and Centrifugo
e2e *args:
    pnpm exec playwright test {{ args }}

# Rerun test edits against one isolated production stack; restart after application edits
e2e-ui *args:
    pnpm exec playwright test --ui {{ args }}

# Verify a fresh production build without reading or writing the browser-test build cache
e2e-cold *args:
    PLAYWRIGHT_BUILD_CACHE=off pnpm exec playwright test {{ args }}

e2e-native-auth-ios:
    pnpm exec tsx e2e/nativeAuthIos.ts

# Save a native reference, stop its service, and reopen it from device storage
e2e-native-offline-ios:
    NATIVE_OFFLINE_VERIFY=1 pnpm exec tsx e2e/nativeAuthIos.ts

# Save the application on a running Android emulator, cut its network, and open it from a cold start
e2e-native-offline-android *step:
    pnpm exec tsx e2e/nativeOfflineAndroid.ts {{ step }}

# Build a visitor roster in the native app, sign in with a system provider, and check the account saved it
e2e-native-guest-draft-ios:
    NATIVE_GUEST_DRAFT_VERIFY=1 pnpm exec tsx e2e/nativeAuthIos.ts

e2e-trace *args:
    PLAYWRIGHT_TRACE=1 pnpm exec playwright test {{ args }}

# Rebalance the CI end-to-end runners from the median test durations several CI runs recorded
e2e-durations +runs:
    for run in {{ runs }}; do gh run download "$run" --pattern 'e2e-report-*' --dir "${TMPDIR:-/tmp}/praetorium-e2e-reports-$run"; done
    pnpm exec tsx scripts/e2eShard.ts --record $(for run in {{ runs }}; do ls "${TMPDIR:-/tmp}/praetorium-e2e-reports-$run"/*/*.json; done)

# Replace the screenshot baselines with the images a CI run's failed comparisons took
e2e-screenshots run:
    pnpm exec tsx scripts/e2eScreenshots.ts {{ run }}

# Save the store pictures' demo rosters and battle on this worktree's running preview
store-demo origin:
    PRAETORIUM_LOCAL_DEV=true CATALOGUE_DIR="${CATALOGUE_DIR:-catalogue-data}" pnpm exec tsx scripts/storeDemo.ts {{ origin }}

# Capture the store screenshots from a simulator or emulator, all or by name
store-screenshots device out *args:
    pnpm exec tsx scripts/storeScreenshots.ts --device "{{ device }}" --out "{{ out }}" {{ args }}

# Record the App Store preview video for an iphone or ipad simulator
store-preview device out size *scenes:
    pnpm exec tsx scripts/storePreview.ts --device "{{ device }}" --out "{{ out }}" --size {{ size }} {{ scenes }}

# Draw the store header, search and feature graphics around a set of iPhone screenshots
store-artwork shots out:
    pnpm exec tsx scripts/storeArtwork.ts --shots "{{ shots }}" --out "{{ out }}"

# Build the native watch companion and capture its three screens with debug demo data
watch-simulator:
    pnpm exec tsx scripts/watchSimulator.ts

watch-test:
    swift test --package-path mobile/watch
