# praetorium

## 0.350.21 (2026-12-21)

### Patch Changes

- c7343ea: [rosters] On a rules version without the catalogue tree, a Plasmancer's or Psychomancer's datasheet shows Support among its core abilities again, and a battle tracks wounds for each model of a unit whose models differ, such as a Tempestor Prime in a Militarum Tempestus Command Squad.

## 0.350.20 (2026-12-21)

### Patch Changes

- 679806b: [reference] A faction page now counts its datasheets again on a rules version without the catalogue tree, where it read 0, and its datasheets page lists Legends units VS Data gives no points, as the Castellum Stronghold.

## 0.350.19 (2026-12-21)

### Patch Changes

- b4ed8f9: [rosters] On VS Data alone, an imported unit whose loadout or size the current rules refuse comes in as the list prints it, with a note to check it in the builder.
- 5a76b5b: [rosters] On VS Data alone, an imported list reads far more units with their wargear, and a unit with a line or Enhancement that no longer fits comes in with the rest and names what it left out, instead of coming in empty.

## 0.350.18 (2026-12-21)

### Patch Changes

- 1b11cd1: [rosters] A unit with no catalogue datasheet now shows the Enhancement its Detachment gives it, as a C'tan's in Pantheon of Woe or an Assassin's in Veiled Blade Elimination Force.
- 8d457a8: [reference] Saved links to a few datasheets and Detachments whose names or factions changed still open their page, and Grav-Assault Force prints with a plain hyphen.
- 7b4a7b9: [rosters] The loadout of a unit with no catalogue datasheet now links its full datasheet and shows its keywords, the characteristics its wargear changes, and the weapon abilities its list gives it.

## 0.350.17 (2026-12-21)

### Patch Changes

- f92cf01: [battles] Captains and similar units now get their own doctrine line.
- 0e5b642: [rosters] Imperial Agents lists can now add the Legends Deathwatch Terminator Squad and the Fortis, Indomitor, Proteus and Spectrus Kill Teams.
- 0e5b642: [simulator] The Trojan Support Vehicle now heals with its Support Vehicle ability.

## 0.350.16 (2026-12-21)

### Patch Changes

- 28d98fa: [rosters] Aquilon Custodians and Venatari Custodians saved in an Adeptus Custodes list of an earlier rules version read as their current units again instead of as no longer available.

## 0.350.15 (2026-12-21)

### Patch Changes

- 5b8ed09: [assistant] Agents and reference search now get the summary of a datasheet's core abilities, such as Deep Strike or Feel No Pain, wherever its page shows one, instead of reading that no description is available.
- 5b8ed09: [reference] A Detachment's page and its reference answer open under either spelling of its name, so a saved link to Brood Brother Auxilia still finds Brood Brothers Auxilia.
- ed0f2b4: [rosters] A King of the Colosseum list no longer says it cannot verify a unit's Toughness when only VS Data prints that unit's stat line.
- ca282b4: [rosters] An imported list whose Legionaries leave out which model carries the Chaos icon now gives it to the Aspiring Champion even when the Champion's two weapon choices could be read either way round.
- 1ef36f9: [rosters] A wargear change made to a unit while your device still held older rules, such as offline, now stays on the list once the newer rules load, instead of switching back to the wargear saved before.
- 3fa307a: [reference] A unit only VS Data defines now shows on a datasheet among both its leaders and its supporters when the army decides which of the two roles it takes.
- 79fdf04: [simulator] Necron Warriors added from VS Data now list Their Number is Legion among the rules the simulator doesn't calculate, as any rule that changes how a unit's own healing works now is, instead of leaving it out.

## 0.350.14 (2026-12-21)

### Patch Changes

- b562993: [simulator] In a battle, a Stratagem a unit can use only while another unit is in the army, as Solar Pulse needs a Cryptek, is no longer offered once every such unit has fallen.

## 0.350.13 (2026-12-21)

### Patch Changes

- 46a8158: [simulator] Sustained Hits for both phases that changes nothing, because one phase's weapons all have Torrent and the other's already have Sustained Hits or take their own choice, now says which applies where, and `simulate_combat` lists it as ignored.
- a05f9dd: [simulator] A loss given only as a number of models no longer drops a save that wargear such as a Shield generator writes into a unit's profile, since a count doesn't say whether its bearer fell.
- 50af952: [rosters] The Tabletop Simulator file now holds units only VS Data defines.

## 0.350.12 (2026-12-21)

### Patch Changes

- 4d1ae63: [reference] An app or browser tab opened before an update keeps showing each wargear limit that several options share, instead of losing it until a reload.

## 0.350.11 (2026-12-21)

### Patch Changes

- cee4c48: [app] Latest battles no longer labels a friend's game as a public game when loading more of your friends' games fails.

## 0.350.10 (2026-12-21)

### Patch Changes

- e75cdd4: [simulator] The attacker's defences in the simulator now show the invulnerable save its wargear gives it, such as a Shield Generator's 4+.

## 0.350.9 (2026-12-21)

### Patch Changes

- 1d90182: [simulator] When a battle or a loss by loadout destroys the model carrying wargear that protects only its bearer, such as a Tomb Blade's Shieldvanes, the models left no longer keep that protection.

## 0.350.8 (2026-12-21)

### Patch Changes

- 56eac38: [battles] A rule your army can use more than one option of at once, such as Blessings of Khorne, keeps every option you pick in a battle, on the datasheet and in its row, instead of only the last.

## 0.350.7 (2026-12-21)

### Patch Changes

- 80a1d35: [rosters] An exchange code with a unit the current rules version can't build now imports it as an unavailable unit, counted at its datasheet's points where the data has them, instead of leaving it out.
- 0b19bca: [rosters] A unit the current rules version has no points cost for, at its size, now shows as a list problem instead of counting as free in a legal list.

## 0.350.6 (2026-12-21)

### Patch Changes

- 61968f2: [rosters] A unit whose models carry different numbers of the same wargear now counts each model's own, so a Broadside whose Shas'ui takes one Shield Drone and whose Shas'vre takes two shows 9 and 10 Wounds on lines of their own, on its datasheet and in the combat simulator.

## 0.350.5 (2026-12-21)

### Patch Changes

- 4654cc2: [app] In the Android app, the guide's prompts at the top of the screen no longer sit a status bar's height lower than they should.
- f44c000: [rosters] A wargear choice offered only because the unit took another one, such as a Terminator's Assault cannon that needs a Chainfist, now says so on its card in the list builder.

## 0.350.4 (2026-12-21)

### Patch Changes

- c1de7b8: [reference] A datasheet whose wargear options share one limit, such as the Canoness's single weapon choice, now says that limit once below its options instead of repeating it on each one.

## 0.350.3 (2026-12-21)

### Patch Changes

- f77a537: [battles] Units without an imported datasheet now gain the CP their datasheets' rules give, such as 1CP each battle round from Transhuman Strategist on a Space Marine Warlord.
- f77a537: [rosters] Units without an imported datasheet no longer show or alert an army rule that does nothing in your army, such as Code Chivalric on an Armiger in an Adepta Sororitas list, or Orks' War Cry beside Waaagh!.

## 0.350.2 (2026-12-21)

### Patch Changes

- 7446872: [app] In the Android app, dialogs no longer leave an empty band above their title.
- ec35b66: [app] In the Android app, search and the round summary no longer sit a status bar's height lower than they should.
- e7b1d21: [app] Latest battles finds a public game by someone you aren't friends with even when your friends played all of the newest public games.
- 7faa5c1: [battles] An army you field just as the connection drops no longer waits for your review once it syncs, when Praetorium had already taken it.
- 2dd0539: [battles] A practice battle's timeline names the side you play for yourself by its army, or as your other side before it has one, instead of "Practice Opponent".
- 16b8474: [battles] A scoring answer you press while an earlier one is still failing to save now saves on its own, without waiting for another press.
- e6ff20e: [simulator] Sustained Hits now shows as having no effect when every weapon it reaches has Torrent, since those weapons never score a Critical Hit.

## 0.350.1 (2026-12-21)

### Patch Changes

- 9a97c02: [battles] When a squad led by two characters, such as a Captain and an Apothecary, is destroyed, each character can now have its own pick line on your side of the battle.

## 0.350.0 (2026-12-21)

### Minor Changes

- edf337c: [battles] Units that pick an army-wide option for themselves, such as a Captain with Strategic Acumen, get their own line on your side of the battle, and options another rule always keeps active for a unit show as Always.

## 0.349.3 (2026-12-21)

### Patch Changes

- 66d6645: [rosters] In a King of the Colosseum list, the unit picker now holds every unit to the format's copy limits and leaves out Epic Heroes and units with Toughness above 9, including units only the newer rules data defines.

## 0.349.2 (2026-12-21)

### Patch Changes

- f59bf78: [rosters] Saved lists and loadouts that still held units in an older format now open with most of those units on the current datasheets.

## 0.349.1 (2026-12-21)

### Patch Changes

- 9e673c0: [rosters] Adding a unit while reading a roster now switches it to Edit, so you can set the unit's model count and wargear straight away.
- 9e673c0: [rosters] While reading a roster, a pencil beside a unit's model count, or beside its loadout when it has wargear to choose, switches to Edit so you can change them.
- 9e673c0: [rosters] The roster's Build and View switch now reads Edit and Read, with a pencil and an eye; on a phone it shows just the pencil and the eye.

## 0.349.0 (2026-12-21)

### Minor Changes

- 6ea64eb: [battles] Record which option of an army-wide rule, such as Combat Doctrines, your army or one of its units used each round, from your side of the battle or from the rule's alert.

## 0.348.13 (2026-12-20)

### Patch Changes

- c4853dd: [rosters] A unit kept as you last built it stays kept when you move its roster to another rules version.

## 0.348.12 (2026-12-20)

### Patch Changes

- af73938: [battles] Battles with tactical secondaries can use New Orders again: once per battle, in your Command phase, spend 1 CP to replace an active card from beside your secondary missions.

## 0.348.11 (2026-12-20)

### Patch Changes

- fd478b3: [rosters] You get one notification naming the lists and units kept as last built when new data can't carry their options over.

## 0.348.10 (2026-12-20)

### Patch Changes

- ddcd8d9: [app] Home keeps showing the App Store and Google Play badges after you've opened the app.
- ddcd8d9: [app] Home shows one Latest battles shelf with your last result, a friend's latest game and a stranger's, in place of Recent results, Friends' games, Public games and Your opponents.
- 1918784: [app] Home drops its welcome greeting: your record sits flush under the header like a battle's scoreboard, and New battle and Build a roster move to the headings of the sections they add to.

## 0.348.9 (2026-12-20)

### Patch Changes

- f1c568a: [battles] New Orders now keeps to its once-per-battle limit in battles that still list it as a stratagem.

## 0.348.8 (2026-12-20)

### Patch Changes

- 902175d: [battles] In the Android app, battle prompts such as Burden of Trust now reach down to the tab bar, so the battle no longer shows through below them.

## 0.348.7 (2026-12-20)

### Patch Changes

- f38a213: [battles] The last turn's scoring now asks your primary's end-of-battle awards in their own card after the round's, so they aren't missed among the round's rows.

## 0.348.6 (2026-12-20)

### Patch Changes

- 5b74ba1: [rosters] A saved unit whose options can't move to new data keeps the points, models and wargear you last built it with, marked to reselect its options, instead of dropping to 0 points.

## 0.348.5 (2026-12-20)

### Patch Changes

- b7dbaf3: [battles] Units set up in deep strike now show in every unit choice and the simulator during the battle without being marked as arrived, and a unit with Deep Strike is offered only the battlefield or deep strike in setup.

## 0.348.4 (2026-12-20)

### Patch Changes

- 3c38749: [battles] A unit's in-battle options no longer offer a buff from another unit once that unit is marked destroyed.

## 0.348.3 (2026-12-20)

### Patch Changes

- f05b407: [battles] Show alerts for the end of your opponent's Fight phase before the scoring that follows it.
- 27728b9: [battles] Record Punishment, Locate and Deny, Beacon and home objective choices without a separate confirmation switch or table note.

## 0.348.2 (2026-12-20)

### Patch Changes

- 7c6b1a9: [battles] Punishment no longer asks you to score a condemned unit at the end of your opponent's first turn when you play second, since you can't have condemned anything yet.

## 0.348.1 (2026-12-20)

### Patch Changes

- 7eb412f: [rosters] An imported Legends Captain on Bike now comes in with its Warhammer Legends datasheet, twin lightning claws included and without Strategic Acumen, instead of an error that it left the Munitorum Field Manual; its base size stays blank until VS Data prints one.

## 0.348.0 (2026-12-20)

### Minor Changes

- 4e480ac: [events] A league's organizers can now change the order of rounds nobody has started yet, from **Reorder rounds** in the fixtures menu.

## 0.347.3 (2026-12-20)

### Patch Changes

- 9f68da8: [battles] A battle with recorded mission choices that this device last saved before mid-November opens again instead of showing Something went wrong.

## 0.347.2 (2026-12-20)

### Patch Changes

- 8fefef2: [app] Support reply emails now show the team's formatting, links and lists cleanly instead of stray backslashes and Markdown marks.

## 0.347.1 (2026-12-19)

### Patch Changes

- 60806c0: [app] The privacy policy now explains that emails about a reply to your feedback can carry the reply, and who handles them.

## 0.347.0 (2026-12-19)

### Minor Changes

- e42bffd: [app] When you're signed in, the email about a reply to your feedback now carries the reply, and you can answer it by replying to the email.

## 0.346.5 (2026-12-19)

### Patch Changes

- 21efc00: [app] A datasheet's page now groups its abilities as the roster editor does: core and faction abilities as chips, then the datasheet's own abilities, then its keywords.
- ca47241: [app] A datasheet page's Model photos and Something wrong? buttons are now icons, named in their tooltips.

## 0.346.4 (2026-12-19)

### Patch Changes

- a811098: [app] Supporters get the Discord Supporter role again even when one Ko-fi payment has no matching Discord member.

## 0.346.3 (2026-12-19)

### Patch Changes

- 4384902: [app] Supporters with a linked Discord account now get the Supporter role in the Praetorium Discord server.

## 0.346.2 (2026-12-19)

### Patch Changes

- 45a0140: [reference] The Orders box on Ciaphas Cain, Sergeant Harker, Iron Hand Straken, Hell's Last, the Front-line Commander and the Sentinel Commander is no longer empty: it says how many Orders each can give, and to which units.
- 45a0140: [simulator] Fangs of the Brood, Touch of the Arkifane and the Death Guard Plague Drones' Death's Heads now count in the simulator.

## 0.346.1 (2026-12-19)

### Patch Changes

