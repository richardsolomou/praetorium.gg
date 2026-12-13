# praetorium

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

## 0.304.1 (2026-12-07)

### Patch Changes

- 83592ae: [rosters] Lists typed by hand in English or French under the official app's section headings now import, units, enhancements and wargear included.

## 0.304.0 (2026-12-07)

### Minor Changes

- d378c42: [battles] Guided battles add the CP that abilities such as Grand Strategist and Transhuman Strategist gain at a fixed moment, within your extra CP for the round, and the battle report names the ability.

## 0.303.3 (2026-12-07)

### Patch Changes

- 6d1ee45: [simulator] Khorne Berzerkers, Noise Marines, Plague Marines and Rubric Marines in a Chaos Space Marines army now list Dark Pacts in the simulator.
- 6d1ee45: [simulator] Chaos Knights allied into a Titanicus Traitoris army no longer fight with Harbingers of Dread.

## 0.303.2 (2026-12-07)

### Patch Changes

- 3b4c495: [battles] Battle setup now shows each player with their own army, lines both sides up the same way, and stacks them on phones so they are easier to read.

## 0.303.1 (2026-12-07)

### Patch Changes

- c799b67: [rosters] Titans, Moirax and other units that swap one weapon on each arm now show the weapons you picked on each arm, not their default loadout.

## 0.303.0 (2026-12-07)

### Minor Changes

- 43687bc: [reference] The Legends Assault Squad with Jump Packs and Land Speeder Tornado now show Hammer of Wrath and Strafing Enfilade, and the simulator calculates them.
- 43687bc: [simulator] The simulator now calculates Doom Inescapable, Fields of Fire, Desperate Pledge, Autoreactive Camouflage, Flare Shields and Leader-beasts.

### Patch Changes

- 43687bc: [rosters] Crucible characters can no longer take Enhancements.
- 43687bc: [rosters] Furies, Giant Chaos Spawn and Spined Chaos Beast now ask you to choose a Daemonic Allegiance.
- 43687bc: [simulator] The simulator now calculates the Outrider Squad's Full-throttle Assault, giving the Thunder Hammer its own bonus.
- 43687bc: [rosters] Some Legends and Forge World vehicles and fortifications, such as the Kannonwagon and Barracuda, can now take their full number of extra weapons.
- 43687bc: [simulator] The simulator no longer applies Mobile Sensor Relays in the Brandfast Oathband, since it can't yet check which units it reaches.
- 43687bc: [simulator] The simulator no longer lists rules that don't change attacks, such as Reanimation Protocols and Battle Focus, as not calculated.
- 43687bc: [assistant] Your assistant can again say where to place each objective for your mission layout.

## 0.302.0 (2026-12-07)

### Minor Changes

- 6e7a94c: [battles] When you play both sides, field your opponent's army from just its faction and detachment, without building them a list.
- 4273a98: [rosters] Tag your lists, several each, and filter the library by tag; your folders become tags.

## 0.301.9 (2026-12-07)

### Patch Changes

- d6e644a: [rosters] A Chaos Titan in another Chaos army's list is checked with the carapace weapon you picked, and a Ministorum Priest in an Astra Militarum or Adepta Sororitas list and a Corvus Blackstar in a Deathwatch list with the wargear you picked, as long as the app can match each choice.

## 0.301.8 (2026-12-07)

### Patch Changes

- 596056e: [simulator] The simulator takes army rules, Detachment rules and Detachment Stratagems from VS Data, calculates several more of them, and lists the ones it can't calculate yet instead of leaving them out.

## 0.301.7 (2026-12-07)

### Patch Changes

- 4c8f558: [rosters] The Legends Captain on Bike's datasheet shows its own Rites of Battle and Relic Shield instead of the current Captain on Bike's Strategic Acumen.
- 3e9635d: [rosters] A Legends Captain on Bike added to a list in the last day stays in the list as the same unit.
- 5329d9f: [rosters] A unit whose wargear choice can't be matched yet no longer shows the weapon that choice replaces on its datasheet.

## 0.301.6 (2026-12-07)

### Patch Changes

- 9541a28: [simulator] Rules that the combat simulator applied from their card text are applied again, after a rules data update had marked them as not calculated.

## 0.301.5 (2026-12-07)

### Patch Changes

- 48bf297: [app] Achievement messages now have a close button, so you can dismiss one without opening your achievements.
- 5681b3f: [app] Collection cards are much shorter: your photo sits beside each datasheet, and its owned, built and painted counters stack in lined-up rows.
- 48bf297: [app] Collection photos now show your whole model instead of cutting off its top or bottom.

## 0.301.4 (2026-12-07)

### Patch Changes

- bffbb58: [assistant] Ask your assistant where to place each home, expansion and central objective for your mission layout.

## 0.301.3 (2026-12-06)

### Patch Changes

- 121069e: [app] Shared links to lists, datasheets, detachments and faction pages now show the faction's icon and colour in their preview picture, and battle previews show each army's faction icon beside its name and large behind its side.
- c485136: [reference] T'au Empire marks and page headers now show their blue instead of grey.

## 0.301.2 (2026-12-06)

### Patch Changes

- 416f426: [rosters] Choose an Overlord's weapon and Resurrection Orb separately.

## 0.301.1 (2026-12-06)

### Patch Changes

- b4393c2: [app] Lone Operative shows the granting ability's conditions in the reference and roster builder when that summary is available.

## 0.301.0 (2026-12-06)

### Minor Changes

- b913ece: [rosters] A roster's menu and the selection bar now list your folders under Move to folder, so you can file lists in one click.

## 0.300.7 (2026-12-06)

### Patch Changes

- 77f27f2: [rosters] Saved lists' stored points and Discover's points range now update when a release changes the names a datasheet or Enhancement is priced by.
- 227e6c7: [rosters] The roster grades window no longer says your connection dropped once your grades have loaded, and no longer offers to try again on a roster too large to assess.
- d9d57b9: [battles] Read the full names of selected guards in Burden of Trust, with player names shown in team games.

## 0.300.6 (2026-12-06)

### Patch Changes

- f4efe74: [battles] Choosing a roster during setup no longer asks you to choose it again when your opponent ticks their own setup at the same moment.

## 0.300.5 (2026-12-06)

### Patch Changes

- 236d9da: [simulator] The "Praetorium has been updated" notice now waits until you close the combat simulator, so its Refresh button can't wipe a simulation you're setting up.

## 0.300.4 (2026-12-06)

### Patch Changes

- dcee8ba: [app] Search now closes when you move to another page without picking a result, such as through a guide step's link or the back button.

## 0.300.3 (2026-12-06)

### Patch Changes

- 5887284: [reference] On a faction's Datasheets page, a filter or heart pressed right after the page opens now sticks instead of being undone as the page finishes loading.
- 3df87e8: [app] Opening your collection, a league's or sealed event's results, or its revealed rosters in the iOS app no longer triggers a page error from the export button, and a tap right after the page loads copies instead of doing nothing.

## 0.300.2 (2026-12-06)

### Patch Changes

- b8bd518: [simulator] The Command Re-roll on a save now sits with the defender's modifiers and can be used alongside the attacker's own.

## 0.300.1 (2026-12-06)

### Patch Changes

- 904ba4c: [reference] A transport's datasheet, on its reference page and in the army builder, states how many models it carries once, such as the Corvus Blackstar's.

