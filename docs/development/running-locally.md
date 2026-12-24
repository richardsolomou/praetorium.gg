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

- `just production-copy` replaces this worktree's running development data with a dump of the live production database, taken as the command runs: every product table but the connected apps' MCP grants, which point at the OAuth rows it leaves out, and every account with the preview password, so you can sign in as any player by their email. It needs `ssh hera` and a running `just dev`. To get the seeded preview data back, run `just dev-stop`, delete `data-dev/hosted`, and run `just dev`.
- While the web service is mid-update, the copy waits up to 10 minutes for it to settle before reading its spec, printing `waiting for <service> (<state>)` every 10 seconds, then `web service <service>: <state>`; it stops without copying if the update is still running after that.
- The dump is one `pg_dump` run inside the live database's own container on hera, so it adds load to the live site: it reads every table it copies in full and compresses it there, with no limit on CPU or disk. It only reads, and players can keep playing meanwhile, but a migration that changes a table waits until it ends, so don't run it repeatedly or around a release.
- The rows of `LEFT_OUT_TABLES` (`scripts/productionCopy.ts`) never leave hera: sessions, sign-in accounts with their password hashes and tokens, verifications, two-factor secrets, signing keys, rate limits, and OAuth clients, tokens and consents. Everything else does, players' names and email addresses included, so treat the copy as private. The dump streams straight to a file in `data-dev/` only you can read, which is deleted when the command ends, whether or not the import worked.
- The import replaces only the database of this worktree's own running `just dev`, whose address it reads from that stack's data directory, so it can't be pointed at a deployed one.
- `just rosters-fetch` reads the live database too, with one query from the production web container, never a restored backup. It exports production selections for `just rosters-audit` and `just rosters-normalise`. Keep snapshots in ignored `data-dev/` and credentials out of commands and tracked files.
- `just rosters-normalise --apply` writes to production; run it only from a checkout of the deployed release.
