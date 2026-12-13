# Keep-alive tabs spike (throwaway, no PR)

The spike keeps each bottom-bar tab's last screen (home, rosters, battles, factions, more) mounted under React 19
`<Activity mode="hidden">` and shows only the active tab's screen. `src/client/features/shell/KeepAliveOutlet.tsx`
replaces the page `<Outlet />` in `AppShell`. Each kept tab gets a proxy router whose stores read live while the
rendered leaf match belongs to that tab. While the leaf match belongs to another tab, the proxy returns the last state
that belonged to its own tab. So a hidden tree never renders another tab's route, and never reads a match store the
router has emptied.

Set `localStorage['praetorium.keep-alive-spike'] = 'off'` to mount only the active tab through the same wrappers. With
that switch, one build serves both sides of an A/B run.

## Run

1. `hedge heavy -- node --import tsx perf/prebuild.mts data-dev/<dir>` builds the production browser-test bundle into
   the e2e build cache.
2. `systemd-run --user --scope --unit=<name> --slice=app.slice --collect bash -c 'perf/stack.sh <label> <portbase>'`
   starts a production test stack. Its data must sit under `/tmp/praetorium-e2e-*`, because `localDev.ts` refuses
   any other place in test mode.
3. `PERF_LABEL=<name> [PERF_KEEP_ALIVE=off] PLAYWRIGHT_PORT=… PLAYWRIGHT_READY_PORT=… PLAYWRIGHT_DATA_ROOT=… pnpm exec playwright test -c perf/playwright.config.ts`
   runs the measurement.

Setup: Chromium at 390×844 with touch, isMobile, DPR 3, and 4x CPU throttling through CDP. The harness signs up a new
account, which gets one roster with 6 units, one practice battle in setup, and no other lists. Each tap is timed from
the click handler to the first frame and task after `onRendered` for the destination. Each figure is the median of 7.

## Results (median ms)

`base` is `main` at 8c31e11ca. `off` and `on` are the spike build with keep-alive off and on, two interleaved passes
each (14 taps per figure).

| Scenario | base | off | on | Δ on vs off |
| --- | --- | --- | --- | --- |
| Home root | 148 | 161 | 130 | −32 (−20%) |
| Rosters root | 175 | 178 | 170 | −8 (−4%) |
| Battles root | 88 | 88 | 89 | +1 (0%) |
| Factions root | 162 | 163 | 110 | −54 (−33%) |
| More root | 94 | 94 | 73 | −21 (−22%) |
| Saved roster (deep) | 275 | 280 | 202 | −78 (−28%) |
| Battle (deep) | 225 | 219 | 218 | −2 (−1%) |
| Faction (deep) | 136 | 142 | 125 | −16 (−12%) |
| Datasheet (deep) | 167 | 176 | 159 | −16 (−9%) |

The raw data is in `results/*.json`: per-tap times, phase medians, requests, WebSocket frames, heap, scroll, and what
each kept tab holds.