## 0.300.0 (2026-12-06)

### Minor Changes

- b4d4d0c: [rosters] Hover or press a unit's model count in the roster editor to see the bases its models need as loaded out, such as a Skitarii Ranger's oval base for a Transuranic arquebus.

## 0.299.0 (2026-12-06)

### Minor Changes

- cb2dc29: [simulator] Blessings of Khorne and other rules whose options you pick several of now have a switch for each option, so you can turn on all three blessings at once.

## 0.298.1 (2026-12-05)

### Patch Changes

- 8d920fc: [battles] Destroying an attached unit's bodyguard now crosses it off in place, so the leaders and support characters who joined it stay where they were in **Units** instead of looking destroyed, and the unit count beside the army counts them as the one unit they joined.

## 0.298.0 (2026-12-05)

### Minor Changes

- fd03460: [rosters] Roster grades now measure durability over two turns of shooting and a charging melee unit, with each unit's healing and returned models between the turns, and credit a Reanimator's beam to the unit it helps most.

## 0.297.5 (2026-12-05)

### Patch Changes

- bd6a348: [rosters] An official-app list pasted with "*" bullets now imports every unit's models and wargear at their printed points.
- ae50f63: [rosters] Changing a list's battle size or Detachment from the roster library no longer fails with "This roster changed after your review" on a list saved before its units moved onto VS Data.
- 750aeae: [rosters] The battle reference pack now prints the weapons it left out for some units, such as a Relic Razorback's twin assault cannon or a Dire Avenger Exarch's diresword and shuriken pistol.

## 0.297.4 (2026-12-05)

### Patch Changes

- 43ef802: [rosters] Pasting a Listhammer link into import now tells you to copy the list text from Listhammer instead.

## 0.297.3 (2026-12-05)

### Patch Changes

- 39417b7: [rosters] After a reload, a tournament list opened from Discover keeps your search and filters on its way back.

## 0.297.2 (2026-12-05)

### Patch Changes

- 56a2e44: [battles] Very large armies now keep the stats, weapons and rules they were fielded with in a battle's simulator, like every other army.

## 0.297.1 (2026-12-05)

### Patch Changes

- 26d90ca: [battles] Record mission markers, sweeps, and consecrations directly with clearer objective choices.
  [battles] Use the battlefield’s centre markers and player-relative objective names in mission prompts.
  [battles] Keep previously downloaded battlefields available offline while their reference data refreshes.
- 549c9d5: [rosters] Use the same unit actions in the list and card menus, including actions for each member of an attached unit.
- 6b0454b: [rosters] Unit previews show copy and points warnings together.
- af9ba42: [app] Tooltips appear as soon as you hover over an icon in the collapsed navigation.
- cf8e2af: [battles] Hide for and Dismiss are the same height in battle reminders on phones.
- cf8e2af: [battles] Model and wound controls stay inside attached unit cards on narrow screens.
- 6b0454b: [app] Legends and Crucible choices carry between Datasheets and unit pickers, including the simulator, while global search still shows both.

## 0.297.0 (2026-12-05)

### Minor Changes

- cdd6d1c: [battles] Turn times now sit beside the battle log while you play, and Battle options are beside Battle details.

## 0.296.2 (2026-12-05)

### Patch Changes

- 05ef8d3: [rosters] An allied unit's in-battle choices in the builder now come from its list's Detachment and rules.

## 0.296.1 (2026-12-04)

### Patch Changes

- 1fa6dd4: [rosters] Your rosters, your profile and Discover show each list's points and legality faster, and a list whose points an update brings back within its battle size shows on Discover straight away.

## 0.296.0 (2026-12-04)

### Minor Changes

- 032dbef: [app] Shared links to battles, lists, players and reference pages now show a bolder preview picture: battles and players in their own colours, and rules, missions, docs and faction pages with their own title instead of the general site card.

## 0.295.7 (2026-12-04)

### Patch Changes

- 2fd8775: [rosters] An allied unit's datasheet in the builder and the print pack no longer shows a keyword its army grants only with a Detachment the list doesn't have.
- a00df59: [simulator] The simulator no longer gives a unit keywords, rules, saves or characteristics from a Detachment its army can't take.

## 0.295.6 (2026-12-04)

### Patch Changes

- 7f7432d: [rosters] A unit's datasheet in the builder and the print pack, and the picker's search, no longer show a keyword its army grants only with a Detachment or Warlord the list doesn't have.

## 0.295.5 (2026-12-04)

### Patch Changes

- 154a430: [rosters] A unit's loadout you build to filter lists by no longer loses your changes when its prices refresh.

## 0.295.4 (2026-12-04)

### Patch Changes

- 359562d: [rosters] A unit no longer shows or counts a keyword, such as Battleline or Shadow Legion, that its army grants only with a Detachment or Warlord the list doesn't have.
- cb17739: [rosters] Your roster list no longer shows Clear filters with nothing filtered, or redraws itself, when it reopens after an app update.

## 0.295.3 (2026-12-04)

### Patch Changes

- 27f2702: [rosters] Daemonic Charioteer, Immortal Champion, Martial Agent, Ghost Warrior and Hyperscientist now show their base size.
- 3e3aa27: [rosters] The Legends Captain on Bike is its own unit again, at 95 points with its own wargear, and saved lists that hold it show it instead of the regular Captain on Bike.

## 0.295.2 (2026-12-04)

### Patch Changes

- 6556d36: [rosters] A busy simulator no longer holds up the AI roster assessment, which picks up the coverage grade the next time you open it, and roster grades say which roster entry a measure couldn't cover when two units share a name.

## 0.295.1 (2026-12-04)

### Patch Changes

- c30d6a6: [app] Units from your battles played under an older rules version now count towards your collection suggestions.
- d8dd286: [battles] Stratagems in a profile's battles played under an older rules version now link to their Detachment again.

## 0.295.0 (2026-12-04)

### Minor Changes

- 9aebc5e: [rosters] Roster grades now count a unit's fighting by its chance to charge by round two, count a fixed Advance and abilities that let a unit charge after Advancing in its charge reach, count units up to 5% of the battle size as screens, and compare lists with tournament lists since the October points update.

### Patch Changes

- a0973a1: [app] Signing in with Google, Apple, Discord or GitHub in the app no longer gets stuck on "Completing secure sign-in" on iPhone, iPad, and Android 15 or later with Google Play services.
- 7d7b66f: [battles] A battle's simulator and threats panel now read each unit as the battle fielded it, so a catalogue update during the battle no longer changes its stats, weapons or rules.

## 0.294.1 (2026-12-04)

### Patch Changes

- 14ee516: [assistant] Assistants reading a Detachment from Praetorium now see every Detachment rule the current rules give it, under the names those rules use.
- c4d1e09: [rosters] Discover no longer stays on "Updating…" after you change a filter with only some sources chosen, and a list that fails to load more offers to retry instead of loading forever.
- e832228: [rosters] Discover leaves out community rosters that use under 90% of their points limit or more than 10% over it, so half-built lists no longer crowd it.
- 1495632: [rosters] Duplicating a roster says it is under way while the copy is made, says so if it fails, and opens the copy sooner.
- 12f901d: [rosters] The AI roster assessment now reads the roster’s measured coverage grade and explains where its own scores differ.

## 0.294.0 (2026-12-04)

### Minor Changes

