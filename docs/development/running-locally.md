# Running locally

## Catalogue

- `just dev` builds a missing catalogue from public sources; never ask for credentials or a rules-version choice.
- `just catalogue-sync` needs `R2_*` credentials in the main checkout's ignored `.env.local` for an uncached snapshot.
- Never edit the shared snapshot cache in place; `CATALOGUE_CACHE_DIR=off` gives worktree-local copies.
- Builds delete compiled runtimes and offline references in the shared cache that no build has written or restored for three days.

## Development lifecycle

- When a tool pin changes in `mise.toml`, `package.json`, or `Dockerfile.node`, change it in `.devcontainer/Dockerfile` too.
- In a Codespace, open the forwarded port 3000 for the app.
- Run `just dev` after any checkout, pull, or merge, and use the URL it prints; a stale lockfile leaves pages that never finish loading.
- `just dev` runs this worktree's Postgres, Centrifugo and Valkey in Docker on free loopback ports; the database lives in a Docker volume, so it survives `just dev-stop` and restarts, and Valkey keeps nothing. `data-dev/hosted/services.json` holds the `DATABASE_URL`, `VALKEY_URL` and realtime settings scripts need to reach them.
- `just dev-status` reports, `just dev-stop` stops only this worktree's stack, `just dev-restart` reloads after startup or catalogue changes, and `just teardown` runs once the branch's pull request has merged; it also removes the database volume and any stack's containers left by a removed worktree.
- Never kill a process by a shared port or a broad process-name match. On a collision with an explicit `LOCAL_*_PORT`, pick another free port.
- Startup applies pending migrations from `drizzle/`. Deleting `data-dev/hosted` starts the next `just dev` on an empty, freshly seeded database. Logs: `data-dev/dev.log`.

## Browser tests

- `just e2e` runs isolated production-mode stacks, each with its own in-memory Postgres, Centrifugo and Valkey containers; never test against the interactive Vite preview, which skips production hydration.
- Before hydration, presses, link navigations, and typed values are lost; retry until the outcome appears (`retryUntilVisible`, `followLink` in `e2e/account.ts`), never wait for time.
- `signUp` creates the account through the auth endpoint and loads no page, so open one before reading the signed-in app; `signUpThroughForm` is for tests about signing up.
- `seededRoster` saves a roster straight into the signed-in account and opens it, as the setup would have made it; `createRoster` goes through the setup dialog, for tests about creating or first saving a roster, or that need the device to have saved work.
- A changed URL can precede the routed content; wait for the destination heading.
- Concurrent-tab save assertions check the persisted result, since either tab can flush the shared queue.
- Specs calling `browser.newContext()` import `test` from `e2e/test.ts` so contexts close.
- Live battle pages never reach `networkidle`; scope assertions to `data-unit`, `data-roster`, and `data-person`.
- Test titles must differ after punctuation is removed.
- Design screenshots go through `screenshot` in `e2e/screenshots.ts`, which writes them only outside CI.
- Screenshot baselines (`toHaveScreenshot`) come only from the Linux CI runner, because fonts render differently elsewhere. After a run fails a comparison, `just e2e-screenshots <run id>` copies the runner's images over the baselines; look at each one before committing it.

## Load test

- `just load-test-round` times the end of a busy tournament round and group league round against throwaway Postgres, Centrifugo and Valkey containers, with options in `scripts/loadTestRound.ts`. Timings depend on the machine, so compare a change with a run of `main` on the same machine.

## Production data

- `just production-copy` replaces this worktree's running development data with the latest production backup, at most 13 hours old: every product table but the connected apps' MCP grants, which point at the OAuth rows it leaves out, and every account with the preview password, so you can sign in as any player by their email. It needs `ssh hera` and a running `just dev`. To get the seeded preview data back, run `just dev-stop`, delete `data-dev/hosted`, and run `just dev`.
- While the web service is mid-update, the copy waits up to 10 minutes for it to settle before reading its spec, printing `waiting for <service> (<state>)` every 10 seconds, then `web service <service>: <state>`; it stops without copying if the update is still running after that.
- The backup is restored on hera in a container with no network, so a copy never reaches players. Sessions, tokens, password hashes, two-factor secrets and signing keys stay on hera, and the transfer file in `data-dev/` is deleted after the import.
- Only a database whose auth issuer is on this machine accepts copied rows, so no deployed database can be overwritten this way. Exports read the restored backup page by page, which is exact only because nothing writes to it.
- `just rosters-fetch` exports production selections for `just rosters-audit` and `just rosters-normalise`. Keep snapshots in ignored `data-dev/` and credentials out of commands and tracked files.
- `just rosters-normalise --apply` writes to production; run it only from a checkout of the deployed release.