- 0bea5c4: [app] Signing out of the app now stops notifications on that phone even when the app could not unregister it first, and turning them off in the phone's settings unregisters it at the next launch.

## 0.346.0 (2026-12-19)

### Minor Changes

- e910007: [battles] You can now play a battle on the Combat Patrol mission pack, where each side picks the primary mission of its own Combat Patrol and scores it, with no secondary missions.

## 0.345.6 (2026-12-19)

### Patch Changes

- 77ac888: [reference] A transport's Firing Deck now shows the same number in its abilities and its Transport section, and a printed Transport ability no longer repeats the capacity below it.

## 0.345.5 (2026-12-19)

### Patch Changes

- 5847923: [rosters] Black Templars Gladiator Valiants charge for their two standard multi-meltas again, as the current rules price them: 165 points, not 145.

## 0.345.4 (2026-12-19)

### Patch Changes

- 0f9f4d1: [reference] Each Combat Patrol primary mission names the Detachment that plays it, so the two Adeptus Custodes primaries read apart.
- 0f9f4d1: [reference] The Thousand Sons Kairos Fateweaver sheet shows its own One Head Looks Forward, not the Index sheet's Tactical Leader.
- 8a60b37: [simulator] In a Khorne Daemonkin army, Blood Legions units now get Blessings of Khorne once Blood Tithe's Might of Khorne is active.
- 8a60b37: [reference] Strategic Commander now says you get no Command point while your Warlord is destroyed.
- 0f9f4d1: [simulator] Thundercharge's switch names the wargear it needs, the bellatus reaper chainsword and the thundershock spear.
- 8a60b37: [reference] The World Eaters page now lists Pact of Blood, the army rule that keeps Blood Legions from being chosen as your Army Faction.

## 0.345.3 (2026-12-19)

### Patch Changes

- 30fcc1e: [battles] Drawing cards just before closing the app on a phone now syncs the next time you open it, along with any changes made after it.

## 0.345.2 (2026-12-19)

### Patch Changes

- ff50c70: [reference] Datasheets now show the army rules a unit carries that the imported datasheet leaves out, such as Pact of Blood on World Eaters daemons. A Watch Master or Watch Captain Artemis as Warlord now gains 1CP each battle round from Transhuman Strategist, and Valerian from Aquila Commander.

## 0.345.1 (2026-12-19)

### Patch Changes

- 6f22fe8: [app] A shared link to Praetorium or one of its pages now shows the app on a phone, and chat apps load the new picture instead of an old saved one.
- 5a7a0b0: [app] Shared army lists, players and datasheets now show their points and record the way the app does, with the Praetorium name on top.

## 0.345.0 (2026-12-19)

### Minor Changes

- a8bcbf7: [rosters] Lists can now take the Chaos Lord on Steed of Slaanesh, the Grey Knights Servitors, and the Corsair Cloud Dancer and Corsair Reaver Bands, each built with the options and unit sizes its faction pack prints.

## 0.344.9 (2026-12-19)

### Patch Changes

- df6beb7: [battles] Several quick battle changes made just before closing the app on a phone now all sync, in order, the next time you open it.

## 0.344.8 (2026-12-19)

### Patch Changes

- 8c81d07: [reference] Links to the core rules inside a rule's summary are now underlined, so they read as links without relying on colour.
- b35b794: [reference] Datasheet pages now show what each ability does, and assistants get the same summaries for Enhancements and upgrades in search, unit options, unit lists and enhancement comparisons, and are told which argument names a tool takes when a call gets one wrong.

## 0.344.7 (2026-12-19)

### Patch Changes

- 4e7e728: [reference] Combat Patrol has its own mission pack page, listing the primary mission each Detachment plays, and search finds those primaries.

## 0.344.6 (2026-12-19)

### Patch Changes

- 9435c25: [battles] A battle change made just before closing the app on a phone now syncs the next time you open it, rather than being lost.
- f84a004: [assistant] Connected apps' access tokens now work only under the approval that issued them, so an assistant may ask you to sign in to Praetorium again once.
- ae927df: [reference] Datasheets get the latest unit data updates again, and an older version of the app shows unit compositions and loadouts offline once it updates.
- d464e4e: [battles] Under a mission twist that gives both sides one primary, Start battle now waits until you choose or roll that primary, and the setup bar lists it as what is left.
- 4e0de61: [simulator] A Knight Destrier gets Thundercharge only while it carries both its bellatus reaper chainsword and its thundershock spear.

## 0.344.5 (2026-12-19)

### Patch Changes

- 9745056: [app] In the mobile app, a shelf count you change after moving wanted models now waits for that move to sync, and waits for your review if the move is refused and you discard it.
- 8968e79: [rosters] A unit carrying two of a piece of wargear that adds to its bearer's characteristics now counts both, so a Commander in Coldstar Battlesuit with two Shield Drones has 8 Wounds on its datasheet and in the combat simulator.

## 0.344.4 (2026-12-19)

### Patch Changes

- 0327257: [rosters] A unit whose saved loadout can no longer be read now asks you to reset its options, even where it kept older choices, instead of quietly showing a different loadout.
- 9195117: [rosters] A unit's datasheet in your list now shows the keywords its wargear and detachment change, such as Tzeentch and Fly on a Daemonic Charioteer with Daemon of Change in place of Slaanesh.

## 0.344.3 (2026-12-19)

### Patch Changes

- 733e902: [battles] **Skip setup with sample armies** on a new draft starts a practice battle at round 1 with the sample armies, kept out of your record.

## 0.344.2 (2026-12-19)

### Patch Changes

- 88e6e13: [reference] Datasheets now say whether the unit has the keyword an army rule is named for, so a Trygon listing Synapse no longer reads as a SYNAPSE unit.
- 2b90f7f: [battles] A Dedicated Transport carrying only units with Scouts now shows Scouts in your list and can make the Scouts move before the first turn.

## 0.344.1 (2026-12-19)

### Patch Changes

- ac3d2fe: [app] A collection file exported from Praetorium now imports back with the datasheets that are no longer in the rules.
- f6794be: [app] Moving wanted models onto your shelf now stops at the shelf's 10,000-model limit instead of losing the rest, and says so beside the button when the move fails.
- bc66a31: [app] A player with only a wishlist now shows a Collection tab to visitors, who read that the shelf is empty rather than a prompt to fill it.

## 0.344.0 (2026-12-19)

### Minor Changes

- 8ed3508: [battles] In a guided battle, a rule that gains CP on a roll, after something happens or by your choice can now be claimed by name from the menu beside **+1 CP**, and the battle report credits the rule.

### Patch Changes

- a583cbd: [assistant] Assistants comparing two rosters can now switch on a Detachment rule that reads differently on different units, such as Cold Fervour, by naming its options instead of being refused.
- fb2f93c: [assistant] Connected apps now shows when a reconnected app was last used from its first request, even straight after an account recovery or a quick disconnect.
- 6941760: [assistant] Assistants now take an enhancement by any name Praetorium prints for it, such as Dread Majesty or Dread Majesty (Aura), and the roster builder and assistants no longer offer Null Nodules or other enhancements the current rules retired, while lists that already hold one keep it.
- 9a0e67b: [simulator] Against a single model, a unit's weapons now attack in the order that does the most damage, which can raise its average damage slightly.
- ff1eb88: [assistant] Assistants now see what each transport carries when reading unit options, and checking a roster flags a unit saved as starting in a transport that can't carry it.
- 5aa3e90: [simulator] A unit with four or more weapons in a phase now gets the same result however its datasheet lists them, which can move its numbers slightly either way.

## 0.343.30 (2026-12-19)

### Patch Changes

- 858e038: [simulator] Switching off a leader's rule that gives its unit a weapon ability, such as a Deathwing Strikemaster's Tactical Precision, now takes that ability away from the whole unit in combat estimates.
- a46926e: [simulator] A weapon's Hunter mode now reads the same way for every weapon, such as "Multi-melta HUNTER:Monster/Vehicle", in the simulator's mode choices and on datasheets.
- b428f49: [battles] Leaving a battle just after the last army joins no longer marks it Needs review once you are back online.
- 79240e9: [assistant] The reference API's description now lists every field its answers include, such as who may take each Enhancement.
- e0700fe: [reference] Wargear options on datasheets now say every limit on a choice, such as a smaller maximum in a smaller unit, a choice every model must take alike, a choice that needs another one first, and only one of several choices.

## 0.343.29 (2026-12-19)

### Patch Changes

- 31a48e6: [assistant] When an assistant edits a unit you saved before its current army data, such as renaming it, the unit now keeps its wargear instead of saving without it.
- 993788c: [battles] A pick you make for a whole unit on a device still running an older version of the app now shows everywhere, and a pick you make for part of a unit no longer clears that list's picks in your other battles.

## 0.343.28 (2026-12-19)

### Patch Changes

- ecb0eed: [battles] **See a sample** on Battles opens a game already under way, so you can try the battle tracker without setting one up or signing in.
- 8fcae49: [reference] In Plan deployment, a large unit's sight shade now fills in a few models at a time on slower phones, and follows a move or a switch to one model without waiting for the whole unit first.
- d643908: [rosters] In the iOS app, a library sort or grouping you set back to its default now stays that way after the app restarts or updates.

## 0.343.27 (2026-12-18)

### Patch Changes

- 1edbfb5: [battles] The scoreboard at the top of a battle shows each side's faction emblem faintly behind it, as battle cards do.
- 7333443: [battles] Replays and battles you watch now use the same page margins as battles you play, so the scoreboard runs edge to edge, and they drop the label row above it and the replay guide with it.

## 0.343.26 (2026-12-18)

### Patch Changes

- cea1712: [events] Public groups on the groups page now show the faction emblems of their latest games too, not just your own groups.

## 0.343.25 (2026-12-18)

### Patch Changes

- a73d6bb: [battles] Units in battles played with older lists now read from VS Data, as the same units in saved lists already do.

## 0.343.24 (2026-12-18)

### Patch Changes

- 2264a96: [reference] The Data sources page no longer credits Game Datacards, as Praetorium no longer reads its cards.

## 0.343.23 (2026-12-18)

### Patch Changes

- b1bf08a: [reference] The core rules listed beside a datasheet now come from VS Data alone, so some datasheets no longer list Stealth, Damaged, Lance, Fights First, Heavy or Mobile until VS Data names them.
- 41747be: [rosters] BSData's Captain Sicarius and Lieutenant Titus and the Legends Sanguinary Priest on Bike and Iron Priest on Thunderwolf, which VS Data has no unit for, no longer join any unit, and Captain Sicarius no longer shows a 4+ invulnerable save.
- b1bf08a: [rosters] The unit picker and a faction's datasheet list now match abilities by name only, not by what they say; site search still finds units by what their abilities do.
- b1bf08a: [simulator] The list of rules the simulator couldn't calculate now leaves out rules VS Data reads as taking no part in combat, such as a Vyper's Harassment Fire, and rules VS Data has no record of yet.

## 0.343.22 (2026-12-18)

### Patch Changes

- cbbe3b2: [reference] Datasheet abilities now read in the catalogue's own words, and their rules glossary follows each unit's VS Data rules, so a few sheets gain rules their VS Data records name, such as Ignores Cover on Skitarii, and a few Ork and Crucible abilities no longer list rules or round-start reminders they don't have.
- 54f9599: [battles] Wave Serpents can carry passengers again, and under MFM 1.7 any AELDARI INFANTRY can embark.

## 0.343.21 (2026-12-18)

### Patch Changes

- 9955786: [battles] Legends transports now show their Transport rule when you embark units during setup.
- 9955786: [reference] Datasheet model counts now come from VS Data, so units such as Boyz read "10 or 20 models" and Legends datasheets show their count too.

## 0.343.20 (2026-12-18)

### Patch Changes

- 8e0b9f5: [app] The navigation rail now clearly fades its last visible link when more links are below, so it no longer looks like the list ends.

## 0.343.19 (2026-12-18)

### Patch Changes

- 8d3ff5e: [app] The roster editor's datasheet now lists the detachment's rules right under the faction abilities instead of after the keywords.

## 0.343.18 (2026-12-18)

### Patch Changes

- 9d6b034: [app] The Sources page and printed list packs no longer credit the Munitorum Field Manual fork, which no price has come from since VS Data took over.

## 0.343.17 (2026-12-18)

### Patch Changes

- 532649a: [reference] Detachment pages now credit VS Data for their rules, Enhancements and Stratagems, which no longer come from Game Datacards.

## 0.343.16 (2026-12-18)

### Patch Changes

- 00f4ae0: [reference] The Legends Librarian on Bike and Librarian with Jump Pack stop listing Feel No Pain 4+* as their own ability: their own Psychic Hood gives it to the unit they lead.
- 09dbf50: [reference] Lion El'Jonson no longer shows The Watchers or Feel No Pain 4+*, which the current rules removed.
- e405954: [reference] Canoptek Tomb Stalkers and Sentinels now show their Gloom Prism's Feel No Pain 4+ against psychic attacks.
- 09dbf50: [rosters] Setting an alert for Storm Assault on a Land Speeder Storm now fills in the start of your Movement phase.
- 09dbf50: [simulator] Enhancements on a list built from the catalogue now count in a fight as they already did on other lists, such as Sanctuary's 5+ invulnerable save.
- e405954: [simulator] A rule several datasheets print, such as a Titan's fire support or a battlesuit's Weapon Support System, now reads each datasheet's own version in a fight.
- e405954: [simulator] Rules the current rules have no record of, such as the Honour Guard's Astartes Banner, still show on datasheets but no longer act in a fight.

## 0.343.15 (2026-12-18)

### Patch Changes

- a8489d2: [battles] A unit picked from VS Data now carries the Scouts or Infiltrators move its leader grants in battle setup, such as a Ministorum Priest's Battlefield Blessing or a Shadowseer's Mistweave.

## 0.343.14 (2026-12-18)

### Patch Changes

- 0807773: [app] Account settings now lists each section down one column, with its title and a line about it beside the controls, and Email sits above Player colour.
- 5553801: [app] Connected apps now shows when each app last used Praetorium.
- e85adc7: [rosters] The datasheet panel now lists abilities as a printed datasheet does: Core and Faction chips, the unit's abilities, then its keywords and detachment rules, with each rule's alert bell inside its chip.
- 35aefba: [events] Your groups list now shows the armies of each group's latest games, your place on its leaderboard and the league game you owe.
- 35aefba: [app] Reference now sits above Play in the side menu.
- e85adc7: [rosters] Plan deployment now places, selects and moves a leader together with the unit it's attached to.
- 71a0d77: [app] Your GitHub sponsorship and Ko-fi support now open from a heart beside the GitHub and Discord sign-in rows, instead of a box under each.

