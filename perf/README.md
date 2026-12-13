# Ten times faster phone navigation: lab findings

Throwaway prototype on `tmp/tab-switch-10x`. Not for merging. The question: can a tap on the phone tab bar, and on
in-app links in general, show its destination about ten times sooner than main (one to three frames, 15–50 ms,
against 140–470 ms)?

**Short answer.** Partly. For a screen the player has already seen (a tab they return to, Back, back-swipe, or a
link back to a page they left), a frozen copy of it shows in the tap's own frame: 49–124 ms after the tap on a 4×
throttled phone profile, against 149–1093 ms on main. That is 24× on the iOS `screen-cover` return, 4–6× on the slow
cases (datasheet, saved roster, Back to long lists) and 2.3–3× on cheap tab roots. The 15–50 ms target is reached
only when nothing else is queued in that frame: the copy's own floor is 45–60 ms at 4×. A screen never seen before
has to render, and no approach here moved that floor (≈ 240–740 ms in this lab).

## Lab

- Production browser-test build (`perf/prebuild.mts`), isolated local stack (`perf/stack.sh`), seeded account with
  25 saved rosters and 20 battles (`perf/fixture.ts`).
- Chromium, 390 × 844, touch, DPR 3, CDP CPU throttle 4×.
- Time from the tap's `click` to the first frame that paints the destination (`paint`), and to the frame that paints
  the live, rendered destination (`live`). Links are pressed with a real touch held 90 ms, so `click` is 90 ms after
  `touchstart`.
- Variants switch at runtime through `localStorage['praetorium.tab-lab']`, so all three share one build:
  `main` (unchanged behaviour), `frozen`, `keep`. Variants interleave per round.
- Medians of 7 rounds (`perf/results/tab-switch.json`), pooled with rounds 1–5 of a first run whose results file was
  lost when the run hit the test timeout (`perf/results/run-a.log`; paint and live only).
- Run: `perf/stack.sh <label> <port> <ready-port>` in a systemd scope, then
  `PLAYWRIGHT_PORT=… PLAYWRIGHT_READY_PORT=… PLAYWRIGHT_DATA_ROOT=/tmp/praetorium-e2e-tab-switch-<label> PERF_ROUNDS=7 node node_modules/@playwright/test/cli.js test -c perf/playwright.config.ts`,
  then `node --import tsx perf/summarize.ts perf/results/tab-switch.json perf/results/run-a.log`.

## Approaches

### A. Frozen screens (`src/client/features/shell/frozenScreen.ts`)

When the player leaves a screen, keep a DOM copy of what is on screen: the visible part of the content plus the
header, with everything below the viewport dropped and everything above it replaced by an empty box of the same size,
so a screen of hundreds of rows copies 100–160 nodes in about 4 ms. When they come back, put the copy up in a fixed,
`inert`, `aria-hidden` overlay in the tap's own frame, then let the router render the real screen under it and remove
the copy two frames after the router has rendered.

Where it applies:

- **Tab bar**: the tab's remembered screen, through history (#3381) or through its parents, and the iOS
  `screen-cover` replay.
- **Back and back-swipe** to any screen left in the last 5 minutes (12 kept, LRU). A `popstate` listener added
  before the router's own shows the copy and holds the event one frame. In Chromium the router's listener runs first
  otherwise, and React draws a popstate update synchronously, so a later listener can't win.
- **Links to a page left at its top**: a link to the faction you just came back from. A copy of a page left part
  way down is not shown, as the link opens it at the top.

Details that matter:

