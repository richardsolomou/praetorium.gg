#!/usr/bin/env bash
# The revisions the coverage and points lanes compare, written to $GITHUB_OUTPUT as base-sha and head-sha: what lands
# against what it lands on. GITHUB_SHA is the run's commit: on a pull request, a branch's or a batch's, GitHub's merge
# commit with the base branch's current tip, which is its first parent; on a push of main, main's head and its parent;
# on a manual run of another branch, its head and its fork from main.
# The event's base SHA goes stale once the base branch moves, and the branch's own head or its fork leaves out what
# main has landed since, so neither is measured.
#
# Both revisions read the head's catalogue snapshot. A branch pinning a snapshot in a source format main cannot read
# yet lands its reader first; until then the base fails to read it and the lane fails, rather than measuring the
# branch against its own code.
set -euo pipefail
base_sha="$(git rev-parse "$GITHUB_SHA^1")"
# A manual run on a branch measures the whole branch from where it left main, as its pull request would, never its tip
# against the tip's parent alone, which would pass a loss an earlier commit made.
if [[ "${GITHUB_EVENT_NAME:-}" == workflow_dispatch && "${GITHUB_REF:-}" != refs/heads/main ]]; then
  base_sha="$(git merge-base origin/main "$GITHUB_SHA")"
fi
{
  echo "base-sha=$base_sha"
  echo "head-sha=$(git rev-parse "$GITHUB_SHA")"
} >> "$GITHUB_OUTPUT"