## 0.343.13 (2026-12-17)

### Patch Changes

- a15e72c: [rosters] Setting an alert for Assault Ramp on a Chaos or Grey Knights Land Raider now fills in the start of your Movement phase, as it already did on other Land Raiders.

## 0.343.12 (2026-12-17)

### Patch Changes

- 7369ecf: [rosters] Saved units built from the old catalogue now use VS Data's current datasheets, so the simulator's odds for some of them change.

## 0.343.11 (2026-12-17)

### Patch Changes

- 9537edd: [simulator] Lion El'Jonson picked from VS Data no longer gains Feel No Pain 4+ from The Watchers, matching current rules, which retired that ability.

## 0.343.10 (2026-12-17)

### Patch Changes

- 972bf39: [simulator] Legends vehicles and monsters built from VS Data now hit with -1 to their Hit rolls while Damaged, as their Damaged rule reads.

## 0.343.9 (2026-12-17)

### Patch Changes

- 9a7381c: [rosters] Alerts for Deadly Demise, Firing Deck and Fights First on VS Data units now suggest when they apply, as other units do.

## 0.343.8 (2026-12-17)

### Patch Changes

- 1cec340: [app] Units picked from VS Data now explain Super-heavy Walker, Damaged, Infiltrators and Hover in their rules list, the way catalogue units already do, and Death Guard's Nurgle's Gift (Aura) shows its rule text.

## 0.343.7 (2026-12-17)

### Patch Changes

- a43f61b: [app] Units picked from VS Data now explain the core and faction rules their abilities name, such as Deadly Demise, Leader and Deep Strike, the way catalogue units already do.

## 0.343.6 (2026-12-17)

### Patch Changes

- 326c5ab: [rosters] A Bannernob's Waaagh! Banner and Breaka Boyz's Trophy Hunters no longer read as the World Eaters' Blessings of Khorne, so the simulator stops giving their units Sustained Hits and Devastating Wounds.
  [rosters] Aleya's Tactical Perception and Lelith Hesperax's Blur of Blades now give the unit they lead Fights First.

## 0.343.5 (2026-12-17)

### Patch Changes

- 1ecced2: [app] "Want more" now sits at the end of each datasheet's shelf line, so long datasheet names wrap less.

## 0.343.4 (2026-12-17)

### Patch Changes

- 2b72d0a: [app] A player's collection tab now lists each army's wishlist under that army's shelf, as the collection page does, instead of in a separate section at the end.

## 0.343.3 (2026-12-17)

### Patch Changes

- 238945a: [reference] Datasheet pages now list who a unit joins and who joins it as VS Data gives them, in name order, and every transport shows its Transport rule.

## 0.343.2 (2026-12-17)

### Patch Changes

- c262198: [assistant] The reference API has a version 2 at `/api/reference/v2`, which AI assistant tools follow: it leaves out a datasheet's and a Detachment's `provenance.definitions` and `provenance.datacards`, and no answer's `revisions` names the upstream catalogue or datacards any more. Version 1 still answers, with a datasheet's `provenance.datacards` now null.

## 0.343.1 (2026-12-17)

### Patch Changes

- 17b0bd1: [reference] Datasheet pages, search and the reference API now print each unit's characteristics and weapons as VS Data gives them, weapons in name order, and an Anathema Psykana datasheet's faction keyword explains its rule again.

## 0.343.0 (2026-12-17)

### Minor Changes

- 27fb0b5: [app] Suggestions now start with units from your own rosters that aren't on your shelf, then the units Discover's public rosters, played armies and tournament lists field, instead of only recent public rosters.

### Patch Changes

- 7538f59: [app] Collection suggestions are grouped by where they come from, each with a line showing how many rosters field the unit, and every row in an army's wishlist and suggestions lines up on one edge.

## 0.342.6 (2026-12-17)

### Patch Changes

- 77fc728: [rosters] A new Daemonic Charioteer or Immortal Champion now takes the weapons and Arcane Fireball of the patron it swaps to.
  [rosters] Changing a unit's wargear is no longer refused when the new choice still needs a weapon picked, as on a Daemonic Charioteer leaving Daemon of Plague; the list says what it still needs.

## 0.342.5 (2026-12-17)

### Patch Changes

- 2e14351: [rosters] An alert set on a unit's wargear or army rule before its datasheet moved to VS Data shows on that unit again, and an alert set on one variant of a unit's own ability no longer shows on another variant of it.

## 0.342.4 (2026-12-17)

### Patch Changes

- d0a3fb2: [reference] Datasheet pages, search and the reference API now print each unit's keywords as VS Data gives them, with a keyword only some of its models have, such as Saint Celestine's Character, listed beside those models, and without list-building tags such as Allies: Unaligned Forces.

## 0.342.3 (2026-12-17)

### Patch Changes

- c644cea: [battles] Tapping Battle on a friend twice while the battle opens now starts one battle and sends them one invite.

## 0.342.2 (2026-12-17)

### Patch Changes

- dc2359b: [rosters] A new Champion of the Chapter in a Dark Angels list no longer offers the Relic weapon, which came from the Dark Angels' own weapon list rather than the Champion's sheet.
- 21b968d: [rosters] A new Champion of the Chapter or Venerable Battle-Brother whose Chapter is set to Black Templars can now take the Black Templars abilities, such as Armour of Faith and Vehement Aggression, and the Champion also the Black Sword, pyre pistol or pyreblaster.
- b71af1e: [rosters] A new Daemonic Herald now takes the weapons and Arcane Fireball of the patron it swaps to.
- 21b968d: [rosters] New Heavy Gun Drones with a burst cannon now carry their markerlight as wargear, with its rule.
- 21b968d: [rosters] A new Macro, Node or Prime Organism with the Leader-beast Specialism can now take Synaptic Senses, Psychic Terror and the psychic attacks Psychic Overload, Psychic Scream and Psychoclastic Torrent.
- 21b968d: [rosters] A new Tri-lobe Vectors unit no longer shows Sickening Vitality's extra Move and Unclean Icon's extra Objective Control on its own profile, as the rules give them only while it leads a unit, and its model in Terminator Armour shows the armour's Toughness, Save, Wounds and invulnerable save in the armour's rule instead of a profile of its own.

## 0.342.1 (2026-12-17)

### Patch Changes

- 0a1ccdc: [simulator] A Brôkhyr Thunderkyn's SP conversion beamer and an Armiger Moirax's or War Dog Moirax's conversion beam cannon built from VS Data now score a Critical Hit on any unmodified Hit roll of 4+ beyond half range, success or not, as their Conversion rule reads.

## 0.342.0 (2026-12-17)

### Minor Changes

- fed3df2: [rosters] Lists can now take the Legends Secutarii Hoplites, Munitorum Servitors, Death Guard Cultists, Veteran Bike Squad, Skyclaws, Sky-slasher Swarms and the three Wolf Guard Pack Leaders, each built with its full set of options.

### Patch Changes

- 96e155c: [reference] The Crucible Immortal Champion's and Daemonic Charioteer's datasheets now print the same stat lines as other Crucible datasheets, with Lance on every Charioteer melee weapon its Malefic Impact grants it.

## 0.341.7 (2026-12-17)

### Patch Changes

- 10712fb: [reference] Datasheet, Detachment and Stratagem glossaries now explain the army and Detachment rules they name, such as Combat Doctrines and Flow of Magic.

## 0.341.6 (2026-12-17)

### Patch Changes

- 3eca326: [reference] Faction pages now list Strategic Commander among the army rules of every faction that has it, and the Orks page names War Cry as its rule record does.
- 9551666: [reference] Detachment pages now name each rule as its rule record does and define the keywords their rules use, and Drukhari Detachment pages no longer repeat Corsairs and Travelling Players, which the Drukhari faction page lists.

## 0.341.5 (2026-12-17)

### Patch Changes

- 8e270cf: [reference] Thousand Sons datasheets list Cabal of Sorcerers once instead of twice.
- 8e270cf: [reference] Datasheets now show what their Damaged, Crucible, Bondsman and Super-heavy War Engine abilities do.
- 8e270cf: [rosters] Units show the army rules of the army they're in: Daemon and Chaos Knight units in a Chaos Titan Legions list no longer get Daemon or Chaos Knight army rules, and Librarians in Space Marine chapter lists now show Librarius.

## 0.341.4 (2026-12-17)

### Patch Changes

- 006f2d9: [simulator] The simulator now picks the best combination of a unit's weapon modes when there are only a few, so the order its models are listed in no longer changes which modes it fires.

## 0.341.3 (2026-12-17)

### Patch Changes

- f696b32: [assistant] When an assistant estimates several units attacking one, each unit's weapon choice is now picked against the defences it actually meets in that sequence.
- f696b32: [assistant] When an assistant estimates several units attacking one, each unit now notes the weapon abilities the estimate leaves out, as a single matchup does.
- f696b32: [assistant] Asking an assistant how several units would destroy one now has one limit on the calculation for the whole question, so a very large one is turned down quickly instead of running long.

## 0.341.2 (2026-12-17)

### Patch Changes

- 61e7921: [simulator] Optimize now picks the same loadout however many loadouts it checks, and finds the best weapon mode for every model in an attached unit.

## 0.341.1 (2026-12-17)

### Patch Changes

- fe8cdd2: [simulator] A battle's matchup planner now reads which of a unit's models still stand from the battle, as a matchup opened from it does, so the two show the same estimate.
- 157707d: [rosters] A VS pick's keywords now include one its wargear or an ability gives it, such as a Marker Drone's Markerlight or a Tiger Shark's Transport Bay.
- 157707d: [simulator] A unit picked from VS Data now fights with every weapon and mode its choices give it, as a Primaris Redoubt's heavy bolters and an Indomitor's multi-melta Hunter mode, and keeps the keywords its model and wargear give every weapon it takes.
- 157707d: [simulator] A unit picked from VS Data now lists its weapons, and each weapon's modes, in the order its datasheet prints them, and its models take attacks in VS Data's order, so a squad whose models share one profile can lose different models first.

## 0.341.0 (2026-12-16)

### Minor Changes

- 0c89d9d: [rosters] Roster grades are gone: rosters, tournament lists and assistants no longer score a list.

## 0.340.2 (2026-12-16)

### Patch Changes

- 9a757fc: [simulator] A torrent weapon given Sustained Hits, such as by a Stratagem, no longer makes the simulator refuse the attack as too large.

## 0.340.1 (2026-12-16)

### Patch Changes

- 5473d34: [rosters] An Enhancement, Upgrade or piece of wargear that gives a unit an invulnerable save, such as Synaptoprescience on a Norn Assimilator, now shows that save on the unit's datasheet in the list builder.

## 0.340.0 (2026-12-16)

### Minor Changes

- 6ca26ad: [assistant] Assistants can compare several units against several targets in one request, so Claude asks for approval once instead of for every matchup.

### Patch Changes

- a4008b5: [reference] Datasheet pages now show weapons carried inside a unit's wargear, such as The Twin Lance's twin pulse blaster, and abilities like Commander Farsight's Independent Power.
- 2c2a2cb: [simulator] A unit picked from VS Data and the same unit from the catalogue fight with the same weapons in the same order again, so both give the same numbers.
- 2f4720e: [simulator] The Twin Lance's gun drones now fire their twin pulse blasters in a unit whose wargear was saved before its army moved to VS Data, as they already did in the same unit picked today.

## 0.339.3 (2026-12-16)

### Patch Changes

- 84905bd: [assistant] The assistant help explains how to stop Claude asking before every Praetorium lookup or simulation.

## 0.339.2 (2026-12-16)

### Patch Changes

- b048efb: [reference] Datasheet reference pages and agent tools now show only VS Data's points, base size, loadout and wargear options, and show none where VS Data has none yet.

## 0.339.1 (2026-12-16)

### Patch Changes

- 83698e8: [simulator] A unit's weapons now attack in the order that does most against the defender, so the order its datasheet lists them in no longer changes a result.

## 0.339.0 (2026-12-16)

### Minor Changes

- fc5f637: [app] Question marks on more pages, including a roster's own page, tournament pages, Discover, Data updates, battle replays, leagues and the leaderboard, now open guided tours of the roster editor, wargear optimizer, tournament lists, points updates, ability reminders, replays, leagues, King of the Colosseum and the leaderboard.

### Patch Changes

- 59b7ce9: [app] A guided tour's prompt now stays on screen and no longer covers the part of the page it is pointing at.

## 0.338.11 (2026-12-16)

### Patch Changes

- d9f0ab6: [rosters] A Necron Lord who takes a Resurrection Orb now shows it on his datasheet, and his unit's durability grade counts it.

## 0.338.10 (2026-12-16)

### Patch Changes

- b566800: [rosters] A unit whose ability grants Feel No Pain under a condition, as Broadside Battlesuits' Advanced Armour, shows it once instead of twice.
- b566800: [rosters] A Marker Drone's Markerlight shows among its unit's keywords instead of as an empty core ability.

## 0.338.9 (2026-12-16)

### Patch Changes

- 126f418: [events] Past hidden-list games now have their own tab on a group, the League tab comes first and Leaderboard last, and a game's battles line up with the rest of the page.
- 24e93fa: [events] A draft league now lays out its sealed lists and actions the way a hidden-list game does, with Draw again, the chess clock and Discard in its menu.

## 0.338.8 (2026-12-16)

### Patch Changes

- 4f62dd0: [assistant] The reference API (1.6.0) and AI assistant tools now mark a datasheet's and a Detachment's `provenance.definitions` and `provenance.datacards` as deprecated; they still carry the same values, and a later `/api/reference/v2` drops them.

## 0.338.7 (2026-12-16)

### Patch Changes

- 64e268d: [rosters] A new Librarius Adept or Wolf Guard Battle Leader in Terminator Armour is now built from VS Data, so the Battle Leader can take its Relic Shield.
- 64e268d: [rosters] A Centurion Assault Squad with its Centurion assault launcher now has the EXPLOSIVES keyword.

## 0.338.6 (2026-12-16)

### Patch Changes

- 9469e73: [rosters] A unit whose models carry different characteristics, such as Tomb Blades with Shieldvanes, now shows each model's line in the list builder, as its datasheet page does.

## 0.338.5 (2026-12-16)

### Patch Changes

- 17ad083: [app] A reply link opened in a browser that can't show that conversation now says to open it in the browser you sent the feedback from, or to sign in, instead of showing only an error.
- 3d564e6: [battles] A 2v2 battle you track on one device now fills all four places, so it can start.

## 0.338.4 (2026-12-16)

### Patch Changes

- 9208a39: [simulator] A unit whose wargear was saved before its army moved to VS Data now attacks with its weapons in the same order as the same unit picked today.