- A tap on the copy is held and replayed on the live control at the same point once the copy is released (text must
  match, else it's dropped).
- Copies are dropped on any successful mutation and on sign-in or sign-out, so a copy never shows data the player
  just changed. They are keyed to the viewport size, DPR and theme.
- Screen readers: the copy is `aria-hidden` and `inert`, and the live page stays in the tree. The probe found one
  `h1` during and after the swap.

### B. Keep-alive by display toggle (`src/client/features/shell/KeepAliveOutlet.tsx`)

Each visited tab keeps its React subtree mounted in its own wrapper. Hidden tabs get `content-visibility: hidden` and
zero height, under a proxy router that freezes their matches while hidden. A tab tap reveals the kept tab's wrapper in
the tap's frame, restores its scroll and layout frame (immersive roster workspace), and only then lets the router
navigate. The router's commit is then cheap, because the kept tree's matches are already mounted.

Unlike the `<Activity>` spike, nothing re-mounts on reveal and the router runs after the paint, not before it. It
only covers tab switches. Links and Back within a tab render as on main, because each tab keeps one screen.

### C. Link-level ideas, measured or reasoned from the lab

- **Navigate on `touchstart`/`pointerdown`.** This wins at most the time the finger is down: about 100 ms for a
  normal tap, here 90 ms plus 10–40 ms of event dispatch (`fromDown` − `paint`). 61% of a list screen's area is a
  link or button (`linkArea`), so most scrolls would start on a link and navigate. Guarding against that (no movement
  within N ms) puts most of the delay back. Not worth it: at best 1.3× on forward links, and mistaps.
- **Preload on intent** already runs on `touchstart` (`defaultPreload: 'intent'`). After it, what's left on the tap is
  the router's own work (`navigate` → `load`: 80–270 ms on first visits, 80–120 ms on a revisit whose data is cached)
  and the destination's render and commit (another 100–330 ms). Rendering, not data, dominates the tap.
- **Staging every detail page** like `useLightFirstPaint` (first screen of rows, the rest after the paint) cuts only
  the render part. From the list pages that already stage (#3370), expect roughly 1.3–2× on long detail pages
  (saved roster, battle, datasheet list), not 10×.
- **Saved roster → full datasheet** opens with `target="_blank"`, a new browser page and a full document load, so
  no in-app technique applies.

## Results

Medians, ms from the tap's `click` (n = 11–12 for tabs, pooled over both runs; n = 7 for frozen links, which only the
second run measured). "Paint" is the first frame that shows the destination; "live" is the first frame of the
rendered destination.

### Tab bar

| Case | main paint | frozen paint | keep paint | best ratio | main live | frozen live | keep live |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Factions, first visit | 465 | 481 | 473 | 1.0× | 467 | 482 | 474 |
| Rosters, first visit | 276 | 279 | 279 | 1.0× | 277 | 280 | 280 |
| Battles, first visit | 241 | 246 | 219 | 1.1× | 243 | 247 | 221 |
| Home, return | 405 | 102 | 101 | 4.0× | 406 | 453 | 263 |
| Factions, return | 238 | 101 | 87 | 2.7× | 238 | 281 | 215 |
| Rosters, return | 254 | 96 | 94 | 2.7× | 255 | 335 | 240 |
| Battles, return | 220 | 96 | 67 | 3.3× | 221 | 314 | 127 |
| Datasheet, return through history | 312 | 70 | 80 | 4.5× | 312 | 344 | 280 |
| Datasheet, return through parents | 265 | 49 | 44 | 6.0× | 266 | 285 | 195 |
| Saved roster, return through history | 417 | 114 | 78 | 5.3× | 418 | 555 | 297 |
| Datasheet, iOS `screen-cover` return | 1093 | 53 | 45 | 24× | 1094 | 1171 | 1149 |

### In-page links and Back (per link type: main against the best approach)

| Link | main | best | approach | ratio |
| --- | --- | --- | --- | --- |
| Faction list → faction, first visit | 311 | 305 | none applies | 1.0× |
| Faction list → faction, visited before | 316 | 53 | frozen | 6.0× |
| Faction → datasheet list, first visit | 414 | 413 | none applies | 1.0× |
| Datasheet list → datasheet, first visit | 413 | 411 | none applies | 1.0× |
| Roster list → saved roster, first visit | 735 | 735 | none applies | 1.0× |
| Roster list → saved roster, visited before | 473 | 124 | frozen | 3.8× |
| Battle list → battle, first visit | 700 | 693 | none applies | 1.0× |
| Saved roster → full datasheet | – | – | opens a new browser page (`target="_blank"`) | – |
| Back → faction list | 149 | 58 | frozen | 2.6× |
| Back → datasheet list | 252 | 51 | frozen | 5.0× |
| Back → faction | 169 | 49 | frozen | 3.4× |
| Back → roster list | 331 | 67 | frozen | 4.9× |
| Back → battle list | 300 | 62 | frozen | 4.8× |

Back-swipe in the browser fires the same `popstate` as Back, so the frozen numbers apply to it, but WebKit and the iOS
swipe preview were not measured: this lab is Chromium only.

### Where the time goes

- **Main, any navigation**: the router's own work (`navigate` → `load`: 10–60 ms on Back and tab returns, 80–280 ms
  on links even with the data preloaded on `touchstart`) and then rendering and committing the destination, which
  lands 80–610 ms after the tap. Rendering dominates.
- **Frozen, one frame**: the tap handler (5–10 ms, plus about 5 ms to copy the page being left) and one style,
  layout and paint pass of a 100–160-node copy (20–40 ms at 4×). That is 45–60 ms when nothing else is queued. The
  tab returns that land near 100 ms have a stray task in the same frame, mostly IndexedDB callbacks from the query
  cache's persistence. The saved roster's copy is larger (≈ 75 ms in the tap handler, 56 ms of style).
- **Keep, one frame**: the tap handler and the reveal's style and layout. The live page is then 6–45% sooner than
  main, because the router commits into a tree that is already mounted.
