#!/usr/bin/env bash
# The revisions the coverage and points lanes compare, written to $GITHUB_OUTPUT as base-sha and head-sha, from
# GITHUB_SHA (the run's commit: a pull request's merge commit), HEAD_SHA (the branch's head) and BASE_REF (the branch it
# merges into, main where there is none).
set -euo pipefail
# The event's base SHA goes stale once the base branch moves; the merge commit's first parent is what it merges into.
base_sha="$(git rev-parse "$GITHUB_SHA^1")"
head_sha="$GITHUB_SHA"
if ! git diff --quiet "$base_sha" "$GITHUB_SHA" -- catalogue.json; then
  # A branch pinning its own snapshot is measured from where it left its base branch to its own head, so the pair holds
  # exactly its changes. No parent of its head will do: after the branch merges main, that parent is the branch's own
  # previous commit, which already holds its changes and hides what they lose. On the base branch itself the fork is
  # the head, whose parent is then the base.
  head_sha="$(git rev-parse "$HEAD_SHA")"
  base_sha="$(git merge-base "$head_sha" "origin/${BASE_REF:-main}")"
  if [[ "$base_sha" == "$head_sha" ]]; then
    base_sha="$(git rev-parse "$head_sha^")"
  fi
fi
{
  echo "base-sha=$base_sha"
  echo "head-sha=$head_sha"
} >> "$GITHUB_OUTPUT"
