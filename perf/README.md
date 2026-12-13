# Returning from a roster datasheet

The full-datasheet button in the roster loadout opens a hosted page in the current WebView. The Rosters tab then rebuilds the saved roster's history trail. Its first entry is the Rosters list, which the app intentionally draws behind a native snapshot. A missing, late, or expired snapshot can expose that draw. The Chromium replay controls the snapshot behavior so each of those claims can be checked separately.

## Why the return takes this path

1. On a phone, opening a unit's loadout adds a history entry for the same roster with `#roster-pane` and `state.rosterPane`. The usual stack is Home → Rosters list (tab boundary) → builder → builder with loadout. [Roster pane history](../src/client/features/rosters/builder/useRosterPanes.ts)
2. The full-datasheet link has `target="_blank"`. The installed shell's capture listener posts `native-open-window` and stops the click before the web tab handler sees it. The hosted shell injects `window.location.assign` into the same WebView. The new document initializes TanStack's index at zero with a fresh key. The browser has the original entries behind it, and session storage keeps the remembered roster and pane. The new document's history ledger starts empty. [The link](../src/client/features/rosters/FullDatasheetLink.tsx) · [Bridge click capture](../mobile/src/nativeActions.ts) · [Hosted navigation](../mobile/src/navigation.ts)
3. Tapping Rosters reads the saved builder and its pane. The old key is absent in this document's ledger. The return pushes `/rosters` at index 1 as the tab boundary, then the saved builder and pane at index 2. A supported cover means the list draws while the code waits for `onRendered` and at least 40 ms, checking every 40 ms up to a 900 ms replay budget. The builder then runs its own load and render. Code and query data from the earlier document can be cold. The cover-off request comes after awaiting navigation and two animation frames. [Tab switch](../src/client/features/shell/NativeAppNavigation.tsx) · [Ledger checks](../src/client/features/shell/nativeHistory.ts) · [Builder loader](../src/client/features/rosters/rosterRouteData.ts)
4. The bridge returns success when it posts the cover request. Native code later calls `snapshotView(afterScreenUpdates: false)` on swipe-enabled WebViews. It can skip a WebView, receive no snapshot, or install it after the first parent frame. A two-second native timer also removes a still-installed cover. If the swipe module exists but recognizer gating fails, the shell can turn off `allowsBackForwardNavigationGestures` while still advertising `screen-cover`. On this fresh datasheet the history gate is false, and such a WebView would be skipped by snapshot creation. [Web bridge](../src/client/nativeBridge.ts) · [Shell wiring](../mobile/App.tsx) · [Native snapshot](../mobile/modules/praetorium-web-swipe/ios/PraetoriumWebSwipeModule.swift)

