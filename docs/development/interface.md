# Interface

[DESIGN.md](../../DESIGN.md) owns visual tokens and colour meaning.

## Voice and copy

- Copy names the player's task and outcome, never implementation terms. Player docs describe how Praetorium works and where its checks stop, not play advice.
- What's new and the docs read as plain statements a person would make. No questions put to the reader ("Deleted a unit by mistake?"), no colon that sets up a reveal, no promise of a feeling or result ("so you never forget"), and no line built like the one above it.
- Player docs are for a player mid-task on a phone. A section opens with what they get, then the steps, and stays under about 80 words, with a picture where one replaces a sentence. Leave out what the screen already says, exceptions few players meet and how things work inside. When a change needs a new sentence, cut one, and add no sentence for a change the screen explains itself.
- Marketing keeps licensing and attribution and makes no unsupported competitor comparisons.
- Wherever both AI assistants appear, ChatGPT comes before Claude, in copy, buttons and lists, since more players recognise it.

## Changing a screen

Before you design:

- Name the screen the request means and what opens it today. Leave every screen the request doesn't need as it is.
- List what the screen does now and check which parts are used. Offer removing parts beside the layout options, and say so when an option drops an action, a fact or a way to sort.
- Find every screen that draws the shared piece you change:

| Shared piece                 | Also drawn by                                                                                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DatasheetProfiles.tsx`      | faction datasheets, the builder's loadout and custom units, Combat Patrol datasheets, the simulator's defences, weapons and unit cards, and a battle's loadout (`ArmyLoadout`)   |
| `UnitCard.tsx`               | builder cards, Combat Patrol, saved loadouts, **Plan reserves** and a battle's roster; **Show as list** draws its own row (`RosterListRow`) and passes each menu action itself   |
| `RosterSummary.tsx`          | the library, Discover, tournament lists, profiles, lent rosters, and the roster pickers of a battle and a hidden-list game; Home's cards take its title, frame and problem words |
| `BattleCard.tsx`             | Battles, Home, the welcome page, player profiles and a faction's page, all through `BattleShelf`; friends and groups draw `BattleRow`                                            |
| `TerrainLayoutDialogContent` | mission pages, a battle's setup and map, and a hidden-list game's table; the deployment planner shares only its zoom (`BoardZoom`)                                               |
| `Stepper.tsx`                | the builder, battle scoring and setup, and the simulator                                                                                                                         |
| `HeaderArt.tsx`              | every `PageHeader`, Home, the welcome page, the leaderboard and the roster header                                                                                                |

The first mock-ups:

- Show the cases that decide the design on a phone and a computer: one model and several, an empty, partly filled and full account, first use, long names, and both allies' armies where a side has two.
- Show a changed part beside its neighbours, and a changed control before and after its press, open and folded. A control that both creates and manages is shown with nothing made yet.
- Draw only what the server's reads hold, and mark anything made up. Vary one thing at a time, such as a colour or a shape, and keep every option the reader is choosing between on one sheet.

Before it ships:

- Open every step, not only the changed one, at 1440x900, 768x1024, 390x844, 360x640 and 844x390. Judge the empty space, cut-off text and how far a control stands from its label. Give a reason for anything a phone hides that a computer shows.
- Combine the states that stack controls, such as picked, enlarged and zoomed, and check that none covers the way out.
- Leave out nothing a player could do before without naming it in the pull request.
- Take a control's accessible name from its visible words. When a label, role or heading changes, search `e2e/`, `scripts/capture*.ts` and `e2e/native-*.yaml` for the old one: CI never runs the native journeys.

A navigation change also checks the page the app opens on, the tabs, **More**, the logo, Back from each screen (`nativeNavigation`), a tab left and reopened (`nativeTabs`), landing after sign-in, sign-out and deleting an account, old links and those in notices, opening offline, and a way in to anything moved: from Home, from search and from **New battle**. Measure the tabs signed in, at 320px and the largest text size.

## Layout

- From 860px the navigation is a rail beside the page, so nothing sits above it; below that a fixed header sits on top, and sticky bars clear it with `--app-header`. Check rail changes at text sizes up to 200%.
- The rail is automatic until a fold or open differs from what the page shows by default: folded on a roster, open elsewhere, `/rosters/new` included. The roster workspace's `roster-split` and `roster-wide` breakpoints count on the folded width; change them together.
- At most six tabs; the rest go in More. Home (`/`) is in none: the site and the app open on it, and the logo leads back.
- Filters, tabs, sort, and search live in the URL, which names a faction, Detachment or unit by its slug, never an ID (`armyAddressing`, `unitAddressing`), and still reads the IDs older links hold; search replaces history rather than pushing per keystroke. A list route's `loaderDeps` name its tab, never its filters, and its loader reads filters from `location.search`: a dependency on a filter makes every change a new blocking match that the route's pending screen replaces.
- A filter, sort, or search change navigates with `resetScroll: false`. `router.invalidate()` always scrolls to the top, so a choice kept in a cookie is read back in the browser rather than by invalidating the route.
- `FilterBar` is the one filter control for battle and roster lists. A list whose rows are only partly in the browser filters on the server, or a filter would judge only the loaded pages. Excluded values use the struck line form.
- A list says which of these it has: still loading, a failed read, only this device's unsent work, or nothing at all. Only the last shows the empty state and its first step. An empty answer from the server isn't one while the device may hold unsynced rosters.
- A figure from one page or a capped window of battles never reads as a total: show 0 or "none yet" only once the whole feed is read, as `PlayedWith` does.
- Every scroller fades its cut edge with a ref from `src/client/scrollEdges.ts`; `DialogBody`, `ScrollArea`, `ComboboxList` and the menus bring their own. Where something sticks to the top or the side, fade only the far edge (`fade="foot"` on `DialogBody`). A fade takes everything inside with it, so pin nothing over a faded edge from within.

## Components

- Use `PageHeader`/`PageContent` from `Page.tsx` and the `src/styles.css` utilities.
- The roster's **Edit** bar (`RosterSetupBar`) and **Read** bar (`RosterReadBar`) draw the same facts in the same boxes, so switching modes moves nothing; change them together.
- Style generated `src/components/ui` through `data-slot` selectors and wrappers.
- Take dialogs, alert dialogs and drawers from `src/client/components`, never `components/ui`: each open one holds a history entry of its own (`src/client/dialogHistory.tsx`), so Back and a phone's back swipe close the one on top. A page opened from a dialog takes that entry over, so Back from it goes to the page beneath. What an open one writes to the address or state carries to the page beneath, so open one the address names with `replace`; one its page already holds in history takes `history={false}`; and a page stepping back itself uses `usePageHistory`, never `router.history.back()`.
- Size dialogs with `Dialog.tsx` sizes, never width or height classes; use `ConfirmDialog` for consequential actions.
- Keep labels inside elements, never bare text nodes, which browser translation replaces.
- Load a dialog few visits open through `lazyDialog`: it opens while its code downloads and closes with a message when that fails. A bare lazy import takes the page down with it.
- A wrapper that comes and goes with optional content rebuilds what it holds and drops keyboard focus, so keep the element and leave it empty (`Stepper.tsx`).
- Moving a toast restarts its countdown, so messages on screen stay where they appeared (`Messages.tsx`).
- A board or scroller that takes a drag refuses `touchstart` itself, as `BoardZoom.tsx` does: `touch-action` doesn't stop an iPhone's swipe back from the screen's edge.
- A request that opens or restores something stays valid only for the board, plan or unit it was made for. Closing a sheet or crossing a breakpoint isn't a change of either, and a late answer never replaces an edit made since.
- What a history entry must keep when its tab reopens is named in `KEPT_STATE` (`nativeTabs.ts`); anything else is dropped.
- Never leave a query pending in the SSR cache; it holds the streamed document and hydration open.
- A route loader that starts a read without awaiting it lets the answer beat hydration: draw it only once `useScreenHydrated` says so. A read the shell makes on every page goes in `NavigationReads`, for the same reason.
- A time drawn on the server comes from the loader, then from `useMinuteClock` or `useNow` once hydrated, so nothing stays current on a page left open.
- An optional section's read fails alone: catch it in the loader and leave it to the browser, as `loadHome` does.
- Read router state through a `select` that returns only what the component draws. A whole location or match redraws it on every pane, hash, and filter change, and the shell or a workspace redrawn that way is what makes a tap slow on a phone.
- Scroll-restoration tests use real input such as a wheel gesture; `window.scrollTo` races the restoration retries.

## Data shown to readers

- A battle's setup requires nothing, so its screens say what is missing and never hold the player back for it. Before the first turn one list holds every part in the order the table fills it in, at every width, and a phone shows no tabs; from `lg` the side cards stand beside it with what is already in and choose nothing, so there is one place to act. A part never moves: one that is in shows its answer where it stands, the next is open with its choices and the only green button until nothing is left, and the rest are their names, listed from the start with nothing to press while they wait on an army. What the battle plays by (format, pack, size, clock, group) is folded under the list behind a line that says how it is set, with a battle size the armies can't make said on that line. The side cards keep their Stratagems heading and leave out the Stratagems until the first turn. No part ticks itself off: it is done by the player's own choice, or by their press on its box or **Done**. Missions, reserves, deployment and pre-battle moves are parts of the list for the whole table, never behind one army, and nothing in the battle ends them, so either player ticks them off for both (`set-setup-checked` with `tick`), and a phone switches sides inside each with the battle page's own tabs. An army that is in is one line to press, and everything else about it, battle ready included, is behind that press (`ArmyDetails`). Every dialog setup opens is held in the page's history (`useHistoryDialog('battle-setup')`), so a phone's Back closes it; a datasheet opened over one takes an entry of its own (`useDialogOverHistoryDialog`). A setup dialog is a `fit` sheet unless what it holds can outgrow the screen, one that covers both sides shows a phone one at a time behind `SideSwitch`, and pressing a battlefield's map chooses it while the button in its corner enlarges it. Reserves lists units by where they start, as **Plan reserves** does, and the two share their headings, loads and embark controls (`StartParts`, `BoardAction`, `CarryAction`). Deployment lists each army's units still to place and then the placed ones, and says whose turn it is from the ticks (`placesNext`); its **Done** only closes it while a unit is still to go down.
- Frozen battle and sealed event snapshots show their recorded cards, totals, and version, never today's legality or warnings.
- Help during a battle goes in the side panels as short lines under the stratagems, never in a dialog, tab or page of its own, and names only what changes a roll or needs an action now. Try it with two real armies, since the sample battle hides the noise.
- Site search, a faction's datasheets and the roster picker share how they match but load their own fields. Check a change to what search finds in all three, online and from the device's download.
- A rule shows its VS Data summary through `RuleText`, never the source's wording; a rule without a summary shows its name and structured values, with no placeholder.
- A copy names its source only while the reader may still open it (`rosterAccess`).
- Link previews use the signed-out view and ignore the session; inaccessible images return `404` with `no-store`. Battles expose only the spectator view.
- A change to a preview card's look, the faction colours included, raises `PREVIEW_VERSION`. Satori and resvg draw masks and rotation differently from a browser, so check the rendered image of a tilted phone and of a two-player battle.

## Saved application data

`src/client/offline` owns downloads; `src/contracts/appSnapshot.ts` owns which queries may be saved.

- Saved responses never authenticate requests, and session tokens never reach the browser.
- Clear saved screens on sign-out or account change in every tab. Cross-tab account notices refresh the session; never set a temporary signed-out identity, which loops between tabs.
- What fills a screen's queries from this device, such as the saved screens, the downloaded reference and unsynced work, waits for the screen to hydrate (`AfterScreenHydrates` or `useScreenHydrated`, in `ScreenHydration.tsx`). The shell hydrates before the screen, so anything restored from a shell effect lands in between, and drawing it then mismatches the server's page, which React redraws, dropping any press on it. A browser test fails when a page it opens is redrawn that way (`e2e/test.ts`).
- Restore cached references only into missing queries, never over a newer response. The device's saved documents outrank saved screens: restore skips a roster older than the device's copy and takes account reads from the device.
- The download is published in parts (`src/contracts/offlineReference.ts`) and stored compressed as published. A page decodes only the parts it reads and keeps a few, never every faction or rules version; battles read the rules part, never catalogues. The build fails on a part above its size limit, since a device refuses to decode one, so raising a limit strands every release already on devices. A query too big for one part is split into numbered slices a page joins (`isSlicedQuery`), and a release from before the split asks the service for it instead. A rules version with no BSData tree travels as VS Data alone, in format version 2: a release from before refuses it and asks the service for its lists, as it would build no Detachments for a book the rules version names as its own.
- Unsynced work is partitioned by owner; sign-out asks to sync, export, or discard it.
- Saved answers, downloads, open tabs and installed apps outlive a release. A field added to an answer is optional where it is read and has a default there, and what a release stops using stays in the download until older apps are gone (`src/client/offline/download.ts`).
- Work that saves itself (`planAutosave.ts`, `useRosterAutosave`) sends only a player's edit, never what it read or reopened. Check a slow and a failed first read, a save that fails after the player has left the page, reconnecting, signing out, and closing the tab.
- On the device's engine a saved setup comes back through the autosave's `reload` before the save returns, so builder state kept across a reload matches `pendingSetupKey` (`ListBuilder.tsx`). Only a renamed list shows it.

The logo is `public/logo.svg` and is drawn again in `LogoMark.tsx`, `public/favicon.svg`, `public/email-logo.png` (browser notices), `mobile/assets`, `plugin/.claude-plugin/icon.png` and the docs and README pictures; the sign-in page, link previews, the store artwork and the offline download read the file itself. Pages take the logo and the tab icon from `src/client/brand.ts`, whose addresses change with the files; write neither path by hand, since `/logo.svg` and `/favicon.svg` stay cached for a day.

Retake a docs picture with `scripts/captureDocs.ts` against `just dev` where it has the frame, at phone width so its words can be read there, and the others with `DOCS_SCREENSHOTS=1` and `e2e/docs-screenshots.*.spec.ts` after changing the screens a doc shows. What's new pictures come from `scripts/captureStories.ts` and keep showing the feature as it shipped.
