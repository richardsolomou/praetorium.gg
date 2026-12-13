# iPhone tab returns and parent flashes

The history decision and the visible flash are two separate events. The history decision determines whether the app deliberately draws the parents. The Swift cover determines whether those frames reach the player. A long browsing session can rebuild a trail in the same document. A cover failure can then expose the rebuilt trail.

The production lab was built from [main at ac3d5df](https://github.com/richardsolomou/praetorium.gg/commit/ac3d5df536f203e1dc7f445d26374d0c3031e28e), which includes [#3381](https://github.com/richardsolomou/praetorium.gg/pull/3381), [#3385](https://github.com/richardsolomou/praetorium.gg/pull/3385) and [#3387](https://github.com/richardsolomou/praetorium.gg/pull/3387). It uses the real production routes and a synthetic roster. The fake iOS bridge classifies which screen would be visible at a frame when an opaque native cover is available, missing, late or expired. It cannot observe the iOS compositor.

## Where reuse misses

[The ledger](../src/client/features/shell/nativeHistory.ts#L38) tracks router history inside the current document. [The tab memory](../src/client/features/shell/nativeTabs.ts#L33) stores a destination URL, history key, scroll and pane state in session storage. The shortcut needs a remembered key behind the current entry and the contiguous expected parent paths with the first parent at a tab boundary. A remembered destination can survive losing its shortcut.

- **Aged out in the same document.** Every push keeps only the last 50 indices. If the destination is at index `i` and there are `p` parents, the first parent is dropped at `i + 50 - p`. That is after 49 subsequent pushes for a plain roster and after 47 for a datasheet. One retained roster pane moves the first parent back another index. Age counts history pushes. A tab replay can generate two or four pushes from a single tap, and a back traversal followed by a push can shorten the retained trail. Chromium's own probe retained 50 entries. Linux WebKit retained 100 and landed at state 50 on a single `go(-50)` from state 100. Upstream WebKit currently defaults to 100. WKWebView on the device still needs verification. [Application limit](../src/client/features/shell/nativeHistory.ts#L46) · [WebKit implementation](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/WebBackForwardList.cpp)
- **Ahead or pruned, with age irrelevant.** Visit a roster and a datasheet, then use a tab to jump back to the earlier one. The later key can still exist in the browser's forward list. The code only accepts a negative delta. Any subsequent push from the earlier entry, including another tab tap, discards the forward entry in both browser and ledger. Alternating tabs can produce this even when both were opened recently. Forward traversal alone would address the first case only. [Back-only and pruning conditions](../src/client/features/shell/nativeHistory.ts#L52)
- **Wrong parent trail.** A datasheet opened with the roster's current **Open full datasheet** action is opened above the roster in the same document. #3387 preserves the roster and its pane. That datasheet has the roster under it and lacks its regular three-parent trail. The Factions tab remembers it nonetheless. A direct load at a detail, routing from a screen without a tab, a programmatic cross-section link such as global search, or a redirect that bypasses an ancestor can produce the same shape. An ordinary cross-tab link with an active source tab is intercepted and given the destination's parents. A same-path push for search/hash adds an entry above the detail and can fail the exact check too. An in-place replace can preserve the shape even when the key changes. The comparison uses parent pathnames, so a query or hash on a parent is insufficient by itself to fail it. A native fragment navigation can bypass the router's indexed push and must be treated as a separate case. [Roster link](../src/client/features/rosters/FullDatasheetLink.tsx#L10) · [Cross-tab interception](../src/client/features/shell/NativeAppNavigation.tsx#L256) · [Global search](../src/client/features/shell/GlobalSearch.tsx#L147) · [Exact parent validation and roster-pane exception](../src/client/features/shell/nativeHistory.ts#L64)
- **Document changed, but session memory survived.** Browser reload, web release recovery, a same-origin `_blank` link handled by the hosted shell, a successfully delivered warm universal link or push, and sign-in via document navigation can all produce a new ledger. The hosted shell injects `location.assign` for internal links. Password sign-in does a location replacement and the native OAuth flow posts a top-level form. The current roster full-datasheet action is already in-document in the installed app. An external-only link launch or ordinary background/foreground keeps the hosted WebView and its document when the system has kept them alive. The same-document saved/offline entry also has a router-based native link handler. [Hosted navigation](../mobile/src/navigation.ts#L37) · [Warm URL and push delivery](../mobile/App.tsx#L345) · [Password sign-in](../src/client/features/account/SignInPage.tsx#L120) · [Native exchange](../mobile/src/nativeAuth.ts#L132) · [Saved app entry](../src/client/offline/entry.tsx#L8)
- **New WebView or first deep link.** A renderer remount or truly fresh WebView can also lose session storage. If there is no remembered detail, the first tab tap goes to its root, with no parent replay. If the fresh page is itself a deep link, leaving it creates a fresh memory with no canonical ancestors and the later return replays. The screen lifecycle alone is an unlikely explanation for a report that occurs during ordinary browsing. [Renderer recovery and WebView keys](../mobile/App.tsx#L594)
- **Other guards and unusual history writes.** A missing key, key overwritten by a different entry at the same index, or an unrecorded/mismatched entry in the middle fails closed. A root or a battle/sealed-event contextual roster can have zero in-tab parents. A miss there cannot expose a deliberately drawn parent. A back-forward-cache restore can bring back the earlier document together with its own ledger. A document replacement or raw history mutation can desynchronize keys or indices. A WebKit history-state quota error could also leave the router ahead of the browser after the router has optimistically notified its ledger. This is a lower-likelihood hypothesis for ordinary reading speed. [Back destination rules](../src/client/features/shell/nativeNavigation.ts) · [WebKit state mutation checks](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/History.cpp)

## What the lab saw

All timings are individual Chromium samples from the tap. The missing-snapshot case advertises the capability and lets the live page show. It represents the failure condition, so the counts cannot be interpreted as the frequency of flashes on a phone.

| Same-document Chromium session | Reuse misses | Returns with a parent frame in the missing-snapshot arm |
| --- | ---: | ---: |
| Short canonical return to each tab | 0 / 2 | 0 / 2 |
| 60 intervening taps with the target detail untouched | 2 / 2 | 2 / 2 |
| 80 intervening taps with the target detail untouched | 2 / 2 | 2 / 2 |
| 100 intervening taps with the target detail untouched | 2 / 2 | 2 / 2 |
| Target ahead after Back in an 80-tap session | 2 / 2 | 2 / 2 |
| One new push after that Back in an 80-tap session | 2 / 2 | 2 / 2 |
| 72 mixed taps repeatedly returning to both details | 12 / 24 | 12 / 24 |

The 72-tap order was Rosters, Battles, Factions, More, Home, Battles, repeated after opening both details. All 12 Rosters returns reused history. Each of those backward trips put the later Factions entry ahead and the next Battles push removed it. All 12 Factions returns replayed and had all three parent frames. Reversing the setup makes Rosters the pruned tab in the isolated forward/prune controls.

The 60–100-tap cap misses all occurred in a single document at browser history length 50. The Rosters list frame appeared 27–28 ms after the measured tap and the builder appeared 109–110 ms after it. The first Factions parent appeared at 24–26 ms and the sheet at 262–273 ms. These are warm routes on this lab host, with no CPU slowdown.

Linux WebKit distinguished application eviction from browser eviction. The Factions target reused after 46 pushes and replayed after 47 despite retaining the target key at index 4 in a browser history of length 53. Rosters reused after 48 pushes and replayed after 49 with the target key still at index 2 and history length 53. In both misses the app dropped the first parent before it dropped the target. Browser history was still only 64–86 entries at the 60- and 80-push cap misses, and reached 100 in the 100-push runs. A canonical `go(-12)` in Linux WebKit issued one popstate at the destination and no parent render or view transition. The corrected frame sampler showed all three Factions parents after the 47-push miss. The Rosters list showed after the 49-push miss. Both parents were visible in the simulated missing-snapshot arm.

| Other phone flow | Lab outcome |
| --- | --- |
| Canonical roster loadout pane | One negative traversal to the pane. |
| Current roster-to-datasheet action | Rosters reused the pane. Factions replayed even with the sheet key present behind the current entry and before any cap. |
| Same-path router push with a fragment or search | Both replayed with the parent frames. |
| Same-path router replace with search | Both reused. |
| Global search | Selecting Necron Warriors from search bypassed the tab parent trail. Home then Factions replayed in the same document. |
| Native fragment via `location.hash` | Both replayed. The fresh fragment state broke the router's index continuity in the Chromium control. |
| Hard reload with another tab currently open | Both replayed. The detail memory survived across documents. |
| Cold direct detail or legacy faction redirect, then away and back | Both direct details replayed. The legacy URL redirected to the sheet with no recorded ancestors and also replayed. |
| Hosted same-origin new window | The real bridge intercepted a test `_blank` link and the fake shell assigned it in the active WebView. The detail key was lost across documents and replay ran. |
| Warm link or notification | Both replayed after simulating the hosted shell's same-origin `location.assign`. OS delivery itself was outside the lab. |
| Email sign-in | The lab made a real sign-in request and then performed the page's location replacement. The earlier Factions detail replayed in the new document. |
| External browser or ordinary resume with WebView retained | Opening an external browser was simulated without document navigation, and both reused. The shell's ordinary resume is a web event, with no document navigation in its handler. |

The most likely triggers are a pruned route when frequently switching tabs and cap eviction when leaving one detail alone while browsing. A same-document Factions trail built from the roster's full datasheet link is a close alternate for datasheets. Reload, sign-in and OS links are possible but unnecessary for the mid-session reproduction. A cover failure, slow capture or expiry is still required for the intentionally drawn parent to be visible on a normal iOS replay.

## How a parent reaches the screen

1. The web posts cover-on before opening the first parent. `setNativeScreenCover(true)` reports that it sent a supported bridge message. The return says nothing about whether UIKit installed a usable snapshot. The current shell routes the message through React Native to the Swift main queue. A parent can win that race. [Web post](../src/client/nativeBridge.ts#L51) · [Shell dispatch](../mobile/App.tsx#L421)
2. Swift removes prior covers, gathers every swipe-enabled `WKWebView` from connected window scenes, takes `snapshotView(afterScreenUpdates: false)` and inserts it as a sibling above each eligible view. `false` samples the last drawable content available when the main queue runs. It is not a guarantee of the outgoing frame. A late capture can even freeze the parent. A missing superview or nil snapshot is silently skipped. A blank/transparent snapshot object also has no validation, and an offscreen or wrong view says nothing about the visible view. The installed shell advertises capability based on module presence. If recognizer gating fails, the hosted WebView may turn gestures off when history Back is false. The saved WebView always disables those gestures. Either can leave the Swift filter with no eligible active view. [Snapshot code](../mobile/modules/praetorium-web-swipe/ios/PraetoriumWebSwipeModule.swift#L35) · [Gesture fallback](../mobile/App.tsx#L500) · [Capability and WebView props](../mobile/App.tsx#L632)
3. The web intentionally renders each parent, holds it for at least 40 ms after a matching `onRendered` and checks at 40 ms intervals. It uses a shared 900 ms budget for the parent chain. The destination load and render are outside that budget. If no cover was advertised, the app already has a separate path that flushes the parent history entries immediately without waiting for or intentionally drawing them. [Replay arms](../src/client/features/shell/NativeAppNavigation.tsx#L176)
4. On a normal successful destination, TanStack commits matches, awaits the React commit acknowledgment, emits `onRendered`, then resolves the navigation promise. The web restores scroll, awaits two rAF callbacks and posts cover-off. That normally gives the destination a browser rendering opportunity, independently of native message delivery. Neither navigation completion nor double rAF acknowledges a presented iPhone frame. The early-post case would reveal whichever pixels WKWebView last presented, including a parent. The code lacks a destination-key guard or cover owner. Overlapping taps can replace a cover with a new capture of an intermediate screen, or let an earlier tap remove a later tap's cover. A redirect, interrupted navigation or a stale-build reload also needs an explicit ownership or outcome rule. [Web release](../src/client/features/shell/NativeAppNavigation.tsx#L225) · [React commit acknowledgment](../src/router.tsx#L20)
5. Swift releases after two seconds from the Swift install call if that generation is still current, even if the destination failed to paint or the web sent no cover-off. A cold destination, main-thread stall or reload can last that long. The generation protects a later installation against an older **timer**. Explicit cover-off carries only a boolean. [Swift watchdog](../mobile/modules/praetorium-web-swipe/ios/PraetoriumWebSwipeModule.swift#L40)

The 4× Chromium controls used the same deep-link setup and traced main-thread Paint events. Each number is one sample in milliseconds after the tap.

| Simulated cover | First visible Rosters parent | First visible Factions parent | Interpretation |
| --- | ---: | ---: | --- |
| Immediate opaque snapshot | — | — | Underlying parents still drew. |
| Capability advertised, snapshot absent | 588 | 652 | The Rosters list and all three Factions screens reached the visibility model. |
| Snapshot taken on the first parent | 578 | 656 | The late capture held that parent until release. |
| Opaque snapshot with a forced slow destination | 2,011 | 2,018 | The watchdog exposed the last parent. Destinations arrived at 2,619 and 3,188 ms. |
| Capability omitted | — | — | Neither replay intentionally drew a parent. Destinations arrived at 301 and 205 ms. |

Paint traces place actual Chromium rendering work during the parent intervals. With an opaque snapshot, the destination frame samples were at 600 and 1,136 ms. The web posted cover-off at 604 and 1,140 ms, respectively. This controls the browser-side order. It cannot confirm when WKWebView presented those pixels or when UIKit applied the cover.

## What a reuse can show

`history.go(-n)` targets one entry. The pinned TanStack browser history processes one popstate at the landing index, then loads that location. Entries traversed over are not routed individually. The app declines the typed page transition for negative history deltas. A browser with the basic View Transition API but no typed selectors can take TanStack's untyped fallback. The app disables default root-snapshot animations there, and such a transition works with outgoing and destination snapshots. There is no deliberate intermediate parent in either case. An unresolved detail may briefly display its own pending shell, which is a separate diagnosis.

Back-forward cache normally matters only if a traversal crosses documents. The ledger admits only keys it has observed in the current document, so normal reuse cannot request such a restore. A faulty browser index mapping or a raw history write could break the assumption. On a device, measure the actual landing key and `pageshow.persisted`. A native back-swipe preview can show WebKit's saved page imagery, separately from a tab tap. UIKit/WKWebView presentation or snapshot defects are outside the fake bridge's reach. [Tab traversal](../src/client/features/shell/NativeAppNavigation.tsx#L165) · [WebKit history scheduler](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/loader/NavigationScheduler.cpp) · [Typed transition and blocker](../src/router.tsx#L17) · [Root animation rules](../src/styles.css#L1204)

## Smallest changes and risk

| Cause | Smallest fix and risk |
| --- | --- |
| Any replay can flash | Use the existing undrawn replay on iOS tab returns that have parents until native capture can be verified. About 5–15 web lines. The rebuilt parents remain in history, with stale or missing swipe previews as the trade-off. Verify a slow roster and a three-parent datasheet, and check iPhone back swipe. |
| App cap on iOS | After device verification, raise only the proven WKWebView ledger bound to the measured capacity, keeping Chromium at 50. About 10–30 web lines plus focused coverage. Add a landing-key check and bounded no-pop recovery if a limit is uncertain. A late pop racing a fallback can create the wrong stack, so gate retries by the active tap and the current key. Longer retention still eventually expires. |
| Target ahead | Allow a positive delta only for a currently valid key and the same strict canonical trail, then suppress the forward page fade for that tab traversal. About 20–50 web lines with back/forward and blocker tests. A user/browser push that destroyed those entries cannot be repaired by traversing. Undrawn replay covers that case. Per-tab independent histories are a larger design change. |
| Noncanonical roster-to-datasheet trip or same-path pushes | Keep the current roster Back behavior. Use undrawn replay on the eventual Factions-tab return. If metrics identify an ordinary same-path filter as frequent, use replace at that call site where Back has no meaningful prior view, roughly 5–15 lines. Generalizing the pane exception to arbitrary duplicate paths risks breaking Back and hash behavior. |
| A hosted native link resets the document | For a proven same-origin route where the web router is ready, consider routing via an explicit native-to-web navigation event, with hard navigation as the fallback. Roughly 30–80 lines across web and shell and a release dependency. Initial deep links, sign-in isolation and stale-build recovery still need real loads. A previous document's keys should never be trusted across them. |
| Late, absent, or cross-tap cover | Send a tap ID and wait briefly for native acknowledgment scoped to the visible WebView, with an undrawn fallback if absent or late. Native should report eligibility separately from snapshot creation and guard both cover-on and cover-off by ID. Pair release with the destination commit and a paint fence. Roughly 70–140 web/native lines and an iOS delivery. Device validation must include swipe activation, empty snapshots and rapid taps. A longer watchdog alone extends the time a broken navigation can freeze. |

**Frozen screens.** At `c332e4f0e692ab4dfa78e7b37d49a0a5348a845d`, the local `t3/frozen-tab-returns` branch keeps the DOM copy above the parents during covered replay. It hands off after the destination renders and gets two paint fences, with a 2.5-second watchdog armed at destination navigation. An available copy can mask late, missing, or expired native coverage while it is on screen. If the destination stalls past both watchdogs, the intermediate screen can show. WebKit may save the copy in the rebuilt parents' swipe previews. The branch keeps up to 12 in-memory copies for up to five minutes, requires a matching viewport/theme and clears copies around account changes. A reload, remount, expired/evicted copy, changed viewport, or deep target never frozen leaves no copy and can still expose a parent. The feature does not restore history reuse. The earlier prototype handed off to Swift after two rAFs and removed the DOM copy before replay, so its replay still depended on Swift. [Prototype](https://github.com/richardsolomou/praetorium.gg/tree/tmp/tab-switch-10x)

## One phone trace

Use a local debug ring buffer, or an opt-in event on the owner's build. On tap, allocate an ephemeral tap ID. Log the tab enum, current/destination index delta, parent count, history length and one decision reason from `reuse`, `no-memory`, `missing-key`, `new-document`, `evicted`, `pruned`, `ahead`, `no-parents`, `wrong-boundary`, or `wrong-path`. A bounded tombstone for a dropped remembered key lets the reason survive pruning. Include document age and navigation type, without sending the entry key, URL, account, roster, or datasheet ID. Log parent render and paint fences as ordinals, target render/paint fence, cover-on and cover-off sends, actual landing-key matches, settling time and `pageshow.persisted`.

On native receipt for the same tap ID, log monotonic time and sequence, iOS/app version, active WebView match, gesture-enabled state, candidate count and one outcome from `no-view`, `no-superview`, `nil-snapshot`, or `inserted`. Add removal time and reason from `explicit`, `watchdog`, `superseded`, or `view-removed`. A returned view object cannot establish pixel opacity or distinguish a stale snapshot. Screen-record the reproduction and show a tiny tap counter on the debug build to align visible frames with the trace. To align web and native clocks, record the web send and acknowledgment receive time and the native receipt and reply time on a calibration round trip. Keep comparisons within each clock or use the resulting offset bounds. That separates a missing or miscaptured snapshot, an expired or stale release, and a true WKWebView compositor issue.

## Reproduce

Match the catalogue snapshot to the tested checkout and point the stack at an isolated data directory. Install missing dependencies with `hedge heavy -- pnpm install --frozen-lockfile`. Start the production stack in a user scope. The script runs its production build through `hedge heavy`.

```bash
systemd-run --user --scope --unit=praetorium-parent-flash-47851 --slice=app.slice --collect \
  perf/stack.sh main-47851 47851 47852
```

Once port 47852 reports ready, run the focused browser lab.

```bash
export PLAYWRIGHT_PORT=47851 PLAYWRIGHT_READY_PORT=47852
export PLAYWRIGHT_DATA_ROOT=/tmp/praetorium-e2e-parent-flash-main-47851
hedge heavy -- node node_modules/@playwright/test/cli.js test -c perf/playwright.config.ts
```

To run only the browser limit probe or the cover controls, use these filters.

```bash
hedge heavy -- node node_modules/@playwright/test/cli.js test -c perf/playwright.config.ts \
  --browser=webkit -g 'browser history limit'
PERF_SCENARIOS=direct PERF_CPU=4 PERF_TRACE=1 PERF_MODES=opaque,missing,late,expire,none \
  hedge heavy -- node node_modules/@playwright/test/cli.js test -c perf/playwright.config.ts -g 'phone tab history'
```

Use `PERF_SCENARIOS` to choose flows, `PERF_MODES=opaque,missing,late,expire,none` for cover controls, `PERF_RESULTS` and `PERF_MIX_RESULTS` for local output paths, and `--browser=webkit` for the Linux WebKit control. The Chromium-only `PERF_CPU=4 PERF_TRACE=1` variant adds CPU throttling and main-thread Paint timestamps. `expire` adds a 2.05 s destination delay to exercise the two-second cover watchdog. The fake cover tracks the captured screen in the measurement, so visibility rows describe what that cover model displays. The drop labels come from observed browser writes, the destination memory and the app’s cutoff. The decision to reuse or replay comes from the actual traversal or pushes. The frame markers track render-opportunity samples and do not claim iOS scan-out.

After the lab, stop the scope with `systemctl --user stop praetorium-parent-flash-47851.scope`.