- 80f1641: [assistant] Your assistant can now check, grade and compare a saved roster from its link and try a swap without rebuilding the list, and it lists free wargear that would make some models worse, such as Shieldvanes, as a trade-off instead of something you forgot.

## 0.293.2 (2026-12-04)

### Patch Changes

- 0d55208: [app] Signing in with Google in the Android app no longer fails when the sign-in page sends its answer twice.

## 0.293.1 (2026-12-04)

### Patch Changes

- 87b5e02: [reference] Ferren Areios and the Primaris Company Champion no longer list Vanguard Veteran Squad among the units they can join.
- e76eaa9: [rosters] An imported list attaches only the units its army lets join their group, and says why it leaves any other unattached.
- e76eaa9: [reference] In the Deathwatch book, the Watch Master and Watch Captain Artemis no longer list Proteus Kill Team among the units they can join.
- 87b5e02: [rosters] Inquisitors can no longer lead the Sisters of Battle's Sanctifiers, which differ from the Imperial Agents' Sanctifiers they can lead.
- 87b5e02: [rosters] A Ministorum Priest, Watch Master or Watch Captain Artemis can now lead the squads its own army's datasheet lists, and no longer the Imperial Agents squads it can't.
- 87b5e02: [battles] A transport only the current rules version adds now keeps its capacity in a battle.
- 87b5e02: [rosters] A Leader or Support unit only the current rules version adds can now join the units it leads, and a Support unit among them must be attached.

## 0.293.0 (2026-12-04)

### Minor Changes

- 6ce0cab: [rosters] Folders now sit as a row of chips above your rosters, so you can open one, see every roster with its folder named, or list the ones in no folder.

### Patch Changes

- 54b9637: [rosters] A roster library whose folders fail to load says so, with a way to try again, rather than showing every roster out of its folder.

## 0.292.0 (2026-12-04)

### Minor Changes

- 75a2d79: [rosters] Roster grades now say which rules they counted for each unit, which they left off and which they can't measure, where its Move comes from, and what free wargear it leaves off would change.
- ee631f5: [rosters] Roster grades now credit units that help finish a target, deep strike, infiltrate, scout or reach a charge early, show what each unit's points buy, show how much harder an attached leader makes its unit to remove, and name the list's disposition.

### Patch Changes

- c492c5a: [rosters] Roster grades now say they measure coverage and how their scores combine, stop counting units against five objectives, and compare a list with winning lists that share its detachments where there are enough.

## 0.291.33 (2026-12-04)

### Patch Changes

- 5f5a66a: [reference] The Ministorum Priest, Watch Master and Watch Captain Artemis pages now list the squads each leads in its own army.
- e80ca25: [reference] Leader pages now list the units they can lead that only the current rules version adds, such as the Custodian sodalities.

## 0.291.32 (2026-12-04)

### Patch Changes

- f598a8a: [app] When Google or another provider can't sign you in because your email already has an account, the message now shows how to set a password with Forgot password?, so you can get back into your account.
- f598a8a: [app] Signing in with Apple, Google, Discord or GitHub now says when your connection dropped instead of doing nothing.

## 0.291.31 (2026-12-04)

### Patch Changes

- 29e1c67: [battles] The army picker shows a roster's new points right after you edit it, instead of the total from before the edit.
- f7ac29e: [reference] Warhammer Legends datasheets now print and play the profiles of their Legends PDFs.
- 915f828: [assistant] An assistant that asks for many best-loadout searches at once now has up to 18 of them wait their turn, instead of being told the searches are busy from the seventh on.

## 0.291.30 (2026-12-04)

### Patch Changes

- fa8c2e8: [battles] A battle started from a roster opens with that army already chosen, instead of showing "No army yet" until the page catches up.
- e27a79e: [app] Pages that show a date, such as a datasheet's points changes, no longer redraw themselves as they open in Safari.

## 0.291.29 (2026-12-04)

### Patch Changes

- bc4b3eb: [rosters] Allied units are named by their faction and come in the order the app lists your faction's allies. The picker no longer offers allies the app doesn't allow, such as Legends daemons in a Titanicus Traitoris list, and a list holding one says so on its card. Adepta Sororitas and Astra Militarum lists can now take the Agents of the Imperium Ministorum Priest, and Adepta Sororitas lists its Sanctifiers.
- 2637572: [rosters] A unit's chosen wargear now reaches the combat simulator, grades and weapon counts even when one of its choices can't be matched, instead of falling back to its default loadout.

## 0.291.28 (2026-12-04)

### Patch Changes

- 5b451fa: [rosters] Importing a list no longer arms a model the list leaves over with a weapon it doesn't print, such as a Burna on a Boyz mob printed as 1 Boss Nob and 19 Boys.

## 0.291.27 (2026-12-04)

### Patch Changes

- b7d4492: [app] The sidebar's links fade at whichever edge has more to scroll to, so a list cut off by the links below it shows there is more.

## 0.291.26 (2026-12-04)

### Patch Changes

- 28f82e3: [rosters] Variants in the roster editor opens a menu of the lists in the group again, with each list's points and what it changes from the base, so you can open one with a tap; comparing starts only when you choose Compare changes.

## 0.291.25 (2026-12-04)

### Patch Changes

- 606f988: [reference] Links to a faction's retired rules versions, such as an older Space Marines or Custodes codex, open the current rules again instead of a missing page.

## 0.291.24 (2026-12-04)

### Patch Changes

- f986af1: [rosters] A Titan Legions or Chaos Titan Legions list that still holds a detachment no longer pays for it or gets its rules, and says the army can't take it until you remove it.

## 0.291.23 (2026-12-04)

### Patch Changes

- 386fa77: [rosters] Rules versions before MFM 1.6 are no longer offered; lists that used them were moved to MFM 1.6.
- dcd1543: [battles] A battle's army or a revealed hidden list no longer reads "Not legal" when today's points or rules price it differently from when it was played.

## 0.291.22 (2026-12-03)

### Patch Changes

- e4a44fe: [rosters] A unit now shows the abilities its own rules grant it where its datasheet printed none, such as Fulgrim's Fights First.
- e4a44fe: [rosters] Roster grades now count the movement a unit's own rule allows where its datasheet printed none, such as the Watch Master's.
- e4a44fe: [battles] Battle setup now offers the pick a rule like Marneus Calgar's Thunderhawk Insertion gives other units.

## 0.291.21 (2026-12-03)

### Patch Changes

- f27f301: [reference] Weapon and model profiles a datasheet names differently from VS Data, such as The Executioner's Axe, a Knight's Icarus autocannons or a Chainfist's Hunter mode, now show VS Data's characteristics like the rest of their datasheet.

## 0.291.20 (2026-12-03)

### Patch Changes

- 6a37a03: [rosters] When an imported list groups units without saying which one is the bodyguard, a Crucible Daemonic Herald or Daemonic Charioteer is no longer counted as able to join another of the same unit.
- 6a37a03: [rosters] When an imported list groups a Ministorum Priest, Watch Master or Watch Captain Artemis with units without saying which one it joins, it now joins the squad it can lead.

## 0.291.19 (2026-12-03)

### Patch Changes

- f652dfc: [assistant] Assistants that answer rules questions from Praetorium now name the official publication each rule summary was checked against, and say when a summary has not been checked yet.
- e408c6b: [reference] Crucible datasheets show their characteristics from the same source as other datasheets, so a few power weapons now show a Weapon Skill of 3+ rather than 3.
- 6d5d1fb: [rosters] Unavailable units in saved lists show their names when the game data still knows them.

