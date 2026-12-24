#!/usr/bin/env bash
# Fails a pull request whose lists price or are judged differently than on its base while ASSESSMENT_VERSION stays, as every
# stored price would then answer the old way. Run in CI on the merge commit, whose first parent is the base.
set -euo pipefail

check=scripts/checkAssessmentVersion.ts
base="$RUNNER_TEMP/base"
git worktree add --quiet --detach "$base" "$GITHUB_SHA^1"

version() { grep -F 'export const ASSESSMENT_VERSION' "$1/src/server/pricingFingerprint.ts"; }
skip() { echo "$1, so there is nothing to compare"; exit 0; }
[ "$(version .)" = "$(version "$base")" ] || skip 'ASSESSMENT_VERSION moves'
# A change to `catalogue/` gets a new pin, which moves the key of every stored price it reprices, and the base's code holds
# the old ID maps.
git diff --quiet "$GITHUB_SHA^1" "$GITHUB_SHA" -- catalogue catalogue.json || skip 'The catalogue changes'

if git diff --quiet "$GITHUB_SHA^1" "$GITHUB_SHA" -- package.json pnpm-lock.yaml pnpm-workspace.yaml; then
  ln -s "$PWD/node_modules" "$base/node_modules"
else
  (cd "$base" && pnpm install --frozen-lockfile --prefer-offline)
fi

export CATALOGUE_DIR="$PWD/catalogue-data"
out="$(mktemp -d)"
# The base's copy of the check runs on this change's code too, so an edit to the check can't hide a difference.
copy=scripts/.checkAssessmentVersion.base.ts
cp "$base/$check" "$copy"
trap 'rm -f "$copy"' EXIT
price() { node --import tsx "$1" price "$out/lists.json" "$out/head.json"; }

# Not `pnpm exec`, which may install, and the base's node_modules can be this checkout's own.
# The base writes the lists, since the stored prices are of lists its code saved.
(cd "$base" && node --import tsx "$check" lists "$out/lists.json")
(cd "$base" && node --import tsx "$check" price "$out/lists.json" "$out/base.json") &
if ! price "$copy"; then
  echo "::warning file=$check::The base's copy of this check does not run on this change's code, so the change's own copy prices it. Read its edits for one that hides a difference."
  price "$check"
fi
wait $!
# A rename of something the check reads can look like a difference to the base's copy. It fails too, as nothing here can
# tell it from a hidden one, and a bump only reprices the stored lists.
git diff --quiet "$GITHUB_SHA^1" "$GITHUB_SHA" -- "$check" ||
  echo "This change edits the check, so the base's copy decides: a difference it reports needs a bump, even one only a rename causes."
(cd "$base" && node --import tsx "$check" compare "$out/base.json" "$out/head.json")
