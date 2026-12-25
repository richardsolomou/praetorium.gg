Paste a list from another army builder and Praetorium rebuilds it with its own points and datasheets. You'll always see a review first, and nothing is saved until you accept it. You don't need an account.

## Import a list

1. In the other app, use its text export and copy everything from the list title down. The faction, detachment and battle size lines decide which army and battle size you get.
2. Open [Rosters](/rosters) and choose **Import roster**.
3. Paste the export, a New Recruit or ListForge share link, or a Praetorium exchange code into **Roster text, share links or exchange code** and choose **Import pasted roster**.
4. Read the [review](/docs/import-review), then accept it.

A list that names no Warlord gets one when only one of its characters can be the Warlord. If several can, pick one in the builder.

![The Import roster dialog with an official-app Necrons export pasted into the roster field.](screenshot:import-a-roster-paste 'Import pasted roster')

Stuck? The **Import guide** help button at the top of the dialog walks you through it.

If you're not signed in, you get a draft kept on this device. **Save roster** takes you through signing in to keep it.

## Import from BattleBase or New Recruit

You can bring in several lists at once from these apps.

1. Open [Rosters](/rosters) and choose **Import roster**.
2. For **BattleBase**, enter a username and choose **Find**. You get that player's public rosters, so make a private roster public on BattleBase first. For several **New Recruit** lists, choose **Paste**, enter one share link per line, then choose **Find lists**.
3. Lists that matched completely are ticked. Choose **Import 1 roster** or **Import 2 rosters**, whichever it says, to save them.
4. A list with anything to check shows **Review**. **Back to the lists** returns to the others.

## Import a tournament list

In [Rosters → Discover](/rosters?view=discover&source=tournament), choose **Tournament lists** under **Source** to see the published lists that Praetorium can import. Discover shows every list those sites publish, whether it won or lost: the most from Mini Headquarters events, the undefeated and one-loss lists Listhammer collects, one-day events included, and the top four from 40k Stats. Each card shows the record as wins–losses, with draws last when there were any. A list that a points rise or rules change has made illegal stays discoverable, marked **Over limit** or **Not legal**, since it still shows what was winning before the change; its card says what the player reported it at. The trophies in the unit picker use lists that are legal today and went undefeated or lost one game, with at least three wins, at tournaments of 16 or more players. Many published lists leave out the Warlord. When that happens, the list takes the character that leaves it legal, or failing that the first one listed.

1. Filter by faction, detachment, unit, record, event size or legality, or search for a list, event or unit.
2. Choose a list to read it in full, unit by unit, without saving anything.
3. Choose **Duplicate** to keep a copy as your own roster. It opens in the builder straight away.

A list leaves the tab when a points or datasheet update means it no longer imports cleanly.

### See what lists take

With **Tournament lists** as the only source, the **Faction**, **Detachment** and **Unit** filters show how many lists take each choice, in the usual order, and what share of the lists that is. With no faction chosen, a Detachment's share is of its own faction's lists, and units show only their number of lists. The longest bar is the most taken choice.

Under the filters on **Discover**, a line names the most taken factions. Once you choose a faction, a line each names its most taken Detachments and units instead. They count every list that matches, from any source, and choosing a **Source** narrows them to it. On the [Tournament lists](/rosters?view=tournament-lists) page all three lines show before you choose a faction, with how many lists take each Detachment and unit, and you can also filter by the date played. Choose a name to see only the lists that take it. You can choose several Detachments and units: the page then shows lists that take all of them, and the numbers say how many of those also take each other one. Press a chosen name again to let it go.

- Where a line shows shares, it starts with how many lists they are of.
- The counts and shares follow your search and other filters. Lists that are no longer legal count unless you filter them out with **Legality**.
- A list counts once for a unit, however many copies it takes. A list can take several Detachments, so their shares can add up to more than 100%.
- With fewer than 20 lists you see how many take each choice instead of a share, as one list would move a percentage too far.
- Tournament lists are published top finishes, not every list played. They show what those lists take, not how well it does.

## What you can import

- **Praetorium** text exports, exchange codes and QR links. Text copied from Praetorium in its earlier compact layout, which ends with a `Praetorium.gg · v…` line, no longer imports: copy the list again. A revealed list from a hidden-list game or tournament, copied with **Copy list**, imports too. **Copy rosters** and **Export rosters** put every player's list in one text, which doesn't import as a whole: paste one player's list at a time, from its title down to its `Exported with Praetorium.gg v…` line.
- **New Recruit** text exports, including WTC-style and Markdown, and share links
- **ListForge** share links and Simple, Short, Detailed and WTC text. Simple Text imports with default loadouts. Use Short Text, Detailed Text or WTC Text to import your selected loadouts.
- **BattleBase** text exports
- **The official Warhammer 40,000 app** text export, including other languages such as Spanish or German
- **Warmind** text, including ListForge-style, WTC and official-app-style
- **WarOrgan** text
- **Ironbuilt** text
- **Warscribe** text, in its GW and Compact layouts and as a Discord code block. Its share links can't be read, so copy the text instead.
- **40k.app** text and Markdown exports. Your notes on units become your private unit notes. Its list links can't be read, so copy the text instead.
- Other WTC-style tournament text
- **Mini Headquarters** lists, in its own layout and in the sectioned layout with a `### Détachements` heading that French events publish. Their French names match through the official app's translations, so a name Mini Headquarters translates its own way shows in the review to choose.
- Lists typed by hand, in English or French, under the official app's section headings, such as **CHARACTERS** or **PERSONNAGES**. Write each unit on its own line, with its model count in brackets and its points after a dash if you like, as `- Immortals (10) – 140 pts`, and its enhancement and wargear on indented lines beneath it. Lines above the units can name the faction, the detachment and the battle size, as `Strike Force – 2000 Points`. Without a faction line, the army is worked out from its units. The headings can be left out when a battle size line stands above the units and each unit has its points in brackets, as `Hive Tyrant (195 points)`. A number before a unit is its model count, as `20 Termagants`. It's the number of units instead when the datasheet is a single model, as `2 Exocrine`, or is never that small.
- Links from other sites that send a list here, which open the same review. A link to a list page on Listhammer itself can't be read, so copy the list text instead.

If the lines above the units were cut from an official-app style export, the army is worked out from its units. Anything left above them shows in the review, and you choose the detachment in setup.

A list can hold at most 100 entries. Anything else is refused with "it is not a supported army-text export". `.ros`, `.rosz` and `.regiztry` files aren't supported yet, so use the app's text export instead.