## 0.291.18 (2026-12-03)

### Patch Changes

- 6620c6d: [battles] Battle lists and the home page's battles load faster.

## 0.291.17 (2026-12-03)

### Patch Changes

- aace98f: [reference] Datasheet loadouts in the reference data and the assistant now read the same as on the datasheet page, and units that had none now list what their models carry.
- f808c6f: [reference] Some wargear and model names on datasheet pages now use their own spelling, such as Coruscating pink flames on Pink Horrors.

## 0.291.16 (2026-12-03)

### Patch Changes

- e64f108: [battles] Threats now counts the range a rule always gives a unit's weapons, such as the Coldstar's 24-inch burst cannon in Experimental Prototype Cadre.
- e64f108: [simulator] A leader's rule that names the leader, such as Aestred Thurga's Auto-Tapestry or the Dark Commune's Faithful Flock, now applies to the unit it leads in the simulator and its grade.
- b476a7e: [rosters] A unit's datasheet in a list now shows the stat and weapon changes its abilities, wargear, Enhancement, allegiance and Detachment make as VS Data states them, such as Ignores Cover from an Icon of Flame.

## 0.291.15 (2026-12-03)

### Patch Changes

- 6ca2707: [rosters] A new Cadian Recon Squad can take a weapons team alongside one long-las.
- 06b6dff: [rosters] A unit's option prices in the builder now match the points it costs, so an option that costs nothing shows no points.

## 0.291.14 (2026-12-03)

### Patch Changes

- ac878f3: [app] Dialogs share the page's background, and their pickers, link boxes and paste boxes look like every other field.

## 0.291.13 (2026-12-03)

### Patch Changes

- d6b36fc: [rosters] A Crucible Leader whose wargear changes which units it can lead, such as a Champion of Titan in Terminator Armour, now joins only the units that wargear allows.
- d6b36fc: [rosters] Some loadout choices now name the slot they fill, such as Hull weapon or Sponsons.
- 1d7b0e4: [simulator] Tyranid Warriors can now use Alien Physiology and Parasitic Payload in the combat simulator.

## 0.291.12 (2026-12-03)

### Patch Changes

- 40705ef: [rosters] A saved unit the current rules no longer have shows the name it was saved under, or "A retired unit", instead of a code.

## 0.291.11 (2026-12-03)

### Patch Changes

- 6cd496c: [reference] A datasheet's Feel No Pain, Scouts and Deadly Demise now show the values the current rules give, where a few Legends datasheets showed older ones.
- 6cd496c: [simulator] Units whose datasheet names Feel No Pain without its roll, such as Electro-Priests, now defend with it, and a vehicle's damaged bracket now applies that vehicle's own penalty rather than another datasheet's.

## 0.291.10 (2026-12-03)

### Patch Changes

- 941ae89: [battles] Battle lists show the battle size instead of one player's primary mission, since each side plays its own.
- 6c19577: [rosters] A list moved off a retired rules version shows a short summary of what changed: what to pick again, a cleared force disposition and units whose points changed.
- bf7fe08: [battles] A battle with a Space Marines, Space Marine chapter or Adeptus Custodes army on the current rules opens offline instead of showing an error.

## 0.291.9 (2026-12-03)

### Patch Changes

- d916dd8: [rosters] A unit's read-only loadout no longer lists a default weapon its chosen option replaced, such as the sentry flamer beside a Tempestus Aquilons sentry hot-shot volley gun.

## 0.291.8 (2026-12-03)

### Patch Changes

- 40cc093: [rosters] When a list fails to import or needs review, its text is kept with your account so the importer can be fixed, even if your browser blocks analytics, and the privacy policy says so.

## 0.291.7 (2026-12-03)

### Patch Changes

- f84814a: [battles] The battle simulator names the faction of an army played on a retired rules version instead of showing it as still loading.
- 6afa7a8: [battles] Extract Intelligence and Triangulate reminders now wait for the second battle round, the first round their mission pack lets them start in.

## 0.291.6 (2026-12-03)

### Patch Changes

- 6a4c13d: [reference] The Exalted Champion and Sorcerous Champion pages no longer list the Drukhari Raider among the units they can lead.
- c24dbb0: [rosters] A unit's own weapon or ability that shares a name with one of its Detachment's Enhancements, such as Yvraine's Storm of Whispers, now shows as its wargear instead of as an Enhancement.

## 0.291.5 (2026-12-03)

### Patch Changes

- 8bf7345: [rosters] The builder no longer offers 31 Legends and Crucible datasheets it can't yet build exactly, such as Skyclaws and the Ghost Warrior; a list holding one asks you to choose another unit.
- 2458496: [reference] The Daemonic Incursion Detachment page under Titanicus Traitoris now shows both of its force dispositions, Disruption and Take and Hold.

## 0.291.4 (2026-12-03)

### Patch Changes

- 9ed587e: [rosters] Lists on a retired rules version move to the current rules, keeping everything the current rules still allow.
- dff1e23: [rosters] Moving a list to another rules version keeps its Enhancements and upgrades when a Detachment only changed its ID.

## 0.291.3 (2026-12-03)

### Patch Changes

- a8cf2be: [rosters] An imported list that prints a unit's icon or helix gauntlet on no model now places it as a saved list would, on the Champion for Chaos Space Marine Legionaries, Chosen and Chaos Bikers, and asks you to check it.
- a8cf2be: [rosters] Importing a NewRecruit list now reads its Chaos Bikers, which it names Bikers, with the wargear each model carries.
- a8cf2be: [rosters] Importing a NewRecruit list in the WTC layout now keeps which model carries each piece of wargear it prints under a model, such as a Khorne Berzerker's icon.
- 6692d76: [rosters] A saved choice the current rules no longer have shows only with its Reset options, not again as an unknown ID under Could not check every rule.
- 6692d76: [rosters] A unit the current rules no longer have keeps its card in your list, marked no longer available, so you can see it and choose a current unit.

## 0.291.2 (2026-12-03)

### Patch Changes

- b6acd4b: [rosters] A saved list that never said which model carries a unit's icon or helix gauntlet now names the model it went on, so you can change it or keep it there.
- 7fca0e9: [reference] Faction pages list only the faction's own matched-play datasheets, and allied units appear in the roster builder's allies section.
- 63f11b5: [battles] An army whose rules version retired shows its roster as the list's text, and its faction without a link to pages that left with that version.
- 4cbe9aa: [battles] A battle played on a rules version that has since retired still shows its armies' factions, Detachments and Stratagems as they were played.

## 0.291.1 (2026-12-03)

### Patch Changes

- 239417a: [app] Grading a list again shows its grades at once, and the first grade after an update no longer waits several seconds.
- ecd7ae0: [app] Grading a large army no longer pauses the site for everyone else while it runs.
- c70c46e: [simulator] A matchup that was already simulated now shows its result at once after an update.

## 0.291.0 (2026-12-03)

### Minor Changes

- a119747: [rosters] A wargear choice that fills a named place or role, such as a tank's sponsons, now says it beside the choice's heading, and a read loadout says it after each weapon taken there.

## 0.290.10 (2026-12-03)

### Patch Changes

