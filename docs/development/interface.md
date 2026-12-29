# Interface

[DESIGN.md](../../DESIGN.md) owns visual tokens and colour meaning.

## Voice and copy

- Copy names the player's task and outcome, never implementation terms. Player docs describe how Praetorium works and where its checks stop, not play advice.
- What's new and the docs read as plain statements a person would make. No questions put to the reader ("Deleted a unit by mistake?"), no colon that sets up a reveal, no promise of a feeling or result ("so you never forget"), and no line built like the one above it.
- Player docs are for a player mid-task on a phone. A section opens with what they get, then the steps, and stays under about 80 words, with a picture where one replaces a sentence. Leave out what the screen already says, exceptions few players meet and how things work inside. When a change needs a new sentence, cut one, and add no sentence for a change the screen explains itself.
- Marketing keeps licensing and attribution and makes no unsupported competitor comparisons.
- Wherever both AI assistants appear, ChatGPT comes before Claude, in copy, buttons and lists, since more players recognise it.

## Layout

- From 860px the navigation is a rail beside the page, so nothing sits above it; below that a fixed header sits on top, and sticky bars clear it with `--app-header`. Check rail changes at text sizes up to 200%.
- The rail is automatic until a fold or open differs from what the page shows by default: folded in the roster workspace, open elsewhere. The workspace's `roster-split` and `roster-wide` breakpoints count on the folded width; change them together.
- At most six tabs; the rest go in More. Home (`/`) is in none: the site and the app open on it, and the logo leads back.
- On phones, a screen seen before shows a frozen copy while its page draws (`frozenScreen.ts`): an inert, `aria-hidden` overlay with no `h1`, which browser tests find text in until `[data-frozen-screen]` detaches. A save outside React Query mutations and `holdingSave` must call `forgetFrozenScreens`, or the copy shows what it changed.
- Filters, tabs, sort, and search live in the URL, which names a faction, Detachment or unit by its slug, never an ID (`armyAddressing`, `unitAddressing`), and still reads the IDs older links hold; search replaces history rather than pushing per keystroke. A list route's `loaderDeps` name its tab, never its filters, and its loader reads filters from `location.search`: a dependency on a filter makes every change a new blocking match that the route's pending screen replaces.
- A filter, sort, or search change navigates with `resetScroll: false`. `router.invalidate()` always scrolls to the top, so a choice kept in a cookie is read back in the browser rather than by invalidating the route.
- `FilterBar` is the one filter control for battle and roster lists. A list whose rows are only partly in the browser filters on the server, or a filter would judge only the loaded pages. Excluded values use the struck line form.

## Components

- Use `PageHeader`/`PageContent` from `Page.tsx` and the `src/styles.css` utilities.
- The roster's **Edit** bar (`RosterSetupBar`) and **Read** bar (`RosterReadBar`) draw the same facts in the same boxes, so switching modes moves nothing; change them together.
- Style generated `src/components/ui` through `data-slot` selectors and wrappers.
- Take dialogs, alert dialogs and drawers from `src/client/components`, never `components/ui`: each open one holds a history entry of its own (`src/client/dialogHistory.tsx`), so Back and a phone's back swipe close the one on top. What an open one writes to the address or state carries to the page beneath, so open one the address names with `replace`; one its page already holds in history takes `history={false}`; and a page stepping back itself uses `usePageHistory`, never `router.history.back()`.
- Size dialogs with `Dialog.tsx` sizes, never width or height classes; use `ConfirmDialog` for consequential actions.
- Keep labels inside elements, never bare text nodes, which browser translation replaces.
- Never leave a query pending in the SSR cache; it holds the streamed document and hydration open.
- Read router state through a `select` that returns only what the component draws. A whole location or match redraws it on every pane, hash, and filter change, and the shell or a workspace redrawn that way is what makes a tap slow on a phone.
- Scroll-restoration tests use real input such as a wheel gesture; `window.scrollTo` races the restoration retries.

## Data shown to readers

- A battle's setup requires nothing, so its screens say what is missing and never hold the player back for it. Before the first turn a phone shows one checklist and no tabs; from `lg` each side's players and armies are only on that side's card, and the middle lists only what both share, so nothing shows twice. The next part to fill in is the loudest thing on the page and the only green button until nothing is left; a part that is in moves under Done, struck through and still open to change, and what the battle plays by (format, pack, size, clock, group) is a list of its own. Reserves, deployment and pre-battle moves are parts of the list for the whole table, never behind one army: nothing in the battle ends them, so either player ticks them off for both (`set-setup-checked` with `tick`), and a phone switches sides inside each with the battle page's own tabs. An army that is in is one line to press, and everything else about it, battle ready included, is behind that press (`ArmyDetails`). Every dialog setup opens is held in the page's history (`useHistoryDialog('battle-setup')`), so a phone's Back closes it; a datasheet opened over one takes an entry of its own (`useDialogOverHistoryDialog`).
- Frozen battle and sealed event snapshots show their recorded cards, totals, and version, never today's legality or warnings.
- A rule shows its VS Data summary through `RuleText`, never the source's wording; a rule without a summary shows its name and structured values, with no placeholder.
- A copy names its source only while the reader may still open it (`rosterAccess`).
- Link previews use the signed-out view and ignore the session; inaccessible images return `404` with `no-store`. Battles expose only the spectator view.

## Saved application data

`src/client/offline` owns downloads; `src/contracts/appSnapshot.ts` owns which queries may be saved.

- Saved responses never authenticate requests, and session tokens never reach the browser.
- Clear saved screens on sign-out or account change in every tab. Cross-tab account notices refresh the session; never set a temporary signed-out identity, which loops between tabs.
- What fills a screen's queries from this device, such as the saved screens, the downloaded reference and unsynced work, waits for the screen to hydrate (`AfterScreenHydrates` or `useScreenHydrated`, in `ScreenHydration.tsx`). The shell hydrates before the screen, so anything restored from a shell effect lands in between, and drawing it then mismatches the server's page, which React redraws, dropping any press on it. A browser test fails when a page it opens is redrawn that way (`e2e/test.ts`).
- Restore cached references only into missing queries, never over a newer response. The device's saved documents outrank saved screens: restore skips a roster older than the device's copy and takes account reads from the device.
- The download is published in parts (`src/contracts/offlineReference.ts`) and stored compressed as published. A page decodes only the parts it reads and keeps a few, never every faction or rules version; battles read the rules part, never catalogues. The build fails on a part above its size limit, since a device refuses to decode one, so raising a limit strands every release already on devices. A query too big for one part is split into numbered slices a page joins (`isSlicedQuery`), and a release from before the split asks the service for it instead. A rules version with no BSData tree travels as VS Data alone, in format version 2: a release from before refuses it and asks the service for its lists, as it would build no Detachments for a book the rules version names as its own.
- Unsynced work is partitioned by owner; sign-out asks to sync, export, or discard it.

Retake a docs picture with `scripts/captureDocs.ts` against `just dev` where it has the frame, at phone width so its words can be read there, and the others with `DOCS_SCREENSHOTS=1` and `e2e/docs-screenshots.*.spec.ts` after changing the screens a doc shows. What's new pictures come from `scripts/captureStories.ts` and keep showing the feature as it shipped.
