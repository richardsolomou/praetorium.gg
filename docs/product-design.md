# Product design

## Privacy contract

Publication is named sharing; there is no anonymous archive of private game statistics. The [privacy policy](../src/client/features/legal/PrivacyPolicy.tsx) and the publish and delete controls state these boundaries before acting.

- Battles (screen, replay, feed, metadata) and profiles are public. Spectators read a battle but get no controls to change it.
- Rosters start public. Sharing a private roster makes it unlisted; private revokes every shared read.
- Discover shows public saved rosters, frozen armies from finished public non-practice battles, and lists from external tournaments. It drops saved rosters on the next read after a privacy change or deletion.
- Discover shows 14 days of opens and completed copies and imports. Each account counts once per action and list, a first-party cookie lets each signed-out browser count once per list it opens, and a keyed hash of the network address counts a signed-out copy once per list, so a discarded cookie cannot add copies. Trending halves the weight of copies and imports every three days and uses opens to break ties. The server keeps keyed hashes to deduplicate activity and removes account activity on deletion. Ranking records stay in Praetorium.
- Lent rosters go to chosen friends, read-only, without notes or preparation; revoking, unfriending, or deletion ends the loan.
- Seated players read each other's battle rosters without personal reminders.
- Where a roster starts its units (embarked, deep strike or strategic reserves) is its owner's alone, on every read, fingerprint and export, until they show it (`startingPlanShown`), which shows it to whoever may open the roster and adds it to exports. No simulator link holds it, and a sealed list prints without it. A sealed list's plan is read by its player and the allies who may read the list before the reveal, never by anyone else, whatever the switch says. A battle gives an unused plan to the army's own player alone or, where one player plays both sides, to the player who brought their own roster for the other side. A borrowed roster takes no plan into a battle or an event, whoever its owner shows it to. A battle says nothing of one that didn't fit; once used, where the units stand is public as any placement is. That a roster was edited shows in its updated time.
- A player may replace their sealed list's plan after the reveal for as long as they play on in the event. Each battle keeps the plan it started with. The frozen list and the saved roster stay as they are.
- Saved loadouts, ability alerts, unit notes, and deployment plans are owner-only: never in exports, exchange codes, discovery, or copies. A deployment plan opens only while its player can open its roster, and goes when the roster is deleted.
- Frozen battle armies and sealed tournament and group rosters are never rewritten by saved edits, privacy changes, or deletion. Sealed rosters are visible to assigned allies before reveal and event readers after.
- A reveal never publishes; an entrant may publish the original roster, never a copy.
- An imported battle seats a player as their account only once they proved the source account is theirs; until then they are a guest.
- Every seat a player creates belongs to an account. Guest seats exist only on imported battles and on battles created before that, and no device signs in to one.
- A reported collection photo is visible only to its owner and administrators until reviewed.
- Account deletion removes rosters, loadouts, deployment plans, ability alerts, notifications, the calendar link, friendships, linked accounts on other trackers, entries, group memberships, owned tournaments and owned groups with their games, and every battle played, but not the saved-pick translations below, which hold no personal data. Tournament, hidden-list game and group deletion keep battles.
- Frozen saved-pick translations (`src/server/savedPicks.ts`) are a server-only cache of how a stored pick reads by VS Data IDs, keyed by the pick's content. They hold no personal data (no owner, list, battle or event, no counts): a deduplicated mapping from pick content to VS Data IDs, not an archive of private game statistics. They are read only to attach to a pick the reader is already served, never for a key a request names, and outlive deletion. They attach only to roster, loadout and sealed-entry records saved before the backup they were made from captured the database (the pin's `copiedAt`) and unchanged since, never to battle reads, and a sealed entry is checked for reveal on every read.
- A support reply email to a signed-in player whose conversation PostHog verified as theirs carries the team's replies and the message they answer. Mail sent to a conversation's reply address is read only to add the sender's answer to their own conversation; Praetorium keeps it nowhere else, and Cloudflare keeps a delivery record of its sender, recipient, subject and result for about a month.
- Revocable player-content images are `no-store`. Screenshots with roster or battle data stay out of Git.

Authorities: [`rosterAccess`](../src/server/services/rosterService.ts), [`rosterDiscovery.ts`](../src/core/rosterDiscovery.ts), [`PraetoriumService`](../src/server/service.ts) with its watch rule [`mayWatch`](../src/server/services/battleHistory.ts), [`sealedEvent.ts`](../src/core/sealedEvent.ts), and deletion in [`deleteUserData`](../src/server/product/procedures/core.ts).

## Compatibility contract

[What stays the same when things change](../src/client/features/docs/content/when-things-change.md) is the player-facing promise. A change that would break one of these needs its migration in the same release:

- Saved rosters: selections move only through `catalogue/roster-migrations.json` or `catalogue/retired-ids.json`, each with a reason, checked by the [roster audit](development/catalogue-data.md#roster-migration), and both frozen since VS Data replaced BSData; one with no replacement stays and turns illegal.
- Public paths: a moved or removed route keeps its old path as a redirect route, like `src/routes/clubs.$.tsx`, to the closest page that exists; a docs slug leaving `PRODUCT_DOCS` goes in `MOVED` in `src/routes/docs.$docId.tsx`.
- Exchange codes: a new format adds its number to `ROSTER_EXCHANGE_VERSIONS` in `src/core/rosterExchange.ts` and keeps reading every older one.
- MCP tools and arguments change additively; `src/server/mcpSurface.json` lists the published ones (refresh it with `WRITE_MCP_SURFACE=1` on the `referenceMcp` test after adding one), and removing one needs a changeset announcing it a month ahead.

Free to change without a migration: which upstream sources feed the catalogue and their IDs, catalogue and snapshot formats, text export layout, and anything not listed above.

### Replacing a source

When a source disappears or must stop, as BSData did in November 2026:

1. Pin a fork we control, like the `richardsolomou/*` forks in `catalogue/sources.json`, so pinned revisions stay fetchable.
2. If its data must stop being served, list it in `catalogue/revocations.json`; publishing and loading refuse any snapshot built from it, so publish the replacement snapshot first.
3. Map the old IDs onto the new source's in a bridge kept for good, as `catalogue/legacy-ids` maps BSData's onto VS Data's (the frozen `catalogue/retired-ids.json` and `catalogue/roster-migrations.json` take no new move), and run the roster audit against a production baseline until every ID a saved roster holds is mapped. Retired IDs stay resolvable, so old exchange codes, frozen battles and sealed rosters still verify.
4. Report what the new source lacks as unsupported; never fill it from the old source or from memory.
5. Stop reading the old source once its replacement serves every saved list, as the catalogue stopped pinning BSData's tree in December 2026; keep the old pin restorable for the rollback window.