- 9d7aad8: [rosters] Guardian, Storm Guardian, Windrider, Corsair and Ynnari units no longer take a second Leader when a Warlock Conclave, Warlock Skyrunners, or Yvraine with the Visarch is attached to them.

## 0.290.9 (2026-12-03)

### Patch Changes

- 87ffa38: [assistant] An assistant checking a list no longer suggests a second free item a unit can take only once, such as a Legionaries squad's Chaos Icon.

## 0.290.8 (2026-12-03)

### Patch Changes

- 8f5f1b1: [rosters] The roster library no longer scrolls sideways, and a variant's changes now show as chips on one line in the library and the editor's Variants panel, counted, such as "+3 units · −6 units · 1 changed", when more than three different units change.

## 0.290.7 (2026-12-03)

### Patch Changes

- 5ed4b95: [rosters] Going back to a roster that was deleted or that you can no longer open shows that it is missing again, instead of the error page.

## 0.290.6 (2026-12-03)

### Patch Changes

- ec2b666: [rosters] A 10-model Legionaries squad can no longer take two of the same special or heavy weapon.

## 0.290.5 (2026-12-03)

### Patch Changes

- deb478a: [rosters] Importing a New Recruit list now says when a unit came in without wargear the list prints, such as a Crisis squad's third Shield Drone.
- 0c4ce41: [rosters] Importing an official app export from current data now says when a unit came in at different points from the list.
- 0c4ce41: [rosters] Importing a list in the official app's names, such as an official app or Warscribe export, now says when a unit's wargear came in differently from what the list prints.
- 0c4ce41: [rosters] An imported list that prints a Vertus hurricane bolter now reads it as the unit's hurricane bolter.

## 0.290.4 (2026-12-03)

### Patch Changes

- 75edf42: [rosters] A unit over a wargear limit where some wargear counts for more than one, such as a Daemonic Charioteer's Daemon of Blood, now names the wargear and how much each counts for, instead of the options it comes from.

## 0.290.3 (2026-12-03)

### Patch Changes

- a1c323b: [rosters] Black Templars Gladiator Valiants no longer charge for their two standard multi-meltas: 145 points, not 165.

## 0.290.2 (2026-12-02)

### Patch Changes

- a35e3f0: [rosters] An imported official app list now brings in a unit it prints without model lines, such as a lone Piranha, as one model at its printed points.
- aa1fd17: [rosters] A list imported in the official app's names, such as an official app or Warscribe export, now keeps each unit at the size it prints, and says when the datasheet no longer fields that size.

## 0.290.1 (2026-12-02)

### Patch Changes

- d6b4536: [rosters] A variant's row in the library now reads as the Variants panel does: "Variant 2" unless you renamed it, with the units it adds, removes and changes named in place of counts.

## 0.290.0 (2026-12-02)

### Minor Changes

- 57b470c: [rosters] Variants in the roster editor now compares your list with the others in its group in place: each unit is marked added, changed or removed as you edit, and the panel beside the roster shows what every list changes from the base.

## 0.289.2 (2026-12-02)

### Patch Changes

- 98238eb: [rosters] A variant no longer counts a unit as a changed loadout when only its nickname or note differs from its base.

## 0.289.1 (2026-12-02)

### Patch Changes

- 99a0f81: [rosters] An imported list holding a T'au Commander in Enforcer or Coldstar Battlesuit, or a Defiler, whose weapons could sit in either of two slots now keeps the unit's wargear choices editable as the builder offers them.

## 0.289.0 (2026-12-02)

### Minor Changes

- 980d0aa: [app] Your collection now shows each datasheet with a large photo of your models, with more room between armies.

## 0.288.9 (2026-12-02)

### Patch Changes

- 5245c81: [rosters] Switching whether a specialist such as a Tempestus medic keeps their lasgun no longer empties the unit panel.

## 0.288.8 (2026-12-02)

### Patch Changes

- bd1b34d: [rosters] An imported list that prints a Pathfinder Team's drone burst cannon or The Twin Lance's twin pulse blasters now keeps the unit's wargear choices editable as the builder offers them.

## 0.288.7 (2026-12-02)

### Patch Changes

- 4cabccf: [rosters] A limit on how many of a piece of wargear a unit can take now names the wargear, such as a Tempestus Command Squad taking at most 1 Hot-shot laspistol and Medi-pack, instead of naming its option groups.
- a0d5847: [rosters] A Tempestus Command Squad, Plague Marines, Deathwing Terminators and squads like them now list the models keeping their weapon, a group for each weapon swapped in, and each specialist such as a Master Vox once, with what counts toward the squad's limit on swaps.

## 0.288.6 (2026-12-02)

### Patch Changes

- 11ec276: [rosters] Wargear such as a Kroot Farstalker's Pech'ra or a Grey Knights Terminator's Ancient's Banner now shows its rule once in the loadout, without repeating its name above it.

## 0.288.5 (2026-12-02)

### Patch Changes

- 0533277: [rosters] Custodian Wardens are now built as the official app prints them, with its sizes, weapon counts and wargear.

## 0.288.4 (2026-12-02)

### Patch Changes

- 2ba26dc: [rosters] Wolf Scouts, Pathfinder Teams and Stealth Battlesuits are now built as the official app prints them, with its sizes, weapon counts and wargear.

## 0.288.3 (2026-12-02)

### Patch Changes

- 87112ed: [rosters] A unit's loadout in View mode and in battles counts every weapon its paired sponsons carry, so a Leman Russ with heavy flamer sponsons shows three heavy flamers and a fully sponsoned Baneblade four lascannons and five twin heavy bolters.

## 0.288.2 (2026-12-02)

### Patch Changes

- 2b191cd: [rosters] Roster grades now say when the AI is checking, grading or updating your roster, so you know the result is on its way.
- 2b191cd: [rosters] Reopening Roster grades while an assessment is still running no longer says you have hit the assessment limit.
- 9573c9a: [rosters] Unlisted rosters can now get built-in AI grades, and grading your own private roster offers to make it public first.

## 0.288.1 (2026-12-02)

### Patch Changes

- f972dda: [rosters] A Tempestus Command Squad's Scion plasma gun and grenade launcher no longer read as if the Tempestor Prime carried them.

## 0.288.0 (2026-12-02)

### Minor Changes

- b5bcb90: [rosters] Ask AI how a public roster plays and what its plan depends on.

### Patch Changes

- 91d6cf2: [rosters] Let AI choose combat examples that fit the roster’s game plan and explain the conditions behind the result.
- c691576: [rosters] See who can take over a key job if your game plan loses a unit or its support.
- bc2083b: [rosters] See the biggest weakness in your roster’s game plan and one concrete adjustment to try.
- c7b8513: [rosters] Roster grades use the army rules and the abilities, stats and weapons your units actually field.
- f013130: [rosters] Roster grades wait for your saved changes to sync when you make a roster public.

## 0.287.21 (2026-12-02)

### Patch Changes

- 0fc454c: [reference] A character's aura or psychic rule printed under its own heading, such as Commissar Yarrick's Inspiring Hero, now shows its summary.
- 1e726b6: [rosters] Wargear a unit can take either alongside a weapon or in its place, such as the Tempestus Command Squad's Medi-pack, now says which row keeps the weapon and shows its rules once.
- fa1123e: [rosters] Wargear options whose name differs from their datasheet's only by a hyphen, space or apostrophe, such as Tempestus Aquilons' sentry hot-shot volley gun, now show their weapon profile.