## 0.338.3 (2026-12-16)

### Patch Changes

- a2c53eb: [battles] Tournament battlefields now follow Games Workshop's December 2026 layout revision; a battle still in setup on a revised layout offers its new deployment, and a battle already begun keeps its deployment.
- f058d6f: [battles] A battle without lists on a revised layout now keeps Start battle off until you use the updated layout, instead of refusing to start.
- aac4680: [simulator] Matchups and grades now count the healing that VS Data v0.1.17 adds for many datasheets, and the Dreadknight Champion now fights with Surge of Wrath.
- 3ad5ade: [rosters] The Deathwing Strikemaster's Tactical Precision and the Fire Raptor Gunship's Strafing Run now show their summaries.
- 3ad5ade: [simulator] Combat estimates now give a unit led by a Deathwing Strikemaster Lethal Hits from its Tactical Precision, and no longer give them to a Deathwing Strikemaster fighting alone.

## 0.338.2 (2026-12-16)

### Patch Changes

- f240d58: [rosters] A unit built from VS Data now exports to BattleScribe with the abilities its datasheet shows.
- a169078: [rosters] A keyword a unit's wargear gives it, such as a Marker Drone's Markerlight, now shows as one of its keywords instead of as an ability.

## 0.338.1 (2026-12-16)

### Patch Changes

- e14f300: [simulator] A unit built from VS Data now fights with the weapons, abilities and saves VS Data prints for it, in the order its datasheet prints its weapons, and attacks on Knights and Titans built from VS Data now resolve. A Greater Blight Drone, Tarantula Sentry Battery, Battlesuit Veteran or Damned Legionnaires unit built from VS Data now fights with the profiles VS Data prints where the old catalogue misprinted or left them out. A Terrax-pattern Termite built from VS Data now fires its two combi-weapons.

## 0.338.0 (2026-12-16)

### Minor Changes

- ec97da7: [assistant] Assistants can now work out what it takes to destroy a unit by sending several of your units at it in order, each attacking whatever the ones before it left standing, fielding them straight from your saved lists.

## 0.337.1 (2026-12-15)

### Patch Changes

- 4ad20b7: [rosters] A deployment board kept in the roster editor no longer brings back units placed on a layout that has since been updated, **New** on a plan whose layout changed keeps the units you placed since, and a saved plan's models return once the current layout loads.

## 0.337.0 (2026-12-15)

### Minor Changes

- 74b1145: [rosters] With Whole unit on, the deployment planner's shade now covers only the ground none of the selected unit's models can see.

### Patch Changes

- 376c1d9: [rosters] Planning a deployment, each opponent's force disposition is now a card naming the primary mission it gives you, in a narrower dialog.
- 74b1145: [rosters] The deployment planner's shade switch and Whole unit / One model toggle now sit in one strip along the top of the board that stays in view as you scroll it, next to the selected unit's name.
- 41a70a5: [rosters] The deployment planner's sight shade appears faster, most of all for large units.
- 74b1145: [reference] Terrain footprint outlines are now drawn just inside their edge, so a base that touches the line really stands on the terrain.

## 0.336.2 (2026-12-15)

### Patch Changes

- 43d22da: [rosters] A saved deployment plan whose layout has been revised since now says so and opens on an empty board, instead of putting your models back where the old terrain or zones stood.

## 0.336.1 (2026-12-15)

### Patch Changes

- 065ee73: [rosters] In the deployment planner, picking up another unit no longer scrolls the dialog away from the board.
- 065ee73: [rosters] In the deployment planner, the shade of what a model can't see now follows it while you drag it.

## 0.336.0 (2026-12-15)

### Minor Changes

- c731ec0: [rosters] In the deployment planner, dense terrain walls now block a model's sight from any side, even when it stands in their ruin.
- c731ec0: [rosters] In the deployment planner, a model left standing on another model or partway through a terrain wall is now ringed, so you can see it can't be set up there.

### Patch Changes

- 048795f: [rosters] In the deployment planner, a model whose base stands partly on a ruin now sees past that ruin, as one standing in its middle does.

## 0.335.5 (2026-12-15)

### Patch Changes

- 7a070e2: [assistant] When an assistant looks up a datasheet, it now reads each wargear option with every limit on it, such as how many models can take it at each unit size, instead of an empty entry.

## 0.335.4 (2026-12-15)

### Patch Changes

- 0da74b3: [simulator] The simulator from a roster, a battle or a group now works like the simulator page, so either side can take any unit from any roster you can open, with the roster or battle you came from listed first.

## 0.335.3 (2026-12-15)

### Patch Changes

- 227378b: [assistant] An assistant comparing enhancements now weighs a unit's Detachment upgrade as one of the choices instead of keeping or losing it quietly, names the Detachment behind each one, and is told when a saved list holds two Detachments it can't take together.

## 0.335.2 (2026-12-15)

### Patch Changes

- bc80ca0: [simulator] A unit built from VS Data now fights with the abilities its wargear gives it and the characteristics its wargear and leader change, on lines of their own for the models that bear them.
- f682aee: [rosters] A unit built from VS Data now shows its datasheet as VS Data prints it, with one stat line per profile, VS Data's names and base sizes, and who it can lead or join from VS Data's records.
  [rosters] Ability alerts you saved on a unit before its datasheet came from VS Data keep firing where VS Data prints that ability under another name or type, as a Knight's Bondsman or a Damaged bracket.
- 4b98ef3: [rosters] An exported list marks an invulnerable save that holds only against some attacks as "5+*", as BattleScribe does, instead of leaving it out.
  [rosters] Datasheets built from VS Data show a Lone Operative range, every base a stat line stands for, and each unit a character can join under every role it joins it in.

## 0.335.1 (2026-12-15)

### Patch Changes

- 472968b: [assistant] An assistant simulating a fight is now told when the Detachments it fields cost more Detachment points than the battle size allows, instead of getting estimates for a list that can't be played.

## 0.335.0 (2026-12-15)

### Minor Changes

- e832835: [assistant] When an assistant sets your list against another, it can now switch on Detachment rules and stratagems for a whole army, play the fight in conditions such as a charge, and rank targets by the share of a unit's wounds or points an attack removes, and it hears which units each rule reached and which modifiers changed nothing.

## 0.334.1 (2026-12-15)

### Patch Changes

- 322a249: [assistant] An assistant that adds a unit with a model, option or wargear id the unit doesn't have is now told that id and the ones to use instead, rather than told a saved choice is no longer available.

## 0.334.0 (2026-12-15)

### Minor Changes

- 3fd2413: [assistant] An assistant can now simulate a unit under several Detachments at once, so the stratagems of each apply together.

### Patch Changes

- 3fd2413: [assistant] An assistant simulating a fight now hears which Detachment upgrade each unit holds, and is told when it names one the unit can't take instead of having it quietly left out.

## 0.333.1 (2026-12-15)

### Patch Changes

- b764fd0: [assistant] When an assistant simulates a fight, a phase re-roll that undoes the All one is no longer listed among the modifiers that changed nothing, and an All modifier that a phase replaces is now listed even when the attacker has no weapons for the other phase.

## 0.333.0 (2026-12-15)

### Minor Changes

- 9566075: [assistant] An assistant can now leave chosen weapons out of a simulated fight, so a unit with a rule the simulator can't calculate still gets an estimate without that weapon.

### Patch Changes

- 9566075: [assistant] An assistant can now simulate a damaged unit whose models carry different wargear by saying how many of each loadout fell.
- 6e046ed: [simulator] Optimize now finds the best loadout without the weapons you switched off, and they stay off once it applies that loadout.

## 0.332.0 (2026-12-15)

### Minor Changes

- a020021: [assistant] An assistant can now simulate a fight with a unit straight from a saved list, fielded with its leaders, wargear, enhancement and Detachments as saved.

## 0.331.1 (2026-12-15)

### Patch Changes

- 696357b: [assistant] An assistant asking for a mission matchup without both Force dispositions now gets the list to choose from instead of an error.
- 696357b: [assistant] When an assistant simulates a fight, it now hears which modifiers changed nothing and why, which units fought with their datasheet's default wargear instead of a saved loadout, and that Command Re-roll counts once it's spent.

## 0.331.0 (2026-12-15)

### Minor Changes

- 4513936: [assistant] An assistant can now read just the part of a large reference record it needs, such as a terrain layout's objective markers without its terrain shapes or one layout of a deployment, so long records no longer overflow what it reads at once.

## 0.330.7 (2026-12-15)

### Patch Changes

- a348b02: [rosters] You can save a roster's deployment plan to your account, and the planner reopens on the layout you last saved, with every model where you left it.

## 0.330.6 (2026-12-15)

### Patch Changes

- b04d09e: [assistant] When an assistant finds the best wargear for a unit, it now gives the unit's size and datasheet with it, so adding that loadout to a list keeps the unit at the size it was tested at instead of adding models.

## 0.330.5 (2026-12-15)

### Patch Changes

- c1238ca: [rosters] The deployment planner keeps each placement on the unit it was placed on: a squad added in place of a deleted identical one no longer takes its spot, a copy of the roster saved in another tab starts the plan over instead of moving placements onto other units, and a placement the planner no longer shows no longer blocks Place all or Clear.

## 0.330.4 (2026-12-15)

### Patch Changes

- c9234d2: [assistant] An assistant that saves your roster is now told when the saved list doesn't hold every unit it sent, instead of being told the save worked, and learns whether it made a new roster or changed the one it named.

## 0.330.3 (2026-12-15)

### Patch Changes

- 252fa1f: [assistant] An assistant trying a change on a saved roster now hears which units its change removed or replaced, and an assistant's change or save is refused if the roster was edited since the assistant last read it.

## 0.330.2 (2026-12-15)

### Patch Changes

- 3e6d252: [assistant] When an assistant lists the units an army can take, a unit only VS Data defines, such as the Blood Angels Chaplain with Jump Pack, now comes with its keywords, models, points and the units it can lead instead of blank.
- fd09a38: [rosters] The deployment planner can shade the ground a selected model can't see, with terrain footprints blocking sight.
- 111f50e: [simulator] Weapon abilities a datasheet only explains, such as The Twin Lance's Sustained Hits and Ignores Cover, no longer show among the rules the simulator can't calculate.
- 111f50e: [simulator] Shooting with a Harpooned weapon, such as the Norn Assimilator's Toxinjecter Harpoon, is now calculated, and assistants are told its bonus to a later charge roll isn't included.

## 0.330.1 (2026-12-15)

### Patch Changes

- 6332c61: [reference] Enhancements now say who can take them, such as a CHARACTER that is not an EPIC HERO, on detachment pages and for assistants, where the summary named only the keywords the bearer needs.

## 0.330.0 (2026-12-15)

### Minor Changes

- 08c5db0: [rosters] You can plan a roster's deployment on a mission's terrain layout from the roster editor's menu.

## 0.329.2 (2026-12-15)

### Patch Changes

- 1611ddc: [assistant] An assistant searching the rules for one faction now finds that faction's army rules, such as Combat Doctrines for Blood Angels or Drones for T'au.
- 287508c: [rosters] Show the points a combined wargear option adds, such as a Dreadknight's "Heavy incinerator and Heavy psycannon", in the builder and to agents, as the list total already charged them.
- 78cc44b: [simulator] Combat Doctrines and other rules that only change what a unit may do, or its Move, Leadership or Objective Control, no longer show as rules the simulator can't calculate.
- 78cc44b: [simulator] T'au units no longer list the Drones army rule as not calculated, since each drone a unit fits is read by its own rule.

## 0.329.1 (2026-12-15)

### Patch Changes

- e2d5652: [assistant] When an assistant looks up a transport's datasheet, it now reads what the transport can carry instead of an empty capacity.

## 0.329.0 (2026-12-15)

### Minor Changes

- 3a5add8: [app] Give public supporters, whether through GitHub Sponsors or Ko-fi, the Supporter role on the Discord server.

## 0.328.0 (2026-12-14)

### Minor Changes

- c744631: [app] Show the supporter badge for public Ko-fi supporters whose linked Discord account they connected on Ko-fi.

## 0.327.7 (2026-12-14)

### Patch Changes

- efa1d94: [simulator] The simulator you open from a roster or a battle now has one unit picker per side too, which can switch that side to its whole roster or to another list.

## 0.327.6 (2026-12-14)

### Patch Changes

- d6f8f85: [reference] Mobile now opens the rule that gives it meaning on reference datasheets too, and in the roster builder it shows that rule again above what added it.

## 0.327.5 (2026-12-14)

### Patch Changes

- f6ce88d: [app] Your collection keeps each army's wishlist and suggestions in one folded line, two to a row on wide screens, and each datasheet you own shows a small Want more button instead of a Wanted counter.

## 0.327.4 (2026-12-14)

### Patch Changes

- 536b4c3: [rosters] Mobile now shows the rule that gives it meaning, as on White Scars units with Skilled Riders.

## 0.327.3 (2026-12-14)

### Patch Changes

- 50a9024: [rosters] A keyword a unit's wargear grants now shows as a blue granted chip, and its tooltip explains the rule that grants it.

## 0.327.2 (2026-12-14)

### Patch Changes

- 8fdbc88: [simulator] Plague Drones' Death's Heads now fight in the combat simulator instead of being left out.
- 8fdbc88: [simulator] Units led by Kayvaan Shrike or Junith Eruita now fight with the Stealth their leader gives them.

## 0.327.1 (2026-12-14)

### Patch Changes

- 9de164c: [simulator] Each side now has one unit picker, which can also switch that side to a whole roster or the benchmark targets.

## 0.327.0 (2026-12-14)

### Minor Changes

- 989a40b: [app] Your collection now shows each army in one place: the models you want sit on each datasheet under owned, built and painted, and suggestions from your battles and other players fold into one line under the army.

## 0.326.13 (2026-12-14)

### Patch Changes

- 2cee806: [rosters] The keywords on a roster unit's datasheet now sit under a Keywords heading, like its other sections.
- 692414a: [rosters] A keyword a unit's wargear grants, such as a Marker Drone's Markerlight, now shows among the unit's keywords, marked with what added it, instead of as an ability with no description.

## 0.326.12 (2026-12-14)

### Patch Changes

- dea1fc2: [battles] Rosters with an odd custom points budget can be added to a battle again.

## 0.326.11 (2026-12-14)

### Patch Changes

- a23b6fa: [rosters] Tyranids SYNAPSE units, such as the Neurotyrant and the Swarmlord, now show Synapse's +1 Strength on their melee weapons in the roster editor.

## 0.326.10 (2026-12-14)

### Patch Changes

- bd8c642: [rosters] Pox Riders, the Deathwing Strikemaster, the Commander in Crisis Battlesuit and XV9 Hazard Battlesuits you add are now built from VS Data, like most units.

