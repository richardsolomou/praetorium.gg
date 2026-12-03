#!/usr/bin/env bash
# The revisions the coverage and points lanes compare, written to $GITHUB_OUTPUT as base-sha and head-sha: what lands
# against what it lands on. GITHUB_SHA is the run's commit: on a pull request, a branch's or a batch's, GitHub's merge
# commit with the base branch's current tip, which is its first parent; on a push of main, main's head and its parent.
# The event's base SHA goes stale once the base branch moves, and the branch's own head or its fork leaves out what
# main has landed since, so neither is measured.
#
# Both revisions read the head's catalogue snapshot. A branch pinning a snapshot in a source format main cannot read
# yet lands its reader first; until then the base fails to read it and the lane fails, rather than measuring the
# branch against its own code.
set -euo pipefail
{
  echo "base-sha=$(git rev-parse "$GITHUB_SHA^1")"
  echo "head-sha=$(git rev-parse "$GITHUB_SHA")"
} >> "$GITHUB_OUTPUT"