## 0.287.20 (2026-12-02)

### Patch Changes

- c19cb14: [rosters] Units built from army data now get the keywords their wargear, Enhancements and upgrades grant, such as a Marker Drone's Markerlight, a Phantasm Grenade Launcher's Smoke and Grenades, and the Flyboss upgrade's Character.

## 0.287.19 (2026-12-02)

### Patch Changes

- d162713: [rosters] Imperial Agents Sanctifiers' Missionaries can now take the Ministorum flamer their datasheet gives them.

## 0.287.18 (2026-12-02)

### Patch Changes

- 837dc0c: [rosters] Choosing an Enhancement no longer nudges the options below it down.
- 2c46a6e: [rosters] A unit's loadout keeps its tool buttons at the top right on a phone, beside the first line of a long name.
- 3eec71d: [rosters] Wargear in a loadout now shows its points in the same outlined badge as an Enhancement, beside its name.
- e2b9afd: [rosters] The roster footer takes less room: its progress bar runs along the top edge, the buttons sit at the right and the note for unsaved rosters is shorter.
- 38c1ace: [rosters] Simulate combat and the variant switcher no longer dim each time the roster saves.

## 0.287.17 (2026-12-02)

### Patch Changes

- 60130dd: [rosters] Adepta Sororitas Sanctifiers and Servitor Battleclades can no longer take more of each special weapon than their datasheets allow.

## 0.287.16 (2026-12-02)

### Patch Changes

- a92c4a3: [rosters] A unit's card now shows the Enhancement its Detachment gives it, such as a C'tan's binding in Pantheon of Woe, with its points and rule.

## 0.287.15 (2026-12-01)

### Patch Changes

- 2b7fd89: [rosters] Wargear the army data spells differently from its datasheet, such as the Astraeus's las-rippers, now shows its weapon profile in the loadout.

## 0.287.14 (2026-12-01)

### Patch Changes

- a2a4e6b: [rosters] A list with two units that must otherwise be the Warlord, as Belisarius Cawl and Thulia Ghuld, opens again instead of crashing.
- a2a4e6b: [rosters] A VS Data pick holding the Warlord no longer leaves its list asking for one.

## 0.287.13 (2026-12-01)

### Patch Changes

- a65933b: [rosters] Loadouts now show each wargear choice in its own box saying what it allows, such as "One of these" for an Impulsor's sponsons or "Up to one of these" for its four arrays, with the weapon the unit starts with inside the box.

## 0.287.12 (2026-12-01)

### Patch Changes

- 4520453: [rosters] A copied roster no longer names the list it was copied from under its name.

## 0.287.11 (2026-12-01)

### Patch Changes

- a8d53d1: [simulator] The Deathwing Terminator chainfist's Hunter profile now only applies against MONSTER and VEHICLE targets in the simulator.

## 0.287.10 (2026-12-01)

### Patch Changes

- 6e9e087: [battles] A Wolf Guard Terminator Pack Leader given a storm shield now starts a battle with the extra wound the shield gives.
- ba56823: [battles] Units whose models the army data names differently, such as Saint Celestine or a Terminator Assault Squad, now track each model's own wounds in a battle.

## 0.287.9 (2026-12-01)

### Patch Changes

- 5f5fa8e: [rosters] A Terminator Sergeant's Thunder Hammer and Storm Shield now show as one choice, as they are always taken together.
- 8c2804b: [app] On a phone, the tab you tap lights up straight away instead of once its screen has loaded.
- 81d5b15: [app] Home, Rosters and Battles open faster when you switch between them, most of all on a phone.
- 47943b6: [app] A screen you opened in the last half hour shows again at once when you come back to it, and updates in place.

## 0.287.8 (2026-12-01)

### Patch Changes

- 8efcb6e: [rosters] Chaos Daemons Bloodcrushers, Bloodletters, Daemonettes, Plague Drones, Plaguebearers and Seekers now build as the official app prints them.
- 341b4f2: [rosters] Death Guard Plague Drones and Plaguebearers now build as the official app prints them.
- 915b8f6: [rosters] Emperor’s Children Daemonettes and Seekers now build as the official app prints them.
- 341b4f2: [rosters] World Eaters Bloodcrushers and Bloodletters now build as the official app prints them.

## 0.287.7 (2026-12-01)

### Patch Changes

- 629773b: [simulator] Weapons an Enhancement gives, such as Imperium's Sword, now fight in the simulator.
- 629773b: [assistant] An assistant's combat simulation names the Enhancement a unit takes in its own selections, not only one the assistant names for it.

## 0.287.6 (2026-12-01)

### Patch Changes

- ca3a8f7: [rosters] Breacher Teams, Broadside Battlesuits, Cadre Fireblades, Commanders in Coldstar and Enforcer Battlesuits, Ethereals and Strike Teams now build as the official app prints them.

## 0.287.5 (2026-12-01)

### Patch Changes

- 8e07173: [rosters] Deathwatch Terminator Squads and Deathwatch Veterans are now built as the official app prints them, so a Terminator with a storm shield shows its extra Wound on its own line.
- a30bcc0: [rosters] Deathwing Knights and the Deathwing Terminator Squad are now built as the official app prints them.

## 0.287.4 (2026-12-01)

### Patch Changes

- a4f1599: [rosters] Imperial Navy Breachers now build as the official app prints them.

## 0.287.3 (2026-12-01)

### Patch Changes

- 52d4654: [rosters] The Space Marine Captain with Jump Pack is now built as the official app prints it.
- 30dcda0: [rosters] Brotherhood Terminator Squads are now built as the official app prints them.
- fbcdb4a: [rosters] The Space Wolves Venerable Dreadnought is now built as the official app prints it.

## 0.287.2 (2026-12-01)

### Patch Changes

- c0e8133: [rosters] Acolyte Hybrids with Hand Flamers now build as the official app prints them.
- 95c4eb4: [rosters] The Canoness now builds as the official app prints it, so a Canoness with a plasma pistol and a power weapon can take a Rod of Office.

## 0.287.1 (2026-12-01)

### Patch Changes

- f4e98c4: [simulator] A stratagem or ability that caps its mortal wounds, such as Wrath of the Lion, no longer shows a chance to destroy above 100%, and an attached unit rolls one that gives a die per model for all its models under one cap.

## 0.287.0 (2026-12-01)

### Minor Changes

- 29bd7be: [rosters] A new compact loadout view tags each weapon as ranged or melee and folds its profiles away, set from the unit pane or the roster menu's Display section.
- 29bd7be: [rosters] Every unit's loadout now lists each weapon once, with what an option replaces and how many the unit can take shown before you press it.
- 29bd7be: [simulator] The simulator's loadout uses the same weapon cards as the roster builder.

### Patch Changes

- 29bd7be: [rosters] Reading a unit now shows its weapons under the same Loadout, Ranged and Melee headings as building it.
- 85b8d2a: [rosters] Reviewing a roster setup change now lists the Enhancements it takes off units added from the current datasheets.
- 29bd7be: [rosters] A Shield-Captain's Praesidium Shield now shares a row with the weapon it comes with, and its points show on that row.
- 29bd7be: [rosters] The points shown under your last weapon swap no longer include an Enhancement or upgrade picked afterwards.
- 29bd7be: [rosters] Wargear such as a Cadian Vox-caster now shows its rule under its row before you take it.