## 0.326.9 (2026-12-14)

### Patch Changes

- 567ccca: [battles] An alert set on a unit only VS Data defines now counts on its card and fires in battle.

## 0.326.8 (2026-12-14)

### Patch Changes

- c4c19ef: [rosters] A unit only VS Data defines now shows its faction keywords apart and its models' base size, as other datasheets do.

## 0.326.7 (2026-12-14)

### Patch Changes

- e04ff82: [app] On an iPad with a mouse or trackpad, letting go just off a button no longer gives a haptic when the button does nothing.

## 0.326.6 (2026-12-13)

### Patch Changes

- bc9d29a: [app] On a phone, a tap's haptic now comes as your finger lifts, without waiting for the screen to respond.
  [app] On a phone, swiping back while a screen you returned to is still loading no longer leaves it in the way.

## 0.326.5 (2026-12-13)

### Patch Changes

- aa1a58c: [rosters] A unit only VS Data defines, such as an Ork Legends unit, now prints the army rules its datasheet prints, such as Waaagh!.

## 0.326.4 (2026-12-13)

### Patch Changes

- e6ebf9f: [app] On a phone, a link back to a screen you left at its top shows that screen at once, while it refreshes behind it.

## 0.326.3 (2026-12-13)

### Patch Changes

- 13de1e4: [app] On a phone, Back and the back swipe show the screen you return to at once, while it refreshes behind it.

## 0.326.2 (2026-12-13)

### Patch Changes

- 5fabf4c: [reference] Damaged abilities now show the wounds remaining they apply at, as the datasheet prints them.
- 775ea42: [rosters] The Red Terror you add is built from VS Data again, now that its Gaping maw has its AP there.
- 5fabf4c: [simulator] The Red Terror's Gaping maw now fights in the combat simulator instead of being left out.
- c2aaf37: [reference] The Indirect Fire summary now says what the ability lets a unit do.

## 0.326.1 (2026-12-13)

### Patch Changes

- f354f1c: [app] On a phone, a tab you have already opened shows its last screen the moment you tap it, while the screen refreshes behind it.
- aeea30a: [app] In the iPhone app, switching back to a tab no longer flashes the screens on the way to the one you left it on.

## 0.326.0 (2026-12-13)

### Minor Changes

- 448f45d: [app] Links to groups, tournaments, battle and friend invites, and every other page now show a picture of what they lead to when shared in a chat, instead of the general Praetorium card.

## 0.325.8 (2026-12-13)

### Patch Changes

- 2592f0b: [rosters] Selecting rosters in the library now puts the checkbox on the left, outlines the rosters you've ticked, keeps the selection bar floating at the foot of the screen with one box to tick or clear them all, and adds Select to each roster's menu so you don't have to scroll back to the top.
- 208a5db: [rosters] Tags… now shows every tag as one checklist you tick and untick, Manage tags keeps rename, merge and delete in each tag’s ⋮ menu, and New tag outlines the rosters you pick.

## 0.325.7 (2026-12-13)

### Patch Changes

- e0701bf: [app] In the phone app, a unit's full datasheet opens over your roster, and Rosters or Back takes you straight back to the roster with its loadout still open.

## 0.325.6 (2026-12-13)

### Patch Changes

- 48e2642: [app] On a phone, a datasheet opens sooner, drawing its characteristics and weapons straight away and the sections below them a moment later.
- e4b798a: [assistant] The reference API and AI assistants no longer get the deprecated `textSources` links to upstream rules files; a rule with no summary now carries its name and numbers alone.

## 0.325.5 (2026-12-13)

### Patch Changes

- fb0bb5f: [rosters] New Hell's Last, Canoptek Tomb Sentinel, Canoptek Tomb Stalker, Librarian on Bike, Librarian with Jump Pack, Enthroned Agent, Martial Agent and Ghost Warrior picks build from VS Data, as their remaining differences from the catalogue are now settled.

## 0.325.4 (2026-12-13)

### Patch Changes

- 7eb5707: [rosters] On a phone, a played army's buttons in Discover now fit on one row beside its counts.
- bf14999: [rosters] When your saved lists cannot load, Save buttons wait instead of offering to save a list you already saved.
- 5962154: [rosters] A save that fails while offline no longer leaves its button showing Saved.
- bf14999: [rosters] When more saved lists fail to load, Saved says so and offers to try again.
- bf14999: [rosters] Removing a list from Saved with the keyboard moves focus to the next list instead of losing it.

## 0.325.3 (2026-12-13)

### Patch Changes

- c210938: [rosters] Blightlord Terminators you add are now built from VS Data, like most Death Guard units, and The Red Terror you add takes its catalogue datasheet again, so the combat simulator counts its Gaping maw.

## 0.325.2 (2026-12-13)

### Patch Changes

- d50ebda: [app] On the phone app, switching back to a tab you left on a deeper screen, such as a datasheet, now returns to it much faster.

## 0.325.1 (2026-12-13)

### Patch Changes

- 1d2571d: [reference] The Daemon of Blood, Daemon of Change, Daemon of Excess and Daemon of Plague summaries now say which keywords and characteristics each gives, in place of a Shadow Legion rule they repeated.

## 0.325.0 (2026-12-13)

### Minor Changes

- e95e534: [rosters] Save a list from Discover, or someone else's roster, to find it under the new Saved tab on Rosters without making a copy.

## 0.324.54 (2026-12-13)

### Patch Changes

- 88c620d: [reference] Strategic Commander under a faction's abilities now shows its rule when you open it, instead of an empty panel.

## 0.324.53 (2026-12-13)

### Patch Changes

- e71831b: [simulator] The loadout search now tries every wargear choice the list builder accepts, such as two plasma pistols in a Vanguard Veteran Squad with Jump Packs, which it used to skip.

## 0.324.52 (2026-12-13)

### Patch Changes

- 2fa8910: [app] On a phone, Battles and Rosters show up sooner when you switch to them, drawing the first cards straight away and the rest a moment later.

## 0.324.51 (2026-12-13)

### Patch Changes

- 80378fb: [app] On a phone, tabs you haven't opened yet now open faster, and going back to a deeper screen in a tab is quicker in the iPhone app.

## 0.324.50 (2026-12-13)

### Patch Changes

- 9d2287d: [simulator] Once-per-battle and other chosen abilities that last one phase, such as The Emperor's Shield, now count in only one phase of the combined shooting and fight estimate: the fight, unless you pick Used in shooting.

## 0.324.49 (2026-12-13)

### Patch Changes

- abb6a37: [simulator] Bonuses for every few models in a unit, as the Warphead's and Wurrband's, now count the unit's models, and Inquisitor Coteaz's Malefic Wardings save now counts against Daemon attacks; against Psychic attacks it isn't counted yet.

## 0.324.48 (2026-12-13)

### Patch Changes

- 0524891: [rosters] On a phone, a unit with a long name keeps its compact loadouts, custom name and note, and model photos buttons under a ⋯ menu, so the name has room.

## 0.324.47 (2026-12-13)

### Patch Changes

- c7e9578: [rosters] Roster pages on phones start scrolling with your finger right away instead of pausing while the page loads.

## 0.324.46 (2026-12-13)

### Patch Changes

- a66db7b: [simulator] The combat simulator now calculates The Red Terror's melee attacks instead of refusing its Gaping maw.

## 0.324.45 (2026-12-13)

### Patch Changes

- 2facab3: [app] On a phone, ruled lists, rows and tables inside dialogs, drawers and the roster editor's panes run to their edges, with each row's text kept on the padding.

## 0.324.44 (2026-12-13)

### Patch Changes

- 222766a: [rosters] A roster's grade now counts what a unit's abilities always add to its charge rolls, such as Sigismund's Heir, in that unit's chance to charge.
- 680d5f5: [rosters] New Exalted Champion, Sorcerous Champion, Plague Lord, Plague Sorcerer, Champion of Excess, Excruciator, Flawless Champion and Hyperscientist picks build from VS Data, as their Crucible of Champions datasheets now match.
- 41b66b5: [reference] A Detachment's Enhancements and Upgrades show their VS Data summaries and link the rules those name, and a list's Strategic Reserves check reads each Enhancement from VS Data.

## 0.324.43 (2026-12-12)

### Patch Changes

- fc5317b: [simulator] A once-per-battle ability that lasts one phase, like Lion El'Jonson's The Emperor's Shield, now counts in one phase only in the combined estimate and Optimize, the phase you pick.

## 0.324.42 (2026-12-12)

### Patch Changes

- 1e04d54: [app] On a phone, ruled lists across the app, from the home page and roster library to groups, events, profiles and the reference pages, run to the screen's edges like the header above them.

## 0.324.41 (2026-12-12)

### Patch Changes

- 8bc66e8: [rosters] New Blightlord Terminators offer the plague spewer and close combat weapon only in a unit of 3 models again, as the datasheet says.
- 0784e79: [rosters] New Hell's Last, Canoptek Tomb Sentinel, Canoptek Tomb Stalker, Librarian on Bike and Librarian with Jump Pack picks build from the catalogue again until their VS Data sheets are checked.

## 0.324.40 (2026-12-12)

### Patch Changes

- 5c8c25a: [reference] A Detachment's rules show VS Data's summary, or the catalogue's words where it prints the rule, and no longer fall back to Game Datacards' card text.

## 0.324.39 (2026-12-12)

### Patch Changes

- 5466d38: [rosters] Units now show the Leadership, Wounds, Move and Objective Control that Mechanicus Locum, Flowing Flesh, Infernal Speed and Travelling Players set, and the longer pulse carbine range the Pulse Accelerator Drone gives.
- 5466d38: [reference] Warhammer Legends datasheets now show their own abilities, including the Transport rule of each transport that prints one.
- 5466d38: [reference] The Terrax-pattern Termite and nine Warhammer Legends fortifications now show which models they can carry.

## 0.324.38 (2026-12-12)

### Patch Changes

- 811f882: [rosters] Legends and Crucible datasheets that VS Data now copies exactly, such as Pox Riders, the Commander in Crisis Battlesuit and the Hyperscientist, can be added to lists again.

## 0.324.37 (2026-12-12)

### Patch Changes

- d8faad4: [rosters] Units now show the abilities that Beacon Angelis and Prelude Performer give them.

## 0.324.36 (2026-12-12)

### Patch Changes

- 8479509: [battles] A battle army fielded on MFM 1.6 opens its roster as unit cards with the points it was fielded at, not as plain text.

## 0.324.35 (2026-12-12)

### Patch Changes

- 7730ff3: [rosters] A model with the Eagle’s Eye Enhancement now shows its extra Wound.
- 35cc8f2: [rosters] Units now show the abilities that Martial Signatum Amplificator, Battalion Commander, Transoracular Dyad Wafers and Cybinfernal Font give them, and Artillery Support, Noospheric Transference and Blood Tithe name the option that gives theirs.
- b5ff3b5: [simulator] The simulator offers the 3+ invulnerable save of The Emperor’s Shield and the 4+ invulnerable saves of the Onager Dunecrawler’s Emanatus Force Field and the Defence Lines against ranged attacks.
- 7730ff3: [battles] Battles remind you when the Enhancements Falsehood, Akshur’s Binding Runes, Doomseer’s Amulet, Herald of Triumph, Dêlvewerke Navigator, Mortality Shroud and Vanguard Intellect come into play.

## 0.324.34 (2026-12-12)

### Patch Changes

- 6024c8c: [rosters] Acastus Knights, Imperial and Chaos, are CHARACTERs and can be your Warlord, as the December errata says.
- fa784aa: [rosters] Damned Legionnaires you add now are the Codex: Space Marines unit of 10, with spectral weapons, a blazing blade for the Sergeant and a Legionnaire banner; lists that already hold the old unit keep it as it was.
- 37e68e9: [rosters] Commissar Graves and Commissar Yarrick are COMMISSARs, Kaius Konorius is IMPERIUM, and every Heavy Intercessor of a Talonstrike Kill Team can take plasma exterminators, as the December errata says.

## 0.324.33 (2026-12-12)

### Patch Changes

- edac986: [rosters] A Decimator can now trade each butcher cannon for a hellflamer and a decimator claw, and newly added Furies, Giant Chaos Spawn and Spined Chaos Beasts ask which god they swear to and take that god's keyword.
- c1e821f: [rosters] In Hearthfyre Arsenal, every Leagues of Votann character can now take Graviton Vault and a Brôkhyr Iron-master can take Mantle of Elders, as the December 2026 errata allows.
- 4261e9b: [rosters] A Succubus can now take Prelude Performer and Carnifexes Enhanced Senses, as the December 2026 errata allows, Atalan Jackals field up to 10 models, and Grot Tanks take their additional weapon as a wargear choice.

## 0.324.32 (2026-12-12)

### Patch Changes

- c3623b9: [rosters] A list holding a datasheet the current rules retire, such as a Tactical Squad, Devastator Squad, Suppressor Squad or Death Company Intercessors, now shows it as no longer available so you can choose another unit.
- 8b71607: [battles] In a battle from before Praetorium saved each rule's record with it, an alert or combat label for a Detachment rule, Enhancement or a rule another unit brings may now show by its name alone.
- c3623b9: [rosters] Pox Riders, Wolf Guard Battle Leader in Terminator Armour, Commander in Crisis Battlesuit, XV9 Hazard Battlesuits and Heavy Gun Drones are no longer offered until they can be built exactly, and a list that holds one shows it as no longer available.

## 0.324.31 (2026-12-12)

### Patch Changes

- 69a009c: [app] Roster and battle cards, the home leaderboard and a roster shown as a list now sit in ruled lists like the rest of the app, without rounded boxes around them.

## 0.324.30 (2026-12-12)

### Patch Changes

- 293c320: [reference] A Detachment's page and a printed list link the rules its Stratagems name, such as Lethal Hits, as VS Data records them.

## 0.324.29 (2026-12-12)

### Patch Changes

- e82a928: [assistant] An AI assistant connected to Praetorium is now told that each rule summary it reads is VS Data's, and to credit it by the publications it cites.

## 0.324.28 (2026-12-12)

### Patch Changes

- d71fe15: [simulator] Changing a model count in the simulator's weapon editor keeps each weapon's odds in place while they update, so the rows no longer jump.

## 0.324.27 (2026-12-12)

### Patch Changes

- d4b1892: [rosters] A datasheet now prints a weapon on a line for each kind of model that carries it, where two kinds carry the same number, instead of showing only one of them.

## 0.324.26 (2026-12-12)

### Patch Changes

- a0144eb: [battles] When part of an attached unit is marked standing again and another part is destroyed, what is left keeps the in-battle pick the unit showed instead of going back to an older one.
  [battles] A pick made for part of an attached unit in one battle no longer shows on that unit in a later battle of the same list.

