---
name: plan-a-matchup
description: Plan how a player's Warhammer 40,000 list takes on one opponent with Praetorium's simulator and mission data. Use when someone asks how to play their list against an army, which of their units handle the opponent's threats, or who should play the objectives.
---

# Plan a matchup

## Ask first

You need the player's list, the opponent's faction or list, and both Force dispositions. Ask for any you don't have. For a saved list, call `get_my_roster` and use its `summary` and `roster`.

## Plan it

1. Call `get_mission_matchup` with both dispositions, adding the pack only when the player named one. Note what each side's primary mission scores and the deployment and terrain options.
2. When you have both lists, call `compare_rosters` with the player's list attacking and again with the opponent's list attacking. Each call runs every unit against every unit, so don't call `simulate_combat` once per pairing. Use `bestAttackerOf` to see which of the player's units answers each enemy unit, and the reversed call's `bestTargetOf` to see what each enemy unit threatens. Rank them with `rankBy` `pointsRemovedShare` or `woundsLostShare` when overkill on a cheap unit would otherwise come out best. To switch on the Detachment rules and stratagems each side will use, pass `attackerRules` and `defenderRules` with the rule ids and choice numbers `simulate_combat` lists for the unit of that side with the most options of each rule (a unit lists only the options its keywords allow), and the conditions the army plays in, such as a charge, as `modifiers`. Read `chosenRules` for the option taken and the units each rule reached and `ignoredModifiers` for modifiers that changed nothing, and never describe a rule as applied to a unit `chosenRules` doesn't list under `units`. Each cell is judged alone, so a stratagem used once per phase is counted in every cell: read it as what one unit gains, as step 5 does. If a result is `partial`, use its finished pairings and say which are missing.
3. Name the opponent's key threats: the two or three units most likely to hurt the player's list or hold objectives. When you only know their army, pick them from `list_units` for their faction and call `simulate_combat` for each threat against the player's units that could answer it, and for the threat attacking the units it is most likely to reach.
4. To look closer at one pairing, such as with a stratagem, a charge, cover or losses, call `simulate_combat`. Field every unit from a saved list, never from its datasheet: pass its pick's `entryId` with its `vs` when it has one, or its `models`, `choices` and `spreads`, with its attached picks and each side's detachment. A unit marked `loadout` `default` took its datasheet's default wargear, so its numbers don't describe the saved list; field it again before using them.
5. Simulate the stratagems each side would spend on the pairings that matter, such as a damage reduction or a re-roll, and compare with a run without them. Each stratagem, Command Re-roll included, is used once per phase across the whole army, so give it to one attacking unit in a phase, not to each. The simulator doesn't value CP, so weigh the economy yourself from the rules' summaries: the CP each player gains each battle round, abilities that generate CP and what ends them, and rules that make the opponent's stratagems cost more.
6. Decide jobs: which units answer each threat, which play the primary mission, and which screen or take actions. Base it on the simulated numbers and what the mission scores.
7. Read what the plan depends on. Weapon ranges and keywords are in each unit's `get_reference_record` profiles, so don't fetch them upstream. For what abilities, detachment rules and stratagems do, `get_reference_record` and `list_units` with the detachment give each one's `ruleSummary`, VS Data's summary of it. To find which units have an ability that does something, such as keeping an objective, call `search_reference` with the words such a rule would use and the faction.
8. Report the plan with the numbers it rests on and the simulator links. Read every result's `notCalculated`, refused phases and `ignoredModifiers`, and say what each left out rather than presenting the number as complete.

Simulations show which units answer which, not who wins: in tournament games, the side that out-damaged the other in the simulator won no more often than not. Present the plan as jobs for units, never as odds.

Don't estimate damage yourself or describe a mission card from memory. Simulations are at full strength with the rules and modifiers you chose, `compare_rosters` with passive rules alone unless you passed some, so say what they leave out, such as range, terrain and the order units act in.