## 0.286.0 (2026-12-01)

### Minor Changes

- 961e50a: [rosters] Discover shows available lists down to tenth place at tournaments with at least 16 players.

## 0.285.21 (2026-12-01)

### Patch Changes

- 36e09b9: [simulator] A Tidewall Shieldline with its Defence Platform is attacked as the Shieldline alone, instead of counting the platform as a second Shieldline.
- a5a5db5: [simulator] Units whose models have different stat lines, such as a Dark Commune or a Catachan Command Squad, now lose models in the order their datasheet prints them, which changes some expected losses and the Survive a volley grade those units get.
- 357d9f9: [simulator] Units the simulator refused as a target because their models are named differently in the army data, such as Saint Celestine or a Terminator Assault Squad, now calculate.

## 0.285.20 (2026-12-01)

### Patch Changes

- dd34409: [rosters] Crisis Fireknife, Starscythe and Sunforge Battlesuits now build as the official app prints them, so a Shas’ui with a Shield Drone shows its extra Wound on its own line.

## 0.285.19 (2026-12-01)

### Patch Changes

- fc29a69: [rosters] Every unit's summary stats show the line most of its models have.

## 0.285.18 (2026-12-01)

### Patch Changes

- 3c16faa: [rosters] A squad no longer counts or charges for wargear held by a model it has dropped.
- 4133397: [rosters] Importing a Terminator Squad with two cyclone missile launchers now keeps both.
- cd82212: [rosters] A weapon in a kit every model of a unit takes now counts once per model, as two Cadian Shock Trooper Sergeants' laspistols or a Deathwatch Terminator squad's storm bolters, in loadouts, printed rosters, exports and the simulator.

## 0.285.17 (2026-12-01)

### Patch Changes

- 722d415: [rosters] Units whose options only partly match the catalogue now show the wargear you chose, where that keeps the unit's models.

## 0.285.16 (2026-12-01)

### Patch Changes

- eaed93b: [rosters] A unit whose saved wargear VS Data has retired now asks you to reselect its options instead of quietly changing loadout.

## 0.285.15 (2026-12-01)

### Patch Changes

- 58708d0: [battles] Units now start a battle at the wounds their wargear gives, as the list's datasheet shows them.

## 0.285.14 (2026-12-01)

### Patch Changes

- bceb204: [rosters] A model whose wargear changes its characteristics, such as a Crisis Shas’ui with a Shield Drone, shows them on its own line of the datasheet.

## 0.285.13 (2026-12-01)

### Patch Changes

- 686af8f: [rosters] A saved or imported Dominion Squad, Servitors or Chaos Bikers unit with a special weapon no longer also keeps the weapon it was swapped for, such as a Dominion's storm bolter beside her meltagun.

## 0.285.12 (2026-12-01)

### Patch Changes

- 6d48a55: [rosters] Characters and vehicles with optional wargear, such as a Lokhust Lord's Resurrection Orb or a Land Raider's hunter-killer missile, now get the wargear card that lists each weapon once.
- 5448418: [rosters] The wargear card that lists each weapon once no longer offers a weapon there's no room for under a shared limit, such as a second Bellatus Reaper Chainsword on a Knight Destrier; pressing one did nothing or dropped a weapon.

## 0.285.11 (2026-12-01)

### Patch Changes

- 7a21f39: [rosters] The Tidewall Shieldline's datasheet shows its Tidewall Defence Platform ability.

## 0.285.10 (2026-12-01)

### Patch Changes

- e07fa59: [rosters] Lists on MFM 1.4 and 1.5 no longer offer Detachments those rules versions didn't have.

## 0.285.9 (2026-12-01)

### Patch Changes

- 016a153: [rosters] A squad given a different weapon on some of its models, such as Invader ATVs with one multi-melta, keeps every model's own gear.

## 0.285.8 (2026-12-01)

### Patch Changes

- c819dd9: [battles] The Reserves step shows a Deathwatch Corvus Blackstar's transport rule.
- 3807884: [rosters] Datasheets show the characteristics a unit's wargear always changes, such as the Wounds an Ogryn Bodyguard's Slabshield gives.

## 0.285.7 (2026-11-30)

### Patch Changes

- d1b9fd2: [reference] Under the Cult of the Arkifane Detachment, Heretic Astartes vehicles show their 5+ invulnerable save.

## 0.285.6 (2026-11-30)

### Patch Changes

- 7ac24c1: [simulator] Count a wargear bonus a datasheet already shows once, however the catalogue spells its name, as a Storm Shield's extra Wound.

## 0.285.5 (2026-11-30)

### Patch Changes

- 04e992a: [rosters] A T'au unit's gun drone now shows as a Gun Drone in an exported list, not as its twin pulse carbine.

## 0.285.4 (2026-11-30)

### Patch Changes

- 4aa8ca6: [battles] Show a Detachment rule's summary in its alert, which showed none.
- 4aa8ca6: [battles] Describe each alert on your watch as the app does, by the rule of the unit it alerts for.

## 0.285.3 (2026-11-30)

### Patch Changes

- fdf614e: [rosters] Cached tournament list source data in R2 so new servers can load tournament lists before the upstream refresh finishes.

## 0.285.2 (2026-11-30)

### Patch Changes

- aeac2b8: [rosters] Tournament lists stay ready right after an update even when their saved details change shape, instead of waiting for the first visitor or re-import.

## 0.285.1 (2026-11-30)

### Patch Changes

- 104d217: [rosters] Discover lists and roster pickers load faster, especially after an update.

## 0.285.0 (2026-11-30)

### Minor Changes

- db8dc75: [rosters] Discover's Unit filter can ask how a unit was fielded, and how many units like it a list takes, built with the roster builder's own controls.

### Patch Changes

- b87c585: [app] A filter lists the values you have selected or ruled out first.
- 46d3d2f: [simulator] A unit picker centres its faction mark and unit name in the field.

## 0.284.1 (2026-11-30)

### Patch Changes

- c1e4d14: [simulator] A Stratagem or Detachment rule shows its own summary: the Adeptus Custodes' Martial Mastery now has one, and Armour of Contempt in Tactical Brethren shows that Detachment's.
- 3414188: [reference] Crucible datasheets spell weapon keywords and explain them as matched-play datasheets do.

## 0.284.0 (2026-11-30)

### Minor Changes

- 2cd569a: [rosters] A character whose wargear only swaps weapons, such as a Lieutenant, lists each weapon once, shows what each pick adds and replaces before you press it, and lets you undo the last change.

## 0.283.8 (2026-11-30)

### Patch Changes

- d709a86: [rosters] A Space Marines Lieutenant's master-crafted power weapon has one profile, 5 attacks at strength 6, whichever option it comes from.

## 0.283.7 (2026-11-30)

### Patch Changes

- 483449d: [reference] More transports show a summary of their Transport rule, on datasheets, in the list builder and when embarking units before a battle.

## 0.283.6 (2026-11-30)

### Patch Changes

- 2653f51: [rosters] Importing an official-app list now gives each unit the wargear, squad size and Enhancement the list prints, where the old reading counted a weapon or a model wrong.
- 54a2bc5: [rosters] Importing a New Recruit list now gives each unit the wargear, Chaos mark and Enhancement the list prints, where the old reading counted a weapon wrong or left a mark unread.