- **The live screen comes later behind a frozen copy**: 20–140 ms later than main, because the router starts one frame
  after the tap and the copy's paint and capture cost something. The longest task after the copy paints is
  100–370 ms (the router's render). The copy hides it, but it is still time the screen can't be used.
- **First visits**: no approach moves them. The floor is the router plus the destination's first render: 220–480 ms
  on tab roots and 300–740 ms on detail pages in this lab.

## Costs and risks

| | main | frozen | keep |
| --- | --- | --- | --- |
| JS heap after visiting every tab | 24.6 MiB | 24.6 MiB (+0%) | 28.8 MiB (+17%) |
| DOM nodes | 2 560 | 3 443 (+34%, detached copies) | 5 077 (×2) |
| Elements in the document | 1 542 | 1 542 | 3 168 (×2) |
| Event listeners | 363 | 364 | 549 (+51%) |
| Capture on leaving a screen | – | ≈ 5 ms at 4× | – |

Correctness probes (once per variant; `perf/results/tab-switch.json` → `probes`):

- **Stale data after an edit elsewhere**: a roster renamed in the database while its tab was away. Every variant
  showed the old name for at least 6 s and the new one after a reload. Main's query cache does not refetch on a tab
  return either, so the copy adds no staleness. Edits on this device drop every copy (mutation cache), and so do
  sign-in and sign-out.
- **Screen readers**: one `h1` and no doubled rows in the accessibility tree during and after the swap, in all
  variants. Copies are `aria-hidden` and `inert`; kept tabs are `content-visibility: hidden`, which removes them from
  the tree.
- **Scroll**: the window scroll and the roster's unit-list scroll come back as left in all variants (500 → 500); Back
  from a reopened datasheet lands on its list with all 76 rows.
- **Tab memory** (`nativeTabs.ts`): the same remembered address in every variant.
- **Tap during the swap: inconclusive.** The probe's tap 30 ms after the tab tap produced no `click` in any variant,
  main included, so it doesn't tell them apart. The frozen copy holds a tap and replays it on the live control once
  the copy is released (checked by hand with a held CDP touch while building it). The kept tab holds a link tap
  until the tab's own navigation has landed; that hold was added last and is untested.
- **Focus**: not measured. The copy is inert, so focus stays on the tapped tab or link until the live page renders.

Risks of frozen screens:

- **A picture, not the page.** For 150–450 ms after the tap the player sees a copy that can't scroll. A tap is held
  and replayed, but a scroll gesture started on the copy is lost. Content that changes on its own (relative times,
  animations, a battle another player is updating) can jump when the live page replaces the copy. Canvas, video and
  iframes are dropped from the copy.
- **Ordering hacks.** Back only wins because a `popstate` listener added before the router's history runs first. A
  production version should own this in the history passed to `createRouter`, not rely on module load order.
- **Live page later**: see above. A player who waits for the real page waits 20–140 ms longer than on main.
- **WebKit untested**: iOS draws its own back-swipe preview, and the copy should match it, but no WebKit run was
  done.

Risks of keep-alive: hidden tabs keep their queries, subscriptions and effects running, and there are two React
trees per visited tab's frame. The proxy router that freezes a hidden tab's matches reaches into router internals
(`router.stores`) that a minor TanStack Router release can change. It only helps tab switches.

## Recommendation

**Build frozen screens; drop keep-alive and touchstart navigation.**

Frozen screens come closest to the 10× target where it can be met at all (iOS cover return 24×, Back and revisited
links 2.6–6×, tab returns 2.3–5.4×, all landing at 49–124 ms) and cost no heap. They cover tabs, Back, back-swipe and revisited links with
one mechanism. Keep-alive is equally fast on tabs and gets the live page there sooner, but it costs 17% heap and twice
the DOM, does nothing for links or Back, and depends on router internals. Touchstart navigation wins at most about
100 ms and fires on scrolls, because most of a list screen is links.

PR plan, smallest high-value slice first:

1. **Frozen Back within a tab** (≈ 250 lines and an e2e test). Capture on leaving a screen by a link, and show the
   copy on `popstate` from a history wrapper passed to `createRouter`. Drop copies on mutation and on account
   change; phone chrome only. Back and back-swipe: 150–330 → 50–70 ms.
2. **Frozen tab returns** (≈ 120 lines on top of 1). Show the remembered screen's copy in `openTab`, including the
   iOS `screen-cover` path, and release it after the router renders. Tab returns: 220–420 → 50–115 ms; iOS cover
   1.1 s → 53 ms.
3. **Frozen revisited links** (≈ 60 lines). A same-tab link to a page left at its top shows its copy. Revisits:
   320–470 → 55–125 ms.
4. **First visits, separately** (one PR per screen). Stage the first paint of long detail pages (saved roster,
   battle, datasheet list) like `useLightFirstPaint`, and trim the router's tap-time work. Expect 1.3–2×, not 10×.

Before step 1 ships: a WebKit run of Back and back-swipe on a phone, a held-scroll check (let a vertical pan on the
copy release it early instead of being lost), and a feature flag to compare navigation times in production.