## 0.324.25 (2026-12-12)

### Patch Changes

- caa4340: [rosters] A unit whose models swap a shared weapon for one that can't be matched yet no longer shows the weapon they gave up for each of them.

## 0.324.24 (2026-12-12)

### Patch Changes

- 6ad59e6: [rosters] A Kinhost Commander, Living Ancestor or Steeljack Elder imported with the Autoch-pattern bolter as its ranged weapon now builds from the current datasheet, and that bolter shows in the combat simulator.

## 0.324.23 (2026-12-12)

### Patch Changes

- b5525f7: [battles] Once an attached unit's Bodyguard is destroyed, each Leader left standing keeps its own Order and other in-battle picks instead of sharing them with the other Leader.

## 0.324.22 (2026-12-12)

### Patch Changes

- d08ac01: [rosters] A Kinhost Commander, Living Ancestor or Steeljack Elder imported with the Autoch-pattern bolter as its pistol now builds from the current datasheet, and that pistol shows in the combat simulator.

## 0.324.21 (2026-12-12)

### Patch Changes

- 0fd6f96: [rosters] A unit whose wargear choice can't be matched yet now shows every weapon it carries on its datasheet, including the ones that choice gives.

## 0.324.20 (2026-12-12)

### Patch Changes

- 86d59cd: [rosters] A Leader can no longer join a unit the current rules have no datasheet for, such as a Tactical Squad, a Devastator Squad or Death Company Intercessors: a list that attaches one now shows an attachment error, and the Leader's datasheet no longer names it.

## 0.324.19 (2026-12-12)

### Patch Changes

- ce762cc: [battles] Battles remind you when Devastating Charge, Flying Horror, Horrifying Visage and Terminatus Assault make enemy units take Battle-shock tests.
- ce762cc: [rosters] The Exalted Champion and Sorcerous Champion's ranged Combi-bolter shows its printed BS2+ S4 AP0 line.
- ce762cc: [rosters] A Death Rider Commissar can join Death Riders beside Lord Marshal Dreir or Lord Solar Leontus.
- ce762cc: [rosters] Troupe units in Ghosts of the Webway and Serpent's Brood armies always get the Battleline keyword from Travelling Players.
- ce762cc: [simulator] The simulator offers Vanguard Assault's +1 Attack for Vanguard Veterans with Jump Packs that charged.
- ce762cc: [rosters] A Kinhost Commander, Living Ancestor or Steeljack Elder saved with the Autoch-pattern bolter as its pistol asks you to pick that pistol again.

## 0.324.18 (2026-12-11)

### Patch Changes

- 29fa77a: [rosters] Twenty-model Cadian Shock Troops imported with special weapons or a vox-caster now keep that wargear when they build from the current datasheet.

## 0.324.17 (2026-12-11)

### Patch Changes

- 47fbb59: [rosters] An alert saved on a leader's granted ability that a led unit already has, such as Condemnatory Psalms on Seraphim led by a Canoness with Jump Pack, shows on that unit's own copy again, so you can change or remove it there.

## 0.324.16 (2026-12-11)

### Patch Changes

- 0d65016: [rosters] Imported lists with a squad whose models all take one weapon choice, such as Boyz with two Nobs, now bring that squad in on the current datasheet like the rest of the list.

## 0.324.15 (2026-12-11)

### Patch Changes

- 363afbf: [rosters] The roster editor's datasheet now shows the rules text of Transhuman Strategist and Combat Doctrines on Dark Angels and other chapter units.
- a718f01: [reference] Datasheets now say when a Leader can join a unit that already has another Leader, as a Biologus Putrifier can with Plague Marines.

## 0.324.14 (2026-12-11)

### Patch Changes

- 789bcfa: [rosters] A led unit's datasheet no longer shows a second chip for an ability its leader's rule grants when the unit already has that ability, such as Condemnatory Psalms on Seraphim led by a Canoness with Jump Pack.

## 0.324.13 (2026-12-11)

### Patch Changes

- cd66d9e: [rosters] Abilities that a unit's or its leader's rules grant, such as Mortal Sorcery and Condemnatory Psalms on a led unit, show their rule text on datasheets.

## 0.324.12 (2026-12-11)

### Patch Changes

- b38056f: [rosters] The Detachment filter on My rosters and player profiles now lists each detachment under its faction, as Discover does.

## 0.324.11 (2026-12-11)

### Patch Changes

- 2d90358: [rosters] A unit's wargear ability that its datasheet prints twice, such as a Captain's Relic Shield, now shows once on the unit in the list builder and in its Tabletop Simulator roster file.

## 0.324.10 (2026-12-11)

### Patch Changes

- 5d6af64: [app] Search now finds rules by what they say and lists them first, so searching a keyword such as Towering opens on Plunging Fire.

## 0.324.9 (2026-12-11)

### Patch Changes

- 4eb5724: [rosters] Feel No Pain or Deadly Demise that wargear gives only some models in a unit, such as one Tri-lobe Vector's Gifted with Infection, now shows on the unit again, marked with how many of its models have it, and a Tabletop Simulator roster file starts such an ability's text with which models have it, as "Only on 1 of 3 models.".

## 0.324.8 (2026-12-11)

### Patch Changes

- ae0e7df: [app] You can now support Praetorium with a one-off or monthly donation on Ko-fi, by card or PayPal, without a GitHub account.
- cc62f3c: [rosters] Abilities a Detachment grants, such as Encircling Jaws, Roar of Mork and Lord of Deceit, show their rule text on datasheets.

## 0.324.7 (2026-12-11)

### Patch Changes

- c63bac6: [rosters] An older saved list whose Crucible Reliquant Knight, Inspiring Devotee or Militant Commander takes Absolver of Sin now reads that specialism's Leader ability as Absolver of Sin, the unit's own rule naming the one unit it can join.

## 0.324.6 (2026-12-11)

### Patch Changes

- 1db5f82: [rosters] Importing a list from the official app now keeps every piece of wargear on a unit that takes a Detachment upgrade, so a Vanguard Veteran's combat shield no longer comes in as a pistol.

## 0.324.5 (2026-12-11)

### Patch Changes

- 53d2aca: [rosters] A Harpy printed with a twin stranglethorn or twin heavy venom cannon imports with that cannon, and exports name it as the current rules do.

## 0.324.4 (2026-12-11)

### Patch Changes

- 709398d: [assistant] When an assistant saves a roster with a Warlord, Enhancement or wargear choice the unit doesn't offer, the save now fails and names the unit instead of quietly leaving the choice out.

## 0.324.3 (2026-12-11)

### Patch Changes

- 46bb7d3: [battles] The help now says which parts of a battle on a retired rules version still show it as played and which use the current rules.

## 0.324.2 (2026-12-11)

### Patch Changes

- a0ec839: [app] A unit's custom name and note now open from a button at the top of its pane, so its stats no longer move down while you build.

## 0.324.1 (2026-12-11)

### Patch Changes

- 288db6c: [app] Your roster library now shows more rosters as you scroll, instead of a Show more rosters button.

## 0.324.0 (2026-12-11)

### Minor Changes

- 1145083: [rosters] Your collection under a roster now shows a bar of painted, to paint, to build and short models without opening, lists only the datasheets that still need something, and adds everything the list is short to your wishlist in one tap.

## 0.323.12 (2026-12-11)

### Patch Changes

- 8037e90: [rosters] An ability a Detachment gives a unit, such as Strategic Commander on a Nekrosor Ammentar in the Cursed Legion, now shows its rule when you hover it, and a faction ability given this way sits with the unit's other faction abilities.

## 0.323.11 (2026-12-11)

### Patch Changes

- 4b58175: [assistant] An AI assistant connected to Praetorium now explains your battle alerts as your battle screen does, and names the published record behind each rule summary, Detachment and points value it quotes to you.

## 0.323.10 (2026-12-11)

### Patch Changes

- 28a40a0: [battles] A battle alert for Strategic Commander now shows its rule's summary instead of its name alone.

## 0.323.9 (2026-12-11)

### Patch Changes

- e930001: [reference] The Pantheon of Woe's Cosmic Distortion lists the Singularity Matrix at +45 points.
- e930001: [reference] Nine transports' capacity rules name their passengers' keywords as their datasheets print them, such as a Ghost Ark's NECRON WARRIORS.
- fb515c0: [rosters] Imperial Knights models in a Freeblade Company get Feel No Pain 6+ from Knights of Legend.

## 0.323.8 (2026-12-11)

### Patch Changes

- a790700: [rosters] Importing a list from the official app after a field manual changes its points no longer flags each repriced unit as a choice to check; the review says the list carries the app's older points instead.

## 0.323.7 (2026-12-11)

### Patch Changes

- 9ec6b3d: [rosters] Show as list, Compact loadouts and Group attached units are now each one setting for your device that every roster follows, so an app update no longer turns Show as list back on or makes you change it on each roster.

## 0.323.6 (2026-12-11)

### Patch Changes

- 0008fc1: [rosters] A weapon a model holds more than one of now says how many in its wargear menu, so a Devilfish's twin pulse carbines read as 2× Twin pulse carbine beside the 2× Smart missile system that replaces them.

## 0.323.5 (2026-12-11)

### Patch Changes

- 8dc85de: [rosters] Cold Fervour and other switches your whole army shares are back on each unit's datasheet beside its other switches, instead of in a separate Army row, and turning one on for a unit still turns it on for every unit it reaches.

## 0.323.4 (2026-12-11)

### Patch Changes

- 472fa7a: [battles] A Warlord with Strategic Commander, such as Imotekh or a Nekrosor Ammentar in the Cursed Legion, now offers its extra command point as each battle round begins; until now the prompt never appeared.
  [rosters] A unit's datasheet now shows the abilities its Detachment gives it, such as Strategic Commander for a Nekrosor Ammentar in the Cursed Legion.
  [reference] More rules summaries now match their MFM 1.7 wording, such as Stealth abilities that only work against attackers more than 12" away.
  [battles] New battles no longer offer the New Orders Stratagem, which MFM 1.7 retires; battles set up before keep it.
  [rosters] Damned Legionnaires are now a Space Marines unit, so other Imperium armies can no longer take them.
  [rosters] Blood Angels can now take a Blood Angels Chaplain with Jump Pack.
  [simulator] A few units' combat numbers follow their updated weapon profiles, such as the Questoris Knight Magaera's reaper chainsword.
  [rosters] Crucible champions such as the Dynastic Conqueror can no longer take My Will Be Done or Warrior Strategist, which MFM 1.7 folds into Tactical Leader; a saved list holding one asks you to reselect that unit's options.
  [rosters] Space Marines armies can ally in one Deathwatch Kill Team unit and one Deathwatch Character, as MFM 1.7 sets out, instead of up to 500 points of Deathwatch, and no longer a Corvus Blackstar.
  [rosters] Black Templars Crusader Squads read their Initiates' Knives and Fists, VS Data's name for the Strength 5 melee weapon BSData calls a close combat weapon.

## 0.323.3 (2026-12-11)

### Patch Changes

- bacda40: [battles] Choosing a roster for a battle right after you edit it brings the edited army, instead of the army from before the edit.

## 0.323.2 (2026-12-11)

### Patch Changes

- ae878b6: [rosters] An ability a piece of wargear gives only the model carrying it, such as the Stealth a Tomb Blade's Shadowloom gives, now shows on the unit and counts in the simulator only when every model in the unit carries that wargear.

## 0.323.1 (2026-12-11)

### Patch Changes

- 5d995fd: [simulator] The simulator now shows the summary of a rule another unit in your list brings where it showed none, such as a Nekrosor Ammentar's Nullstone Field Generator.

## 0.323.0 (2026-12-11)

### Minor Changes

- 36aa3d9: [rosters] Home and your rosters now show one notice for all the lists a data update changed, and Got it clears it on every device until the next update, with no need to save each list.

## 0.322.2 (2026-12-11)

### Patch Changes

- 02c6de4: [rosters] A Detachment rule your whole army meets at once, such as Cold Fervour, is now one switch above your units instead of one on each datasheet, and a rule for a unit, such as an aura for NECRONS BATTLELINE units, now reaches the characters leading that unit too, with one switch for the whole attached unit.

## 0.322.1 (2026-12-11)

### Patch Changes

- 841b0a3: [rosters] A printed battle reference pack shows every army rule's summary that the faction's page shows.

## 0.322.0 (2026-12-11)

### Minor Changes

- ee2cd67: [assistant] An assistant reading a rule's summary from Praetorium now sees the publications it cites and which rules record it describes.

## 0.321.8 (2026-12-10)

### Patch Changes

- cd69528: [rosters] Filtering Discover, trending lists or the public rosters agent tool by faction or rules version finds a Space Marines, Dark Angels, Blood Angels, Salamanders or Adeptus Custodes list moved to MFM 1.7 again, and its counts include it.

## 0.321.7 (2026-12-10)

### Patch Changes

- b9aa9c8: [battles] Wargear that gives its unit Deep Strike, Infiltrators or Scouts, such as a Pathfinder Team's Recon Drone or a Crucible Craftworld Warleader's Cameleoline Cloak, now offers that deployment in battle setup.

## 0.321.6 (2026-12-10)

### Patch Changes

- 66a2ade: [rosters] A unit's loadout no longer lists a wargear rule twice when the datasheet prints it under a tag, as the Impulsor's Orbital Comms Array did.

## 0.321.5 (2026-12-10)

### Patch Changes

- c7f1578: [rosters] Offline, a list that names the current rules version prints its battle reference pack.
- c7f1578: [rosters] Offline, a list whose Detachment another army's book publishes shows its Detachment rules and prints its battle reference pack.

## 0.321.4 (2026-12-10)

### Patch Changes

- f6d8ff4: [battles] Battles played on MFM 1.6 keep their Stratagems; their armies now read on MFM 1.7, so a unit opens its MFM 1.7 datasheet and the army's summary shows MFM 1.7 points.

## 0.321.3 (2026-12-10)

### Patch Changes

- 80f81c6: [simulator] Lion El'Jonson no longer offers The Watchers, a rule the current rules version retired.

## 0.321.2 (2026-12-10)

### Patch Changes

- faca7da: [rosters] A rule's options in a datasheet's In battle row now read as what they do where the rules only number them, such as Sustained Hits 1 and Lethal Hits for Channelled Force, and keep words like "re-roll" the rule's name doesn't already say.

## 0.321.1 (2026-12-10)

### Patch Changes

- cb4acc0: [rosters] Offline, older lists of some armies show their Detachment rules and print their battle reference pack.

## 0.321.0 (2026-12-10)

### Minor Changes

