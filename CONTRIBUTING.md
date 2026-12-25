# Contributing to Praetorium

Keep changes small, with tests for behavior that could realistically break. Discuss product-scope changes in an issue first. Agent rules: [AGENTS.md](AGENTS.md).

## Start the app

Open the repository in a GitHub Codespace or a dev container, then run `just dev`. The container has the pinned tools and runs `just install` when it is created.

To set up without a container, install Node 24.x, pnpm 12.13.0, just 1.59.0, and Docker, then run `just install` and `just dev`. Docker runs this worktree's Postgres, Centrifugo and Valkey.

No credentials are needed. See [running locally](docs/development/running-locally.md).

## Check a change

Run the checks covering your change: `just test-unit <file>`, `just test-integration <file>`, `just e2e <spec>`, and `just points` after points or legality changes. Integration tests that need a database create their own on the Postgres server `DATABASE_URL` names, such as the one `just dev` writes to `data-dev/hosted/services.json`. Suites that read the synced catalogue gate on `holdsVsData` or `holdsSummaries` (`scripts/lib/vsSnapshotPicks.ts`): without a usable snapshot they skip locally and fail in CI. Unit test files run in shared worker processes, grouped by what their source changes (`scripts/lib/unitTests/projects.ts`): mock and stub through `vi`, which is undone after each file, and put back anything else a test changes, such as a package's settings. `just check` runs formatting, lint, the database and catalogue checks, the build, typecheck and every Vitest and Python test; use it for broad changes. CI also runs the browser tests, points, catalogue coverage and the reference evaluation. Look at rendered changes in the running app.

## Pull requests and releases

Open every pull request as a draft (`gh pr create --draft`): a draft's CI runs only the static, unit and build checks. Mark it ready (`gh pr ready`) when the work is done; that runs the browser tests, integration, points and coverage, as does each later push, and the required `ready` check fails until that run passes.

A ready pull request runs only the lanes and browser specs its change can affect (`scripts/laneScope.ts`): a lane runs when a changed file is in the import graph of its entry points or among the files it reads from disk, and browser specs narrow to the specs a change edits, the client features it reaches (`e2e/selection.json`; list a new feature there) or the catalogue specs for catalogue sources and patches. A moved `catalogue.json` pin, shared code, dependencies, CI and the catalogue engine run everything. Main runs every lane in full after each merge, except those the pull request's own run already passed in full on exactly the merged files (`scripts/testedLanes.ts`; a change to CI itself always runs in full), and opens a `CI fails on main` issue when it fails. To run everything on main regardless, dispatch the `CI` workflow.

Use a conventional commit title and the [PR template](.github/pull_request_template.md). A change players can notice needs a `pnpm changeset` (`minor` feature, `patch` fix), one entry per fix: one sentence on what a player can now see or do, with no technical terms, services, or file names. Start it with the area What's new groups it under: `[rosters]`, `[simulator]`, `[battles]`, `[events]`, `[reference]`, `[assistant]` or `[app]`; `pnpm changesets:check` fails without one. Markdown emphasis and code show as formatting on What's new. Invisible changes need none, and neither does a [VS Data pin](docs/development/catalogue-data.md#vs-data-pins), which is never announced.

Report vulnerabilities through [SECURITY.md](SECURITY.md).
