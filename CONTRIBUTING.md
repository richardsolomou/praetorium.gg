# Contributing to Praetorium

Keep changes small, with tests for behavior that could realistically break. Discuss product-scope changes in an issue first. Agent rules: [AGENTS.md](AGENTS.md).

## Start the app

Open the repository in a GitHub Codespace or a dev container, then run `just dev`. The container has the pinned tools and runs `just install` when it is created.

To set up without a container, install Node 24.x, pnpm 12.13.0, just 1.59.0, and Docker, then run `just install` and `just dev`. Docker runs this worktree's Postgres, Centrifugo and Valkey.

No credentials are needed. See [running locally](docs/development/running-locally.md).

## Check a change

Agents leave the test suites to CI ([agent rules](CLAUDE.md#rules)). Run the checks covering your change: `just lint-changed`, which checks the formatting, lint, vocabulary and changesets of the files your branch changes, `just test-unit <file>`, `just test-integration <file>`, `just e2e <spec>`, and `just points` after points or legality changes. Integration tests that need a database create their own on the Postgres server `DATABASE_URL` names, such as the one `just dev` writes to `data-dev/hosted/services.json`. Suites that read the synced catalogue gate on `holdsVsData` or `holdsSummaries` (`scripts/lib/vsSnapshotPicks.ts`): without a usable snapshot they skip locally and fail in CI. Unit test files run in shared worker processes, grouped by what their source changes (`scripts/lib/unitTests/projects.ts`): mock and stub through `vi`, which is undone after each file, and put back anything else a test changes, such as a package's settings. `just check` runs formatting, lint, the database and catalogue checks, the build, typecheck and every Vitest and Python test; use it for broad changes. CI also runs the browser tests, points, catalogue coverage and the reference evaluation. Look at rendered changes in the running app.

## Pull requests and releases

Open every pull request as a draft (`gh pr create --draft`): a draft's CI runs only the static, unit and build checks. Mark it ready (`gh pr ready`) when the work is done; that runs the browser tests, integration, points and coverage, as does each later push, and the required `ready` check fails until that run passes. A push just before you mark it ready leaves two runs on one commit, and the draft's reports `ready` as failed: read the run that marking it ready started, and never rerun the draft's, which cancels it.

A ready pull request runs only the lanes and browser specs its change can affect (`scripts/laneScope.ts`): a lane runs when a changed file is in the import graph of its entry points or among the files it reads from disk, and browser specs narrow to the specs a change edits and the client features it reaches (`e2e/selection.json`; list a new feature there). Catalogue data, shared code, dependencies, CI and the catalogue engine run everything. Main runs every lane in full after each merge, except those the pull request's own run already passed in full on exactly the merged files (`scripts/testedLanes.ts`; a change to CI itself always runs in full), and opens a `CI fails on main` issue when it fails. To run everything on main regardless, dispatch the `CI` workflow.

Use a conventional commit title and the [PR template](.github/pull_request_template.md). A change players can notice needs a `pnpm changeset` (`minor` feature, `patch` fix), one entry per fix: one line of about fifteen words, 22 at most, on what a player can now see or do and why they would want it, clear to someone who has never seen the feature, with no technical terms, services, or file names. Start it with the area What's new groups it under: `[rosters]`, `[simulator]`, `[battles]`, `[events]`, `[reference]`, `[assistant]` or `[app]`; `pnpm changesets:check` fails without one. Markdown emphasis and code show as formatting on What's new. Invisible changes need none, and neither does a [VS Data pin](docs/development/catalogue-data.md#vs-data-pins), which is never announced.

What's new shows these lines day by day, with fixes folded away, and Discord posts them. A big feature also gets a picture there: its pull request adds a story to `src/client/features/changes/stories.ts`. A story is for something players couldn't do before that most users of that area would want to know about: never an improvement, a fix, new datasheets, or an assistant tool's option. When in doubt, leave it out. A feature built over several pull requests gets one story, in the last of them. A story is a card, not an explanation: a short title that the feature's changeset opens with, whose line it replaces on the page, one more line, a picture, and the section of the docs that explains the feature, so write that section first. Add its frame to `scripts/captureStories.ts` and run `pnpm exec tsx scripts/captureStories.ts <dev server address> <story slug>` against `just dev`: one part of a screen, readable on a phone, with no real player in it. A story written for a feature that shipped long ago takes `addedLater`, so nobody is told about it as news. When the feature changes later, update the docs and leave its story alone. Take a story down with its screenshot once it is no longer true, and add a new one only for an addition as big as the first.

Report vulnerabilities through [SECURITY.md](SECURITY.md).