- 24375ce: [rosters] A unit's datasheet now offers a switch for a rule that only holds while its condition is met, such as being within range of a friendly model, so you can see the characteristics and weapons it gives in the builder and in a battle.

### Patch Changes

- 2800234: [rosters] Searching Discover, trending lists or the public rosters agent tool by army name finds a Space Marines, Dark Angels, Blood Angels, Salamanders or Adeptus Custodes list moved to MFM 1.7 again, and the agent tool names its army.
- 7f2b654: [reference] Favourite factions and Detachments you saved on an earlier rules version show as favourites again.
- 7f2b654: [simulator] Recent simulations you ran on an earlier rules version show their factions and open on the current rules.

## 0.320.9 (2026-12-10)

### Patch Changes

- 86dc546: [rosters] Roster and battle cards have a fainter army-coloured edge that brightens on hover instead of the whole card lighting up.
- 05715d7: [reference] Rules search finds an ability by what its summary says, and opens it at that ability.

## 0.320.8 (2026-12-10)

### Patch Changes

- 5b861d5: [reference] Faction pages now list every army rule the current rules give a faction, such as the Space Marines' Librarius and Transhuman Strategist, including those its printed cards left out.

## 0.320.7 (2026-12-10)

### Patch Changes

- d1d2b05: [reference] Datasheets now show the abilities the latest rules update renames, replaces or adds, such as Tactical Leader in place of Grand Strategist and Strategic Commander on the characters that gain it.
- d6e727d: [rosters] A variant's comparison with its base now names a unit that is no longer available instead of showing a code.

## 0.320.6 (2026-12-10)

### Patch Changes

- 723baf8: [reference] Search finds a datasheet by what its Leader, Support or Damaged ability does wherever VS Data gives its unit that ability, even when its sheet shows it only as a core rule.

## 0.320.5 (2026-12-10)

### Patch Changes

- ab7a210: [rosters] A Space Marines, Dark Angels, Blood Angels, Salamanders or Adeptus Custodes list moved to MFM 1.7 shows its army, emblem and Detachment again on your rosters, the home page and wherever you choose a list.

## 0.320.4 (2026-12-10)

### Patch Changes

- 160a09b: [rosters] A unit whose Enhancement or ability lets it support a unit takes a Support place there, so its list card and print pack say Support, and its list errors name the Support place it takes.

## 0.320.3 (2026-12-10)

### Patch Changes

- 8963d32: [battles] A unit's datasheet in a battle played on an archived rules version shows its army's Detachment rules again.

## 0.320.2 (2026-12-10)

### Patch Changes

- 44fb0e9: [reference] A faction page counts each Detachment's Enhancements and Upgrades once, as many as the Detachment's own page lists.
- 44fb0e9: [reference] Detachment pages now list every rule and Upgrade the current rules give a Detachment, including those its printed cards left out.

## 0.320.1 (2026-12-10)

### Patch Changes

- 047e369: [battles] A unit that gains a command point ability from its Detachment, such as Nekrosor Ammentar's Strategic Commander in the Cursed Legion, now offers that command point during the battle.
- 047e369: [battles] A Warlord with Strategic Commander as its own faction ability, such as Imotekh the Stormlord, now offers its command point as each battle round begins.

## 0.320.0 (2026-12-10)

### Minor Changes

- ecc2658: [rosters] MFM 1.7 replaces MFM 1.6 as the rules version every saved list uses, with its points and rules, while played battles keep the rules they were played with.

### Patch Changes

- 1f29499: [simulator] Weapons that ignore cover no longer take cover away from a unit with Stealth, as MFM 1.7 rules.

## 0.319.6 (2026-12-10)

### Patch Changes

- f476069: [rosters] Exported and copied lists are now laid out like the official app's, and still import back with every join, transport, ally and enhancement.

## 0.319.5 (2026-12-10)

### Patch Changes

- 85156e1: [app] The Apps links beside your games sit on the page without a panel or a hide button, with the ChatGPT and Claude buttons black like the store badges.
- 2889a48: [events] Your events on Home show three lines, like your rosters and opponents beside them.
- ab3fcd8: [battles] Your record, win rate, rating, leaderboard place, form and most-played army now sit in a compact strip in the welcome band at the top of Home.
- 85156e1: [rosters] Your three latest rosters on Home show as small cards like the ones in your roster library.
- 43aee15: [rosters] Roster and battle cards have a slightly softer army-coloured edge.

## 0.319.4 (2026-12-10)

### Patch Changes

- 3f33a1c: [reference] Space Marines and their chapters are listed under their own Space Marines heading, on the Factions page and in every faction picker, with each heading's factions in A to Z order.

## 0.319.3 (2026-12-10)

### Patch Changes

- 2a68a58: [rosters] A shared tournament list link now previews its placing, tournament, army and points, and the army list views preview their own card instead of the site's.

## 0.319.2 (2026-12-10)

### Patch Changes

- c3944ad: [battles] Battle cards show each side's force disposition and the battlefield as soon as they appear, instead of shifting when those load a moment later.

## 0.319.1 (2026-12-10)

### Patch Changes

- 464affb: [rosters] Roster lists show each roster as a card edged in its faction's colour, a roster's variants sit inside its card, and on phones a long roster name wraps under its faction mark and points instead of squeezing into a narrow column.

## 0.319.0 (2026-12-10)

### Minor Changes

- 432a1ab: [reference] Datasheets and the army builder's loadout pane now have a Model photos button that searches for pictures of the unit's models in a new tab.

## 0.318.4 (2026-12-10)

### Patch Changes

- 678694d: [rosters] Ynnari Reavers saved or imported with a blaster or heat lance now keep that weapon when they build from the current datasheet.

## 0.318.3 (2026-12-10)

### Patch Changes

- 7a7f175: [battles] Battle cards show each player's name in their own colour again, the same on every card, the force disposition tag sits on the army line on phones, the card's border takes on both armies' faction colours, the footer sits centred under the score, and home shows up to three full battle cards per section.

## 0.318.2 (2026-12-10)

### Patch Changes

- ecbcf73: [reference] Faction, datasheet and detachment pages now keep one address that always shows the current rules, and older links that named a rules version open it.

## 0.318.1 (2026-12-10)

### Patch Changes

- ea401bc: [battles] Battle cards are calmer: each side shows its force disposition, the footer spreads what the game was played at across the card with the actions menu in its corner, short lists use a compact card, and on phones a card stacks like a scoreboard; on home, games in progress now sit under your stats.

## 0.318.0 (2026-12-10)

### Minor Changes

- 099aa0a: [rosters] On Friends, Public and Played, each filter value says how many lists it would show beside your search and other filters, and one that would show none is greyed out.

## 0.317.1 (2026-12-10)

### Patch Changes

- a1eb383: [events] A revealed list copied from a hidden-list game or tournament now uses the same readable text as a roster export and imports back with its attachments and embarked units, keeping each model's loadout for lists sealed from this release and each unit's wargear as a whole for lists sealed before.

## 0.317.0 (2026-12-10)

### Minor Changes

- d18b09d: [battles] Battle cards now set the two sides against each other in their faction colours, with each side's primary mission and detachments, how long ago the game was played, and whether it is live, unfinished, final, ended early or conceded, and in which round.

## 0.316.0 (2026-12-10)

### Minor Changes

- 004e069: [battles] On every battle list, each filter value says how many battles it would show beside your search and other filters, and one that would show none is greyed out.

## 0.315.0 (2026-12-10)

### Minor Changes

- da27575: [reference] On a faction's datasheets, each keyword says how many datasheets it would leave beside your search and other filters, and a keyword or filter that would leave none is greyed out.
- da27575: [rosters] In the roster builder's unit list, a filter that would leave no units beside your search and other filters is greyed out.

### Patch Changes

- da27575: [app] A datasheet or unit filter that is on can always be turned off, even after the list changes so that it would show nothing.

## 0.314.0 (2026-12-09)

### Minor Changes

- a000298: [rosters] On Tournament lists, a player's profile rosters and the roster choice for a battle or sealed event, each filter value says how many lists it would show beside your search and other filters, and one that would show none is greyed out.

## 0.313.2 (2026-12-09)

### Patch Changes

- 0243300: [battles] Once a leader is marked destroyed, the unit it led no longer shows that leader's abilities in the Units dialog, such as the Feel No Pain 5+ a Technomancer gives Canoptek Wraiths.

## 0.313.1 (2026-12-09)

### Patch Changes

- 025033b: [battles] Ophydian Destroyers and Skorpekh Destroyers with Plasmacytes no longer split a Destroyer into a separate Plasmacyte wound row in battle tracking.

## 0.313.0 (2026-12-09)

### Minor Changes

- c1405c3: [rosters] A roster's text export now lists each model with its own wargear, nests attached units under the unit they join, and shows embarked units, allies, upgrades, allegiances and a borrowed Force Disposition, and importing that text back rebuilds all of them.

## 0.312.0 (2026-12-09)

### Minor Changes

- 8835bec: [rosters] On Mine, each filter value and tag says how many of your lists it would show beside your search and other filters, and one that would show none is greyed out.

### Patch Changes

- 7e03822: [rosters] On Discover, a filter value you ruled out now says how many lists choosing it would show, and can be chosen, instead of showing 0 and greyed out.

## 0.311.6 (2026-12-09)

### Patch Changes

- e390ff3: [app] A filter's name stays on one line when you choose a long value, such as a named battle size, and more of the value shows before it is cut short.
- e390ff3: [app] The **Views** button is gone from the filter bars; **Customise** still keeps which filters show for each tab.

## 0.311.5 (2026-12-09)

### Patch Changes

- 8699782: [rosters] Neophyte Hybrids saved or imported with a cult icon or Neophyte Leader wargear now keep it when they build from the current datasheet.

## 0.311.4 (2026-12-09)

### Patch Changes

- 07403ff: [rosters] Decimus Kill Teams saved or imported with a storm shield on the hammer Veteran, and Cthonian Earthshakers saved or imported with Tremor shells, now keep that wargear when they build from the current datasheet.

## 0.311.3 (2026-12-09)

### Patch Changes

- 2365ce6: [simulator] A rule that sets a model's Save, such as the Kinhost Commander's Cthonian Augmentations, now gives that Save in the simulator even when it is worse than the model's own.
- 13b2976: [rosters] Forty-two more Crucible of Champions and Warhammer Legends datasheets, among them the Kinhost Commander, the Magos, the Skathach Wraithknight and the Storm Eagle Gunship, now build straight from their current wargear options.

## 0.311.2 (2026-12-09)

### Patch Changes

- 7dac766: [rosters] Crucible upgrades on 41 more datasheets show the abilities they grant and the profile changes they make, and Enhanced Augurs in the Cohort Acquisitus Detachment applies to RECON AUGURY units.

## 0.311.1 (2026-12-09)

### Patch Changes

- 616c423: [events] A finished league no longer keeps a line on the group's overview; its winner and final table stay on the League tab.
- 616c423: [events] A group's overview now keeps its most recent past hidden-list game, and the Battles tab shows the latest five battles before the past games, with the rest a click away.
- 616c423: [events] League players now get a notification when the league's last game is played, and a finished league stays under Up next for you only for organizers, who start the next one.
- 616c423: [events] Past hidden-list games now show their lists without a click, each game set apart under its own heading.
- 616c423: [events] A hidden-list game without a date no longer moves to past games at midnight after its lists are revealed; it stays on the group's overview until someone starts a new game.

## 0.311.0 (2026-12-09)

### Minor Changes

- ef3c443: [battles] In a guided battle, a Detachment rule that gains CP when something happens, such as Heroes of Legend when you complete an Oath's Deed, can now be claimed by name from the menu beside **+1 CP**, and the battle report credits the rule.

## 0.310.34 (2026-12-09)

### Patch Changes

- 382d86e: [rosters] Corsair Voidscarred saved or imported with a shredder, or with a blaster in its place, now keep that weapon when they build from the current datasheet.

## 0.310.33 (2026-12-09)

### Patch Changes

- bd78464: [rosters] More Warhammer Legends units, such as the Sicaran, the Chaos Thunderhawk and the Death Guard Chaos Lord, now use their printed datasheet sizes, keywords and wargear when added to a list, and so do Legends units the unit picker no longer offers, such as the Bike Squad or the Command Squad, when an imported loadout fits the printed datasheet; an import with wargear the printed datasheet doesn't list, as a Land Raider Achilles can carry, keeps the loadout it came with, as does a list already saved with one.

## 0.310.32 (2026-12-09)

### Patch Changes

- 394406e: [rosters] Importing a list that holds a Warhammer Legends unit the unit picker no longer offers, such as Chaplain Cassius or a Relic Contemptor Dreadnought, or adding one to a list anew, now uses its printed datasheet sizes, weapon counts and wargear; a list already saved with one keeps the loadout it was saved with.

## 0.310.31 (2026-12-09)

### Patch Changes

- e6b1ced: [rosters] The Crucible Magos, Cohort Commander and Ironstrider Alpha's power weapon now shows a Weapon Skill of 3+ instead of 3.

## 0.310.30 (2026-12-09)

### Patch Changes

- e5746c8: [rosters] Comparing a variant with its base now names every added, removed or changed unit as the current rules data names it, including units that have no older datasheet.

## 0.310.29 (2026-12-09)

### Patch Changes

- 75da586: [rosters] Pasted lists now bring in units the unit picker offers that have no older datasheet, such as the Mega Dread, instead of leaving them out as unknown.

## 0.310.28 (2026-12-09)

### Patch Changes

- 3f306b7: [reference] Angron's Overwhelming Wrath (Aura), Be'lakor's Wreathed in Shadows and Pall of Despair, and Magnus the Red's Time Flux now show their descriptions on the datasheet and in the list editor.

## 0.310.27 (2026-12-09)

### Patch Changes

- c3b59d4: [rosters] Warhammer Legends, promotional and Crucible of Champions units now use their printed datasheet sizes, weapon counts and wargear when added to a list.

## 0.310.26 (2026-12-09)

### Patch Changes

- f1a6fde: [rosters] Twenty-two more datasheets, among them Allarus Custodians, Shining Spears, the Decimus Kill Team and Thunderwolf Cavalry, now build straight from the current datasheet's wargear options, and lists saved with them open with the same picks.

## 0.310.25 (2026-12-09)

### Patch Changes

- cb2038c: [app] When search can't load on a dropped connection, it now says so with a Retry button instead of replacing the whole app with an error page.

## 0.310.24 (2026-12-09)

### Patch Changes

- 5b7b012: [rosters] Opening a winning list or saved roster with a transport no longer sometimes shows an error page.

## 0.310.23 (2026-12-09)

### Patch Changes