## 0.283.5 (2026-11-30)

### Patch Changes

- 80c0dd6: [reference] The Falcon, Wave Serpent and Vampire Raider datasheets name the units their transport exclusion excepts.
- 80c0dd6: [reference] The Hierophant and Tyrannocyte datasheets say only models with more than 1 Wound take up extra transport space.

## 0.283.4 (2026-11-30)

### Patch Changes

- 4310b44: [rosters] Discover's filter counts are ready straight after an update, instead of the first search after one waiting or failing.
- cd92566: [rosters] Discover greys out a filter value that would find no lists, instead of letting you choose it.

## 0.283.3 (2026-11-30)

### Patch Changes

- 70dc88e: [simulator] A rule option only some units may take, as Spear Thrust and Sabre Swing's both abilities for MOUNTED units, is offered only to those units.
- fb2e611: [rosters] Changing an option on a unit updates its wargear counts instantly again.

## 0.283.2 (2026-11-30)

### Patch Changes

- facb4bc: [rosters] Dark Reapers, Dragon Knights, Fire Dragons, Howling Banshees, Striking Scorpions, Swooping Hawks, Warp Spiders and Wraithblades are now built as the official app prints them.
- facb4bc: [rosters] Cadian Shock Troops, Catachan Jungle Fighters, Death Korps of Krieg, Krieg Combat Engineers, Tempestus Scions and the Militarum Tempestus Command Squad are now built as the official app prints them.
- facb4bc: [rosters] Chaos Bikers, Chosen, Nemesis Claw, Possessed, Deathshroud Terminators, Plague Marines, Infractors, Tormentors, Rubric Marines, Tzaangors and Khorne Berzerkers are now built as the official app prints them.
- facb4bc: [rosters] Sanctifiers, Zephyrim Squads, Infiltrator Squads, Spectrus Kill Teams, Aquila and Deathwatch Kill Teams, Inquisitorial Agents and Subductor Squads are now built as the official app prints them.
- facb4bc: [rosters] Hellions, Incubi, Reavers, Acolyte Hybrids with Autopistols, the Hekaton Land Fortress, Hernkyn Pioneers, Canoptek Macrocytes and Lychguard are now built as the official app prints them.

## 0.283.1 (2026-11-30)

### Patch Changes

- e7c8348: [battles] Canis Rex, Terminator Assault Squads and Wolf Guard Terminators now record each model's wounds in a battle.

## 0.283.0 (2026-11-30)

### Minor Changes

- 68c17f4: [battles] A group organizer can now referee a game between other members: everyone is seated at once and can join in from their phones, while the organizer can run every side from theirs.

### Patch Changes

- eedce0c: [battles] A counted scoring award no longer squeezes its wording into one word per line on a phone.

## 0.282.0 (2026-11-30)

### Minor Changes

- eefe59f: [simulator] Calculate attacks with or against a unit whose attachments break the rules, such as a lone Support character, while still showing which rule it breaks.

## 0.281.0 (2026-11-30)

### Minor Changes

- 3fb7f86: [rosters] Discover community rosters, armies fielded in battles, and top-four tournament lists together, with live copy and open counts and a Trending sort.
- 2818c2a: [rosters] Discover's filters say how many lists each choice would find beside the others, and only offer detachment combinations a list could take.
- de00d9b: [rosters] Filter Discover and public rosters by unit, and ask Detachment or Unit filters for lists that have every choice rather than any.

### Patch Changes

- 2818c2a: [rosters] Keep dividers flush with roster rows while Discover and Tournament lists load.

## 0.280.68 (2026-11-30)

### Patch Changes

- a2e7fa3: [rosters] Corsair Voidreavers are now built as the official app prints them, including at most one blaster or shredder for every 5 models.

## 0.280.67 (2026-11-30)

### Patch Changes

- 7ff6bcb: [battles] Battle choices such as Blessings of Khorne and the Orders now show what each option does when you point at its chip.
- db3f172: [reference] In earlier rules versions, Brother Corbulo, Captain Tycho, Chaplain Cassius, Ferren Areios and Gabriel Seth no longer list Inner Circle Companions or Deathwatch Veterans among the units they can lead.
- db3f172: [rosters] Ferren Areios, Chaplain Cassius and the Imperial Space Marine no longer join units their datasheets don't list: Ferren Areios no longer leads Vanguard Veteran Squads, Inner Circle Companions or Deathwatch Veterans, and Cassius and the Imperial Space Marine no longer join a Vanguard Veteran Squad with Jump Packs.

## 0.280.66 (2026-11-30)

### Patch Changes

- 9aabfa4: [battles] A battle choice that combines two options names them the way it names each one.

## 0.280.65 (2026-11-30)

### Patch Changes

- 08f6c66: [battles] The side panel keeps missions and Stratagems in the same order in every phase.

## 0.280.64 (2026-11-30)

### Patch Changes

- 170af05: [battles] Mirrored World now asks which of its primaries both sides play, agreed or rolled, and scores that one for both.
- 170af05: [battles] Scrambled Communications now gives each side its opponent's primary, from setup through scoring.
- 986a8bf: [battles] Blessings of Khorne, Blood Tithe, Combat Drugs, Experimental Augmentations and Try Dat Button! list each option once and let you pick as many together as the rule allows, including options that change no attack.

## 0.280.63 (2026-11-30)

### Patch Changes

- 4bf404b: [rosters] A model's wargear invulnerable save, such as a Corsair Voidreaver Felarch's Mistshield, now shows on that model alone, on its datasheet, in its loadout and in the simulator.

## 0.280.62 (2026-11-30)

### Patch Changes

- 0039a6c: [rosters] Haloscreed Battleclade, Brood Brothers Auxilia, Dêlve Assault Shift and Needgârd Oathband rules now show their summary beside battle choices, instead of an empty card.
- 0039a6c: [rosters] A battle choice's rule card says "No description available." when it has no summary, instead of opening empty.

## 0.280.61 (2026-11-30)

### Patch Changes

- ed3fdf1: [rosters] The Node and Prime Organism and the Proteus and Spectrus Kill Teams [Legends] show Burrowing Claws or a Jump Pack only when they take one.
- 59d26e2: [rosters] Abilities from optional wargear, such as the Wulfen's Death Totem, show only when a model takes it.
- 59d26e2: [rosters] Abilities from wargear a unit swaps away, such as a Crucible Hordeboss's Thunderous Dakkastorm once it takes another upgrade, no longer show after the swap.
- f0ab53f: [rosters] Units now show the abilities of the wargear they take, such as a Daemon unit's icon or instrument, a Custodian Wardens' Vexilla or Lychguard's dispersion shields.

## 0.280.60 (2026-11-30)

### Patch Changes

- ff2a819: [simulator] The Triumph of Saint Katherine's weapons now lose half their Attacks while it has 1-6 wounds left.
- 1df0e2f: [reference] A datasheet's wargear options now say when a limit counts every so many models across several options, as a Corsair Voidreaver squad's one blaster or shredder in five.
- dcf62c3: [reference] A Corsair Voidreaver's blaster or shredder option now also says it can replace a shuriken rifle, as the card does.

## 0.280.59 (2026-11-30)

### Patch Changes

- 73e298e: [battles] Pointing at a battle choice's chip, as an Order or a Blessing of Khorne, shows that option's own summary where VS Data writes one.
