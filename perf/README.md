# Phone tab render research

The baseline is main at `cb09c6ba4` with PR 3370 at `bafcc1dda` and PR 3371 at `81faaa366` merged in. The merge commit is `8a919687c`. [Issue #3365](https://github.com/richardsolomou/praetorium.gg/issues/3365) · [#3370](https://github.com/richardsolomou/praetorium.gg/pull/3370) · [#3371](https://github.com/richardsolomou/praetorium.gg/pull/3371)

## Result

Start with visible-first rendering on Home and Factions. It took Home from 437 to 298 ms on first visit and from 249 to 156 ms on warm return. Factions went from 404 to 171 ms on first visit and from 262 to 196 ms on warm return. The saved roster builder and faction detail also benefited. Hold CSS containment on interactive rows pending the accessibility check on devices.

Each cell is **first visit after idle preload / warm return**, in milliseconds. There were seven samples for every cell and 700 taps in total.

| Screen | baseline | css | stage | geometry | all |
| --- | ---: | ---: | ---: | ---: | ---: |
| Home | 437 / 249 | 387 / 236 | 298 / 156 | 441 / 259 | 265 / 155 |
| Rosters | 332 / 265 | 309 / 269 | 314 / 266 | 269 / 251 | 280 / 249 |
| Battles | 244 / 215 | 242 / 222 | 244 / 214 | 219 / 211 | 223 / 243 |
| Factions | 404 / 262 | 350 / 245 | 171 / 196 | 388 / 287 | 181 / 138 |
| More | 298 / 174 | 263 / 175 | 284 / 189 | 248 / 164 | 269 / 154 |
| Saved roster | 591 / 348 | 644 / 375 | 510 / 307 | 629 / 429 | 555 / 273 |
| Battle detail | 804 / 438 | 887 / 434 | 796 / 449 | 835 / 447 | 854 / 411 |
| Faction detail | 272 / 256 | 243 / 289 | 221 / 209 | 235 / 239 | 206 / 202 |
| Datasheet list | 458 / 299 | 406 / 276 | 435 / 316 | 438 / 307 | 464 / 285 |
| Datasheet detail | 321 / 277 | 323 / 241 | 317 / 248 | 313 / 242 | 340 / 254 |

The Rosters first-visit cells are shell paint. All 35 first visits showed zero saved rows in that frame. The first populated paint took 847 ms on the baseline, 879 with CSS, 882 with Stage, 849 with Geometry and 856 with All. The default library route preloads the route module and account, and the mounted library then starts `savedRosterSummariesQuery` and the visible rows' page queries. A faster shell does little for the wait to use a roster.

Home's `HomeView.Columns` accounts for much of the browser work. Staging its lower sections cut the median after-commit interval from 207 to 100 ms on first visit and 117 to 51 ms warm. Layout work through first paint fell from 90 to 46 ms first and from 45 to 16 ms warm. Browser work in the next 250 ms increased from 18 to 111 ms first and from 6 to 80 ms warm. Factions likewise drew 9 of 36 rows initially and the builder drew 6 of 19. These changes move some work after the first frame, so the first scroll or tap after the switch is part of the proof for shipping a slice.

`PageTabs.useActiveTabInView` spent 50 / 39 ms on the Rosters baseline and 50 / 40 ms on Battles in its bounding-box reads and scroll assignment. Skipping the first reveal removed those calls and reduced the commit interval by 63 / 36 ms on Rosters and 58 / 40 ms on Battles. The after-commit interval grew in both screens. The net win is smaller because the browser still lays out the new content.

CSS reduced style and layout most clearly on the 76-row datasheet list. Warm style fell from 58 to 42 ms and layout from 23 to 13 ms. All 76 rows still mounted in the first frame, and the commit interval remained 140 ms warm. On its own CSS saved a paired median of 39 / 37 ms on the list and 3 / 43 ms on the datasheet detail. The other results and the accessibility probe make this a targeted experiment, with device proof before changing interactive rows.

## What to build next

Expected savings below are paired median tap-to-paint differences from the corresponding isolated variant, **first / warm**. Each estimate is for this fixture and throttle. The code sizes are estimates for reviewable production PRs.

| Rank | PR | Expected savings | Confidence |
| --- | --- | --- | --- |
| 1 | Stage Home's lower `HomeView.Columns` sections after its first phone frame. Keep the greeting and whichever lead content the account has. About 90 lines. | 167 / 101 ms on Home. | High in the lab. Faster in all 14 matched visits. |
| 2 | Stage `FactionIndexPage` shelves and `FactionPage` detachments, using the existing hook. Preserve counts and filter behavior, and guard against scroll or anchor restores. About 140 lines. | 232 / 63 ms on Factions and 69 / 40 ms on faction detail. | High first-visit. Medium-high on warm returns, faster in 6 of 7 pairs on both screens. |
| 3 | Skip the initial `PageTabs` geometry reads when the leading tab is already visible. Keep reveal for a later active tab and for changes within the rail. About 35 lines. | 64 / 9 ms on Rosters and 10 / 8 ms on Battles. | High for eliminating the measured reads. Medium for total tap time, with more benefit on first Rosters visits. |
| 4 | Stage later `RosterUnitShelves` entries when a saved editor opens at the top. Keep toolbar, totals, selected groups and remembered pane content ready. About 160 lines. | 81 / 75 ms on the builder. | Medium. Faster in 6 of 7 pairs both ways on a 19-pick army. Prove larger lists and deep inner scroll before merging. |
| 5 | Warm the owned Rosters summary and initial page data from the existing idle pipeline. Scope it to the remembered/default view and preserve the slow-connection guard. About 180 lines. | Unmeasured. The baseline has 515 ms between the shell and row medians as a target for investigation. | High that the data gap exists. Low on recoverable time until a prototype measures the query and pricing path. |

Leave the interactive CSS variant parked. Its 37 ms warm list gain is worth revisiting if off-screen links remain exposed to assistive technology. The full combination also regressed warm Battles from 215 to 243 ms and first battle detail from 804 to 854 ms by the cell medians. Those cases give little reason to ship the switches as a bundle.

## The 100 ms target

Every median exceeded 100 ms. The nearest combined warm results were Factions at 138 ms, More at 154 ms, and Home at 155 ms. More is a useful control for the destination work. Its content and geometry stayed the same, and its paired warm change was 0 ms.

Home, Factions and faction detail still spend time before the router and on the remaining visible layout. Rosters and Battles root still draw the header, filters and first batch. Rosters first visits also wait for the rows. The saved builder and battle tracker need cuts to the visible screen's own work. With every switch enabled, their warm commit intervals alone were 172 and 154 ms. The full datasheet list still mounts all 76 links. Datasheet detail still draws its weapon tables and rules before or around the first frame.

The iOS native cover path adds the rendering and hold of each successfully drawn parent. A datasheet detail has three parents, so the three 40 ms holds alone exceed 100 ms before its destination draws. The iPhone back-swipe requirement determines how much of that path can change.

## Method

The harness signs in to an isolated local production stack. It creates 25 private rosters, a 19-pick Aeldari roster for the builder, and 20 battles from the local preview fixtures. The measured battle is in play with rosters attached. The Aeldari reference lists 76 datasheets. Wraithknight is the measured detail. The timings are for 390 × 844 Chromium with touch, DPR 3, and 4× CDP CPU slowdown. The deep switches use the browser and Android history path. The iOS native screen cover and the back-swipe preview need an iPhone measurement.

All five variants use one build. The baseline uses the existing render choices with the measurement markers installed. CSS uses `content-visibility: auto` with an estimated logical block size on battle cards, roster rows, faction and datasheet rows, detachment rows, lower Home sections and sections on the datasheet detail. The estimates range from 3 to 12 rem of content height. The `auto` size remembers the measured height within the life of that element. Stage reuses `useLightFirstPaint` for Home, nine leading faction rows, six detachments, and six saved-roster entries. Geometry skips the initial scroll-to-centre calculation when the leading page tab is already selected. All turns on those three switches.

Each round rotates the variant order and starts fresh browser contexts. A deep first visit restores the intended remembered address into session storage before the starting document loads. This lets the application's own idle queue preload its actual destination without drawing it first. The harness observes the preload promises and fails if a required one fails to load. After one timed cycle, it returns to the starting tab and repeats the same switches with a warm browser cache.

CDP traces time the click capture, destination `onBeforeNavigate`, `onLoad`, `onRendered` and the task scheduled on the next animation frame. That task is the first-paint proxy used for the total. Every sample included a Chromium Paint event between destination commit and the end mark. The trace separately counts main-thread style, layout and paint events between click and that task. It does not time the display hardware or GPU. The commit interval includes React render, synchronous effects and forced browser layout in that interval. Before router includes the frame that lights a root tab or the work of inserting the hidden history parents. Style, layout, paint and geometry are work within the elapsed intervals, so adding them to the total would double count. Per-column medians can come from different taps. The first-paint element counts and the 250 ms sample show how much work the staging variants moved to a later frame. The browser was Chromium 159.0.8154.6 on a shared lab host. The trace overhead, fixture, and pauses between taps differ from the earlier spike, so use the paired comparisons within this run.

## Browser support

Safari 18 and iOS 18 WebKit added `content-visibility: auto`. That applies to WKWebView on the device's iOS release. Android System WebView inherits Chromium support from its installed WebView package. Chromium 85 added `content-visibility` and 95 added the logical `contain-intrinsic-block-size` property used here. The checked-in feature query requires both properties, including the `auto <length>` value. Partial and unsupported engines use the ordinary layout. The measurement bundle queried only `content-visibility`. Chromium 159 supports both declarations, so the final guard leaves the measured case unchanged. [WebKit Safari 18 release notes](https://webkit.org/blog/15865/webkit-features-in-safari-18-0/) · [Browser data for content visibility](https://github.com/mdn/browser-compat-data/blob/main/css/properties/content-visibility.json) · [Browser data for intrinsic block size](https://github.com/mdn/browser-compat-data/blob/main/css/properties/contain-intrinsic-block-size.json) · [Android WebView documentation](https://developer.android.com/develop/ui/views/layout/webapps/managing-webview)

The CSS spec makes skipped `auto` content available to find-in-page, keyboard navigation and accessibility. An accessibility snapshot is the browser-side check here. VoiceOver, TalkBack and the headed find UI need device checks. Styling and layout can change as a skipped subtree becomes relevant, so the scroll position and the visible item both matter when checking native tab restoration. [CSS Containment Level 2](https://drafts.csswg.org/css-contain-2/#valdef-content-visibility-auto) · [Chromium content-visibility guidance](https://web.dev/articles/content-visibility)

## Scroll, search and accessibility

The 76-row datasheet list was 5,324 px tall with either setting throughout the measured scroll. Find reached the last row, then a real wheel gesture moved the page back to 2,480 px. Leaving and reopening the tab restored the same row at 2,480 px, both after the first frames and after the last restoration retry. The phone header stayed at 0 px. In pilot and measured runs, Rosters restored the same roster at 1,199 px and a 3,051 px page height. Its selection toolbar stuck 54 px from the top in both variants.

For a real hash inside a contained datasheet section, `#points` reached 44 px from the top on direct load and on client navigation with both settings. The full run's `window.find` call found and revealed the last datasheet link with both settings. A CSS pilot call returned a match without moving the viewport. The browser's headed find UI and native find still need a separate check.

The flat datasheet rows happened to fit the intrinsic estimate. Detachments with wrapping tags, Home's unequal sections, text-size changes, and later-loading content can shift the scroll anchor if measured heights differ from the placeholders. On a route remount, `auto` starts with the estimate again. Repeat deep-restore checks with different text sizes, wrapped rows, and through quick consecutive taps. Keep sticky controls outside the contained rows. The sticky test covered a real control beside those rows. The geometry shortcut assumes a newly mounted rail is at its leading edge. Keep its update observer and test opening a non-leading page tab from a remembered link.

The full Chromium accessibility snapshot exposed the last datasheet link in the baseline. With containment it omitted the link while the row was skipped. A second probe enabled accessibility before loading the page and reproduced the omission. Find revealed the row and its link reappeared in the accessibility tree. Programmatic focus also reached the link. This is a blocker for applying the CSS to interactive reference rows until the browser and assistive-technology behavior is understood. The staged variant also postpones access to deferred rows until its second commit. Preserve the controls and links already visible in the first viewport, and bypass staging when restoring a nonzero scroll position or opening a deep anchor. The roster staging guard checks the inner scroller as well as window scroll. The restoration probes here covered window scroll on Rosters and the datasheet list. The covered iOS replay renders parents that can replace the tab memory before the destination mounts, so a shipping version should carry the scroll target held by the tap through that replay.

## Reproduce

Install dependencies with `hedge heavy -- pnpm install --frozen-lockfile`. Have a verified catalogue for the branch's `catalogue.json`, and the repository's Playwright Chromium installed. Pick a fresh label and two free ports. The runner routes a cache miss's production build through `hedge heavy`.

```bash
systemd-run --user --scope --unit=praetorium-tab-render-47211 --slice=app.slice --collect \
  bash -c 'exec perf/stack.sh research-47211 47211 47212'
```

From another shell, wait for the control port's `/ready`. Get the listener PID with `ss -ltnp 'sport = :47211'` and check its `/proc/<pid>/cwd` points to this worktree.

```bash
PLAYWRIGHT_PORT=47211 PLAYWRIGHT_READY_PORT=47212 \
  PLAYWRIGHT_DATA_ROOT=/tmp/praetorium-e2e-tab-render-research-47211 \
  node node_modules/@playwright/test/cli.js test -c perf/playwright.config.ts

node --import tsx perf/summarize.mts perf/results/tab-render.json
systemctl --user stop praetorium-tab-render-47211.scope
```

`PERF_ROUNDS`, `PERF_VARIANTS`, and `PERF_RESULTS` select the rounds, switches, and output directory for a smaller pilot. `PERF_A11Y_ONLY=1` runs the focused accessibility and find probe. The committed data contains only stage timings, counts, and browser behavior from the synthetic stack. The production build and both Playwright probes passed. Repository test suites, lint, and typechecks were skipped for this spike.

## Timings by screen

Each pair is **first / warm**. Geometry is time inside the marked PageTabs operation. The last column counts representative elements for the screen from first paint to the 250 ms read. [Per-tap timings](results/tab-render.json) · [Focused accessibility probe](results/accessibility.json)

### Home

| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 437 / 249 | 29 / 22 | 47 / 46 | 152 / 69 | 207 / 117 | 44 / 34 | 90 / 45 | 20 / 31 | 0 / 0 | 7 → 7 / 7 → 7 |
| css | 387 / 236 | 28 / 21 | 45 / 44 | 139 / 64 | 179 / 101 | 43 / 40 | 69 / 32 | 17 / 23 | 0 / 0 | 7 → 7 / 7 → 7 |
| stage | 298 / 156 | 30 / 20 | 53 / 46 | 90 / 37 | 100 / 51 | 25 / 24 | 46 / 16 | 8 / 12 | 0 / 0 | 0 → 7 / 0 → 7 |
| geometry | 441 / 259 | 29 / 20 | 46 / 45 | 144 / 66 | 220 / 135 | 45 / 36 | 91 / 49 | 22 / 30 | 0 / 0 | 7 → 7 / 7 → 7 |
| all | 265 / 155 | 29 / 20 | 46 / 48 | 88 / 33 | 98 / 54 | 25 / 27 | 42 / 14 | 8 / 12 | 0 / 0 | 0 → 7 / 0 → 7 |

### Rosters

| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 332 / 265 | 27 / 28 | 40 / 47 | 191 / 116 | 68 / 78 | 72 / 62 | 11 / 10 | 11 / 18 | 50 / 39 | 0 → 20 / 6 → 20 |
| css | 309 / 269 | 24 / 23 | 39 / 45 | 186 / 104 | 65 / 99 | 75 / 55 | 10 / 11 | 9 / 17 | 52 / 26 | 0 → 20 / 6 → 20 |
| stage | 314 / 266 | 28 / 22 | 39 / 45 | 188 / 117 | 64 / 79 | 77 / 57 | 9 / 9 | 11 / 16 | 53 / 38 | 0 → 20 / 6 → 20 |
| geometry | 269 / 251 | 23 / 28 | 39 / 44 | 128 / 80 | 78 / 101 | 45 / 43 | 10 / 8 | 9 / 16 | 0 / 0 | 0 → 20 / 6 → 20 |
| all | 280 / 249 | 26 / 25 | 42 / 47 | 132 / 80 | 76 / 104 | 41 / 41 | 9 / 10 | 8 / 16 | 0 / 0 | 0 → 20 / 6 → 20 |

### Battles

| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 244 / 215 | 27 / 26 | 13 / 35 | 159 / 116 | 41 / 42 | 28 / 47 | 35 / 33 | 18 / 19 | 50 / 40 | 6 → 20 / 6 → 20 |
| css | 242 / 222 | 26 / 27 | 12 / 31 | 132 / 101 | 69 / 66 | 30 / 48 | 38 / 33 | 22 / 24 | 31 / 24 | 6 → 20 / 6 → 20 |
| stage | 244 / 214 | 27 / 27 | 12 / 31 | 159 / 117 | 48 / 40 | 28 / 45 | 35 / 33 | 21 / 20 | 48 / 41 | 6 → 20 / 6 → 20 |
| geometry | 219 / 211 | 26 / 26 | 12 / 32 | 101 / 76 | 81 / 86 | 22 / 44 | 33 / 32 | 19 / 19 | 0 / 0 | 6 → 20 / 6 → 20 |
| all | 223 / 243 | 26 / 29 | 11 / 34 | 101 / 81 | 85 / 88 | 23 / 40 | 38 / 36 | 23 / 24 | 0 / 0 | 6 → 20 / 6 → 20 |

### Factions

| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 404 / 262 | 24 / 43 | 10 / 25 | 77 / 73 | 292 / 83 | 62 / 47 | 25 / 11 | 33 / 25 | 0 / 0 | 36 → 36 / 36 → 36 |
| css | 350 / 245 | 24 / 32 | 10 / 19 | 73 / 88 | 237 / 97 | 59 / 46 | 20 / 10 | 30 / 20 | 0 / 0 | 36 → 36 / 36 → 36 |
| stage | 171 / 196 | 25 / 47 | 10 / 25 | 47 / 37 | 92 / 55 | 30 / 42 | 7 / 4 | 9 / 12 | 0 / 0 | 9 → 36 / 9 → 36 |
| geometry | 388 / 287 | 22 / 66 | 11 / 24 | 75 / 73 | 273 / 87 | 60 / 57 | 20 / 9 | 33 / 31 | 0 / 0 | 36 → 36 / 36 → 36 |
| all | 181 / 138 | 25 / 30 | 11 / 24 | 43 / 36 | 97 / 51 | 29 / 34 | 9 / 7 | 8 / 10 | 0 / 0 | 9 → 36 / 9 → 36 |

### More

| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 298 / 174 | 91 / 63 | 71 / 37 | 60 / 24 | 77 / 58 | 33 / 28 | 11 / 6 | 15 / 9 | 0 / 0 | 17 → 17 / 17 → 17 |
| css | 263 / 175 | 68 / 34 | 72 / 37 | 44 / 24 | 75 / 64 | 27 / 29 | 11 / 6 | 10 / 10 | 0 / 0 | 17 → 17 / 17 → 17 |
| stage | 284 / 189 | 74 / 28 | 81 / 37 | 57 / 23 | 79 / 79 | 34 / 23 | 12 / 7 | 16 / 10 | 0 / 0 | 17 → 17 / 17 → 17 |
| geometry | 248 / 164 | 51 / 34 | 62 / 37 | 53 / 24 | 81 / 46 | 31 / 27 | 12 / 6 | 14 / 11 | 0 / 0 | 17 → 17 / 17 → 17 |
| all | 269 / 154 | 57 / 24 | 82 / 34 | 61 / 22 | 71 / 58 | 27 / 25 | 11 / 6 | 10 / 7 | 0 / 0 | 17 → 17 / 17 → 17 |

### Saved roster

| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 591 / 348 | 18 / 10 | 13 / 11 | 415 / 238 | 133 / 91 | 60 / 63 | 41 / 23 | 19 / 17 | 0 / 0 | 19 → 19 / 19 → 19 |
| css | 644 / 375 | 18 / 10 | 12 / 11 | 446 / 250 | 145 / 104 | 59 / 65 | 42 / 24 | 18 / 19 | 0 / 0 | 19 → 19 / 19 → 19 |
| stage | 510 / 307 | 15 / 11 | 9 / 11 | 343 / 167 | 144 / 118 | 40 / 40 | 30 / 14 | 11 / 13 | 0 / 0 | 6 → 19 / 6 → 19 |
| geometry | 629 / 429 | 15 / 12 | 10 / 12 | 449 / 261 | 162 / 120 | 59 / 65 | 39 / 23 | 16 / 23 | 0 / 0 | 19 → 19 / 19 → 19 |
| all | 555 / 273 | 17 / 10 | 11 / 11 | 360 / 172 | 165 / 78 | 39 / 38 | 31 / 14 | 10 / 11 | 0 / 0 | 6 → 19 / 6 → 19 |

### Battle detail

| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 804 / 438 | 174 / 30 | 91 / 68 | 310 / 167 | 205 / 190 | 122 / 120 | 45 / 27 | 13 / 13 | 0 / 0 | 9 → 10 / 10 → 10 |
| css | 887 / 434 | 181 / 31 | 98 / 68 | 356 / 154 | 217 / 181 | 129 / 114 | 45 / 28 | 14 / 13 | 1 / 0 | 9 → 10 / 10 → 10 |
| stage | 796 / 449 | 166 / 30 | 89 / 78 | 321 / 161 | 186 / 187 | 123 / 117 | 44 / 26 | 10 / 13 | 0 / 0 | 9 → 10 / 10 → 10 |
| geometry | 835 / 447 | 187 / 33 | 117 / 69 | 313 / 159 | 213 / 172 | 124 / 122 | 45 / 26 | 13 / 13 | 0 / 0 | 9 → 10 / 10 → 10 |
| all | 854 / 411 | 187 / 31 | 106 / 68 | 313 / 154 | 228 / 157 | 131 / 112 | 44 / 26 | 11 / 13 | 0 / 0 | 9 → 10 / 10 → 10 |

### Faction detail

| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 272 / 256 | 42 / 32 | 9 / 9 | 134 / 134 | 83 / 66 | 42 / 48 | 14 / 26 | 10 / 18 | 0 / 0 | 15 → 15 / 15 → 15 |
| css | 243 / 289 | 38 / 36 | 9 / 9 | 113 / 117 | 59 / 125 | 38 / 55 | 14 / 17 | 10 / 15 | 0 / 0 | 15 → 15 / 15 → 15 |
| stage | 221 / 209 | 42 / 33 | 10 / 10 | 107 / 77 | 47 / 66 | 39 / 40 | 11 / 7 | 6 / 12 | 0 / 0 | 6 → 15 / 6 → 15 |
| geometry | 235 / 239 | 43 / 34 | 9 / 9 | 132 / 132 | 38 / 69 | 43 / 45 | 14 / 26 | 10 / 16 | 0 / 0 | 15 → 15 / 15 → 15 |
| all | 206 / 202 | 43 / 39 | 10 / 9 | 99 / 69 | 44 / 86 | 37 / 38 | 11 / 7 | 7 / 9 | 0 / 0 | 6 → 15 / 6 → 15 |

### Datasheet list

| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 458 / 299 | 74 / 49 | 16 / 10 | 312 / 175 | 60 / 77 | 59 / 58 | 29 / 23 | 19 / 20 | 0 / 0 | 76 → 76 / 76 → 76 |
| css | 406 / 276 | 75 / 40 | 14 / 10 | 240 / 140 | 66 / 84 | 43 / 42 | 19 / 13 | 12 / 13 | 0 / 0 | 76 → 76 / 76 → 76 |
| stage | 435 / 316 | 75 / 42 | 15 / 11 | 280 / 184 | 65 / 76 | 56 / 61 | 29 / 23 | 18 / 20 | 0 / 0 | 76 → 76 / 76 → 76 |
| geometry | 438 / 307 | 74 / 40 | 16 / 10 | 275 / 182 | 59 / 77 | 61 / 62 | 29 / 23 | 20 / 21 | 0 / 0 | 76 → 76 / 76 → 76 |
| all | 464 / 285 | 106 / 43 | 15 / 11 | 277 / 149 | 74 / 87 | 40 / 42 | 20 / 13 | 13 / 14 | 0 / 0 | 76 → 76 / 76 → 76 |

### Datasheet detail

| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 321 / 277 | 74 / 46 | 17 / 11 | 127 / 80 | 105 / 131 | 35 / 30 | 24 / 26 | 12 / 21 | 0 / 0 | 9 → 9 / 11 → 11 |
| css | 323 / 241 | 73 / 43 | 16 / 11 | 124 / 74 | 105 / 105 | 31 / 30 | 23 / 17 | 12 / 15 | 0 / 0 | 9 → 9 / 11 → 11 |
| stage | 317 / 248 | 74 / 43 | 16 / 10 | 124 / 77 | 101 / 118 | 35 / 28 | 24 / 25 | 12 / 19 | 0 / 0 | 9 → 9 / 11 → 11 |
| geometry | 313 / 242 | 73 / 42 | 17 / 10 | 121 / 75 | 100 / 115 | 33 / 29 | 22 / 25 | 10 / 19 | 0 / 0 | 9 → 9 / 11 → 11 |
| all | 340 / 254 | 85 / 46 | 17 / 11 | 122 / 74 | 114 / 109 | 38 / 32 | 26 / 16 | 11 / 17 | 0 / 0 | 9 → 9 / 11 → 11 |