- 93c38a3: [rosters] Printed packs now summarise abilities and weapon keywords only the official app's data describes, and Tabletop Simulator files read each unit's ability summaries from its own army, an allied unit's included.

## 0.310.22 (2026-12-09)

### Patch Changes

- 19710fe: [reference] Army rules a faction takes from its parent faction, and detachment rules on a datasheet, now show the official app's summary for that exact rule.

## 0.310.21 (2026-12-09)

### Patch Changes

- 0c30430: [rosters] Einhyr Hearthguard now count the Hesyr's EtaCarn plasma gun on their unit card, so a five-model unit shows five plasma guns instead of four.
- 0c30430: [rosters] Resizing a squad such as Reavers or Neophyte Hybrids now adds its ordinary models instead of a special weapon or Cult Icon you didn't ask for.

## 0.310.20 (2026-12-09)

### Patch Changes

- 43b1f18: [battles] A battle offers the stratagems of every detachment an army bought, including one it borrowed from another faction, such as a Titan Legion's Agents of the Imperium detachment.
- f202cbf: [rosters] A list now flags a fourth Crucible unit, and the picker stops offering one, since a list holds at most three across all Crucible datasheets.
- 63c3813: [rosters] The list builder now shows the loadout of a unit with no datasheet of its own, such as a newly added or retired one, with the weapons it carries and every weapon it can take.

## 0.310.19 (2026-12-09)

### Patch Changes

- 89ca384: [rosters] Paladin Squads can arm every Paladin with a heavy weapon with a psycannon or psilencer, up to four at ten models, instead of only one.
- 6ca5602: [rosters] A weapon keyword now explains itself on hover wherever the official app's data has its rule, even when the datasheet prints no rule for it.

## 0.310.18 (2026-12-09)

### Patch Changes

- 60290d1: [rosters] Several Space Marine, Dark Angels, Space Wolves and T'au units gain their missing wargear options and weapon profiles, Crucible upgrades show the abilities they grant, and Captain on Bike [Legends] takes at most one relic shield.

## 0.310.17 (2026-12-09)

### Patch Changes

- ede2b3c: [battles] Detachment rule alerts in a battle now show the rule's summary on your phone and watch, even for rules whose cards print no words, and only for the Detachment your army actually takes.

## 0.310.16 (2026-12-09)

### Patch Changes

- 8b75e7a: [simulator] Hovering a unit's ability in the simulator or in its battle choices shows the ability's rules for more units, where it said no description was available.

## 0.310.15 (2026-12-09)

### Patch Changes

- 5d02005: [rosters] An alert you set for a rule VS Data gives a unit's wargear now suggests when that rule acts.

## 0.310.14 (2026-12-08)

### Patch Changes

- 8d9b389: [rosters] Searching the unit picker by an ability, weapon or wargear name now also finds units the catalogue doesn't have a datasheet for yet.

## 0.310.13 (2026-12-08)

### Patch Changes

- 1626dff: [rosters] A new Cadian Command Squad’s Veteran Guardsman now starts with a laspistol instead of a bolt pistol.
- 1626dff: [rosters] A Decimus Kill Team Veteran who takes the shield now gives up their bolt pistol along with the heavy thunder hammer.
- aaeebbb: [rosters] A list no longer asks you to reselect a unit’s options when it saved a pick the unit now always carries, such as the Thunderhawk Gunship’s Hellstrike missile battery.
- 33f8dfe: [reference] Searching for what an ability, Detachment rule, Enhancement or Stratagem does now finds it by the same rule summary its reference page shows.
- 1626dff: [rosters] The Novitiate Superior in a Sisters Novitiate Squad now carries a close combat weapon.
- 1626dff: [rosters] The Thunderhawk Gunship now lists Thunderhawk Cluster Bombs as an ability and always carries its Hellstrike missile battery, so a list that picked the bombs asks you to reselect its weapons.
- 1626dff: [rosters] Wolf Guard Headtakers now only field 3 or 6 Headtakers with no Hunting Wolves or one wolf per Headtaker.

## 0.310.12 (2026-12-08)

### Patch Changes

- ce3c2d8: [rosters] A wargear option's rule in the list builder now shows its own VS Data summary, not another rule's of the same name.

## 0.310.11 (2026-12-08)

### Patch Changes

- caf9243: [rosters] Your tags sit above your lists again, where folders were, so you can open one or make a new tag and pick its lists in one go.

## 0.310.10 (2026-12-08)

### Patch Changes

- ee4941b: [rosters] A unit's datasheet now shows the abilities its list's Detachment rules give it, as Stealth for a Skitarii Hunter Cohort's Skitarii Infantry, and marks with an asterisk any that holds only under its rule's condition.

## 0.310.9 (2026-12-08)

### Patch Changes

- 4fabfd5: [rosters] An imported list that prints a Sisters Novitiate Squad's novitiate melee weapons or a Decimus Kill Team's storm shield now gives the unit that wargear.
- 2d97177: [simulator] A model that takes a Storm Shield now gains its Wound even when another model in the unit, such as its Sergeant, has a profile that already prints the shield's Wound.

## 0.310.8 (2026-12-08)

### Patch Changes

- faeae88: [simulator] When several models in a unit take wargear such as a Storm Shield, the simulator and roster grades now give its benefit to each of them instead of only one.

## 0.310.7 (2026-12-08)

### Patch Changes

- 1bd4a67: [rosters] Roster grades and the simulator's roster comparison now count the extra Wounds that wargear such as a Storm Shield gives its bearers, and grades now rate how well units such as Terminator Assault Squads and Saint Celestine survive, which they could not before.

## 0.310.6 (2026-12-08)

### Patch Changes

- 15ec6cc: [rosters] Triumph of Saint Katherine, Belisarius Cawl, Lion El'Jonson and Fulgrim show the abilities one of their choices gives as held only while that choice is picked.
- 15ec6cc: [rosters] Ravenwing Command Squads show the extra Objective Control their Astartes Banner gives.
- 15ec6cc: [simulator] The combat simulator no longer gives Triumph of Saint Katherine Feel No Pain 6+ before you pick the icon that grants it.

## 0.310.5 (2026-12-08)

### Patch Changes

- 01525d8: [app] The Google Play badge opens Praetorium's store page now that the Android app is out of beta.

## 0.310.4 (2026-12-08)

### Patch Changes

- e00dde0: [app] Kasrkin and other units whose abilities let them be under an extra Order can now pick that extra Order in their battle choices.

## 0.310.3 (2026-12-08)

### Patch Changes

- eaeebf1: [battles] Battle setup now offers a Detachment rule's pick of units for a deployment ability, such as Infiltrators, even when its card text is missing.

## 0.310.2 (2026-12-08)

### Patch Changes

- a070691: [rosters] A Captain in Gravis Armour with a boltstorm gauntlet, or a Lieutenant with a neo-volkite pistol and master-crafted power weapon, now shows and fights with that wargear instead of its default weapons. A squad that keeps a special weapon on one model and swaps it on another, as a Dominion Squad with a storm bolter and a meltagun, now fields both models.

## 0.310.1 (2026-12-08)

### Patch Changes

- a115f9a: [rosters] Units now hold the keywords their Detachment's rules give them, such as ABHUMAN for Ratlings in Abhuman Auxiliaries, on their datasheets, in search, and in list checks.

## 0.310.0 (2026-12-08)

### Minor Changes

- 22e8c0c: [rosters] A character, a squad's sergeant or a vehicle now lists the wargear it holds in one Wargear box, each weapon changed from a menu like a squad's swaps, with multi-weapon sets offered from every weapon they replace.

## 0.309.3 (2026-12-08)

### Patch Changes

- a9114ae: [rosters] A unit's datasheet now shows the right Move, Save, Wounds and invulnerable save for models whose wargear changes them, as a Mortifier's Anchorite Sarcophagus, and puts the models carrying it on a line of their own when only some do, as Bullgryn with a Brute Shield or one Crisis Shas'ui with a Shield Drone.
- db74214: [simulator] Wargear that protects only the models carrying it, as a Brute Shield or Shieldvanes, now protects only those models when the unit is picked through VS Data.
- cbe2a89: [rosters] A Detachment that needs a particular Warlord, such as Devoted of Ynnead with Yvraine, no longer shows an error once that unit is your Warlord.
- 11a2bd2: [reference] Opening a Space Marines datasheet under a chapter, or an allied unit under the army that fields it, now shows its page instead of saying it is not in the current data.
- 614d3cc: [battles] The menu for gaining extra command points now sits to the left of the +1 CP button, like the stratagem menus below it, and lists its choices without a heading.

## 0.309.2 (2026-12-08)

### Patch Changes

- 82fbda5: [rosters] A unit that keeps its default weapons, such as a Falcon with its scatter laser, now shows, prices and fights with those weapons instead of a different default.

## 0.309.1 (2026-12-08)

### Patch Changes

- cf22913: [reference] The Imperial Agents Sisters of Battle Squad now lists the Simulacrum Imperialis among its wargear, and on a list only once a Sister carries it.
- 5a7752d: [reference] The Vanguard Veteran Squad with Jump Packs now shows a combat shield's 5+ invulnerable save only on the model that takes one.

## 0.309.0 (2026-12-08)

### Minor Changes

- 686fa9f: [battles] Guided battles can now record command points that a rule says don't count towards the one extra point a round, up to 3 at a time, now or as a missed action.

## 0.308.6 (2026-12-08)

### Patch Changes

- 15c32f4: [simulator] The combat simulator offers Bondsman buffs on eligible Armigers and leaves them off until you choose them.

## 0.308.5 (2026-12-08)

### Patch Changes

- 2699f75: [app] An allied unit's datasheet in the list builder now shows the invulnerable saves and weapon abilities your list's Detachment gives it.

## 0.308.4 (2026-12-08)

### Patch Changes

- 53e1970: [rosters] The AI roster assessment fits more lists by giving each army rule's summary once and by listing unit rules by name before refusing a list as too large.

## 0.308.3 (2026-12-08)

### Patch Changes

- 3d35921: [rosters] A Detachment rule that keeps some units out of the Strategic Reserves points cap now applies even when its card text is missing.

## 0.308.2 (2026-12-08)

### Patch Changes

- f8b20f5: [reference] A datasheet now lists an ability once when the catalogue words it two ways, as the Captain's Relic Shield or the Warbringer Nemesis Titan's Titanic Fire Support.

## 0.308.1 (2026-12-08)

### Patch Changes

- 420131b: [rosters] An imported list whose printed points total differs from the total Praetorium works out now shows that total as a warning instead of a clean match.

## 0.308.0 (2026-12-08)

### Minor Changes

- 5906c1e: [events] Tournament organizers and players can export every Swiss round's tables and scores as a spreadsheet, and copy any one revealed list from its roster row.

## 0.307.2 (2026-12-08)

### Patch Changes

- b73baab: [reference] Fabius Bile now has the Heretic Astartes keyword, so Heretic Astartes Stratagems can target him.
- 85e463f: [app] Leaving a page that doesn't exist no longer briefly shows the next page as missing while it loads.
- a8215eb: [rosters] Tapping the Your collection heading or its summary on a roster now opens and closes the section, not only the arrow.

## 0.307.1 (2026-12-08)

### Patch Changes

- abe7bd7: [simulator] A unit whose own ability improves its weapons, as a Keeper of Secrets or High Marshal Helbrecht, no longer counts that bonus twice in the simulator.

## 0.307.0 (2026-12-08)

### Minor Changes

- c0aae44: [battles] You can now import your finished Warhammer 40,000 tournament games from Best Coast Pairings, with both factions and the final scores, dated when the round was paired, else when its result was last entered, else on the event's date.

## 0.306.4 (2026-12-08)

### Patch Changes

- 462b233: [app] Long links in a feedback conversation now wrap inside their message instead of pushing it off screen, and a simulator matchup an assistant reported opens from a short link.

## 0.306.3 (2026-12-08)

### Patch Changes

- a0368b4: [simulator] Models whose VS Data name differs from the catalogue's, such as Corsair Voidscarred, now keep the catalogue's weapon order instead of the datasheet's, so they fight with the right weapon first.

## 0.306.2 (2026-12-08)

### Patch Changes

- b559287: [assistant] Combat simulation now lists Command Re-roll and Insane Bravery as not calculated.

## 0.306.1 (2026-12-08)

### Patch Changes

- 6ad2453: [battles] Battle setup now asks each side to choose its Force Disposition, with clear buttons and a note on what waits for it, instead of saying the matchup has no mission.

## 0.306.0 (2026-12-08)

### Minor Changes

- 6922384: [battles] Play both sides is now Track on this device, where either army can be a faction and detachment only, the picker asks for the battle size when nothing has set it yet, and a battle with no lists on either side skips the unit steps of setup.

## 0.305.3 (2026-12-08)

### Patch Changes

- 904544f: [reference] The Silent King's Relentless March (Aura) now shows its description on the datasheet and in the list editor.
- 904544f: [battles] Alerts for Enhancements and unit upgrades, such as Recursive Reanimation on Tomb Blades, now show the rule's description.

## 0.305.2 (2026-12-08)

### Patch Changes

- 1673f5a: [rosters] Units where one choice covers several weapons, like a Hekaton's two twin ion beamers or a Chaos Rhino's combi weapon and havoc launcher, now show those weapons.

## 0.305.1 (2026-12-08)

### Patch Changes

- 05b5843: [rosters] Saving or copying a list whose units, wargear or Detachment a rules update replaced now keeps the current ones, so the list opens the same everywhere.

## 0.305.0 (2026-12-08)

### Minor Changes

- 28d301e: [battles] When an ability such as Grand Strategist gains you CP, the battle asks you whether to take it, instead of adding it on its own.

## 0.304.4 (2026-12-08)

### Patch Changes

- d25d083: [rosters] The Caladius Grav-tank and Coronus Grav-carrier now show the 170x109mm oval base the Event Companion prints, instead of 150x95mm.
- 074de42: [rosters] Units such as Ork Boyz now show one base size for each model, a Boy's 32mm and a Nob's 40mm, instead of a choice of two.

## 0.304.3 (2026-12-08)

### Patch Changes

- d1b196b: [simulator] Units only the official app's data has, such as Nobz on Warbikes and the Custodian Guard Sodalities, can now be picked and simulated, alone or with a Leader joined to them.

## 0.304.2 (2026-12-08)

### Patch Changes

- 4325263: [rosters] Saved Furies, Giant Chaos Spawn and Spined Chaos Beasts that serve Khorne keep that allegiance.
- 847396b: [battles] Battle setup now asks for your opponent before tracking, and each side's army card is tidier, with its Change and remove buttons beside the army name and clearer buttons to choose an army, add an ally or invite a player instead.