[#401](https://github.com/richardsolomou/praetorium.gg/pull/401) added in-app handling of new-window links. [#1525](https://github.com/richardsolomou/praetorium.gg/pull/1525) introduced drawing each parent for WebKit’s swipe preview, making the list a possible visible intermediate frame. [#1533](https://github.com/richardsolomou/praetorium.gg/pull/1533) made the no-capability path push undrawn parents. [#3371](https://github.com/richardsolomou/praetorium.gg/pull/3371) reduced the parent hold from 120 to 40 ms. [#3370](https://github.com/richardsolomou/praetorium.gg/pull/3370) stages rows on an initial Rosters paint. [#3381](https://github.com/richardsolomou/praetorium.gg/pull/3381) added the same-document history shortcut, and left both replay arms in place. Reverting it would preserve the mechanism.

## Browser measurements

The production builds were [current main](https://github.com/richardsolomou/praetorium.gg/commit/01b7e204c21ef977cbc8d3d3bd2ebf736065c560), [the first parent of #3381](https://github.com/richardsolomou/praetorium.gg/commit/9559216fe108e875085b52625ee219dd2bf5fd5f) and [the first parent of #3371, also before #3370](https://github.com/richardsolomou/praetorium.gg/commit/cb09c6ba4a4d081941585fa958addd6f8a9c2823). Timings are individual samples from the tab tap in Chromium, with the CPU slowed 4×.

| Current main, Rosters route warmed        | First list frame under the cover | First visible list frame | First visible builder frame |
| ----------------------------------------- | -------------------------------: | -----------------------: | --------------------------: |
| Snapshot installed immediately            |                           204 ms |                        — |                    1,065 ms |
| Cover capability omitted                  |                                — |                        — |                      655 ms |
| Cover advertised, snapshot missing        |                           204 ms |                   204 ms |                      975 ms |
| Snapshot captured after the list appeared |                           202 ms |                   203 ms |                    1,038 ms |

The same warm-route control exposed the list on both earlier revisions. Before #3381 the missing-snapshot list was visible from 203 to 992 ms. Before #3370 and #3371 it was visible from 205 to 1,013 ms. An immediate snapshot masked the list on both revisions. Omitting the capability kept the list out of the visible sequence and reached the builder at 674 and 704 ms respectively.

In the missing-snapshot trial the list heading appeared at 204 ms and the roster rows at 473 ms. The route had already pushed the builder URL at 238 ms. Builder loading finished at 578 ms, React reported the render at 894 ms, and the first builder frame arrived at 975 ms. Chromium recorded Paint events while the list was up. In the covered control, the builder frame preceded the cover-off request by 47 ms.

With the fresh document's list route cold, it missed the replay budget in the measured runs. The builder push followed the list push by about 1.1 seconds with the capability advertised, and the frame landed around 2 seconds after the tap on all three builds. In the earlier main pilot the builder push was 1,069 ms, first builder frame 1,667 ms, and cover-off request 1,788 ms. Much of the wait came from the parent replay budget and then the builder's loader and render. The bootstrap query already had persisted data when it fetched in the measured samples. Device CPU, the roster, and network conditions can change these times.

Programmatic Back returned straight to the original roster pane on all three revisions with and without the capability. The simulated shell received an off swipe gate on the newly loaded sheet because that document started at index zero. The test makes an explicit browser history traversal and checks the landing screen.

Factions → sheet → Home → Factions on main returned to the original sheet with `go(-1)` at 5–6 ms, `popstate` at 23 ms, and the visible sheet at 212 ms under either capability. Before #3381 it made four pushes. It took 806 ms with the simulated cover and 212 ms with it disabled. Main also reused the trail when the document started at the Factions root. The in-document roster-link control still made both Rosters pushes because of the pane entry. Its list rendered at 153 ms under the cover and its builder frame was visible at 563 ms.

## When the shortcut applies

The immediate Factions → Necrons → Datasheets → sheet → Home → Factions round trip keeps a usable trail when Factions starts at index zero or was opened as a tab with a boundary. A sheet loaded as a fresh document has no recorded ancestors. A missing, evicted, or noncanonical trail also replays. The roster full-datasheet link loses the whole ledger on hosted navigation. Removing `_blank` in the installed app would retain the ledger, but the phone loadout entry has another builder entry immediately before it. The shortcut currently expects the first ancestor to be the Rosters list.

The web can explain the fallback and show the parent frame with a simulated cover failure. Actual installation, capture timing, expiry, any WebKit back-forward cache restore, gesture gating and swipe snapshots require a physical iPhone trace. The fallback runs pushes, with no multi-entry traversal on the reported tap. A programmatic browser Back tests the committed history movement. The on-device gesture has its own gate and compositor.

## Smallest changes

For a web-only flash fix, use the existing undrawn replay for this one-parent Rosters fallback, then verify the destination under a cold roster bootstrap. That is roughly 10–20 lines and gives up a fresh WebKit preview for that rebuilt entry. Switching to undrawn fallback after a native cover acknowledgement would retain previews when available, but the handshake needs native delivery and sufficient tap activation time.

To speed up the actual trip while keeping the original previews, make the full-datasheet link use the existing in-document cross-tab route inside the installed app. Extend history reuse only for validated roster pane entries backed by the same builder, preserving the original boundary and pane stack. Roughly 40–80 product lines across the link and history helper, plus a focused regression scenario. The risk is how it changes the outbound Factions trail and the Back and close-pane sequence. The same-document link on its own still falls back on a phone.

## Reproduce

Use the catalogue and dependencies matching the build under test. The browser driver can run from the research branch against each revision's own stack. Copy `perf/stack.sh` and `perf/bin/pnpm` to the same paths in each detached build worktree before starting it.

```bash
systemd-run --user --scope --unit=praetorium-roster-debug-main --slice=app.slice --collect \
  perf/stack.sh main-47811 47811 47812
```

Wait for the production stack to report ready. From the research worktree, point the driver at the same ports and stack label.

```bash
PLAYWRIGHT_PORT=47811 PLAYWRIGHT_READY_PORT=47812 \
  PLAYWRIGHT_DATA_ROOT=/tmp/praetorium-e2e-roster-return-main-47811 \
  PERF_RESULTS=/tmp/roster-return-main.json \
  hedge heavy -- node node_modules/@playwright/test/cli.js test -c perf/playwright.config.ts
systemctl --user stop praetorium-roster-debug-main.scope
```

The driver creates a synthetic Necrons roster and opens the real loadout link. It uses a 390 × 844 Chromium touch context and 4× CPU slowdown on tab return. `covered` models an immediate opaque snapshot of the outgoing screen. `without-cover` omits the capability. `snapshot-missing` advertises it while showing the live WebView. `snapshot-after-parent` models a capture taken once the list draws. Screen samples come from animation frames and Chromium records Paint events independently. The native bridge posts are real JavaScript from the application. Browser-side simulation handles the native responses. The harness advertises only the bridge capabilities it simulates and uses browser storage for the fixture.

`PERF_FLOWS` and `PERF_VARIANTS` select comma-separated flows and cover arms. `PERF_ROUNDS` defaults to one. `PERF_CPU` defaults to four. Set `PERF_DWELL_MS=1200 PERF_WARM_ROSTERS=true PERF_FLOWS=roster-tab` for the warm-route control. This explicitly preloads the list in the datasheet document before starting the timer. `PERF_RESULTS` writes local JSON with the sampled screen, router phases, query starts, history writes, and bridge messages. The `roster-link-self` control removes `target` from the one real link before tapping it.
