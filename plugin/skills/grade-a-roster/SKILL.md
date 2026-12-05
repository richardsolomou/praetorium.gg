---
name: grade-a-roster
description: Grade a Warhammer 40,000 army list with Praetorium, explain what it does well and lacks, compare it with winning tournament lists, and tune it with tested swaps. Use when someone asks how good their list is, what it is missing, how to improve it, or before handing over a list you built.
---

# Grade a roster

## What the grade can and can't say

The headline is a coverage grade: which jobs a list can do (board control, mobility, damage and durability), measured by the simulator at full strength with passive rules only. Detachment rules are rarely passive, so grades rarely tell detachments apart. They don't measure how strong the list is. `weights` says how the scores combine: every scored measure counts the same within its category, every category the same overall, and the overall stays between the weakest and strongest category. The weights apply to percentiles before they become the scores shown, so averaging the shown scores won't give the overall.

Each unit's `rules` says what its numbers include: `applied`, `off` (with why: a stratagem, another unit's ability, or a condition) and `unsupported`, which the simulator can't model, such as healing and returning models. Name an `off` or `unsupported` rule when a conclusion depends on it.

Praetorium checked them against tournament games where both lists were known:

- The players decided far more than the lists did.
- The overall grade went with winning only slightly.
- Of the list measures, more units and an even spread of points went with winning most, by about 5 points of win rate for a typical difference.
- Fielding more of the units the army's winning lists share went with winning by about 3 points, measured across the whole army's lists, not within one detachment.
- A missing damage target did not go with losing, and neither did being out-damaged in the simulator.

Those games were 2,000-point lists. At any other battle size, `calibration.lists` is `drawn`: the list is placed among lists drawn from 2,000-point tournament lists, and nothing shows that more units or an even spread win at that size. Say so before you report a grade, and weigh those two measures as untested.

So never call a list competitive or weak from its grade, and never present a grade or a simulation as a win rate.

Judge a list against its own army's shape. An elite army fields few units that take a big commitment to remove, and a horde fields many fragile ones. Missions rarely need every objective. More units, or enough to hold every objective, is never a goal on its own.

A character joined to a unit counts inside that unit, so its buffs never show as its own job. What it adds is in its unit's `attached` instead: for each target, the share of one target the unit takes in a turn with it and without it, and `sustained`, the share of the unit's wounds two turns of the reference attackers take with it (`lostWith`) and without it (`lostWithout`), with recovery between the turns, so a leader's healing, such as a Resurrection Orb, counts. `volley` repeats `sustained` under its older name and is deprecated; read `sustained`. A lower share with it can also come from the leader's own wounds rather than protection it gives, so simulate the unit as the defender before crediting a leader with keeping it alive.

The damage rows count each unit's shooting in full and its fighting by its chance to charge by round two, which the reach row gives per unit: a slow melee unit's `shares` can read high while it adds little to the row. Reach Advances in round one and counts a fixed Advance, such as the Translocation Shroud's, and a standing Advance and charge, never a stratagem. A unit costing up to 5% of the battle size counts as a screen.

A unit's `jobs` credit it with each target it takes half of alone, and with "Helps with" each one it takes a fifth of, so a unit that finishes what another starts still shows. `shares` gives the exact shares, and `per100Points` what its points buy: damage, and a `durability` index: how much of two turns of the reference attackers its points absorb, so a cheap fragile unit can score higher than a costly tough one. `sustained` gives the unit's own share lost over the two turns (`lost`), the share without its recovery (`withoutRecovery`) and the recovery rules applied. `supportedBy` names a nearby unit whose aura adds to its recovery, such as a Canoptek Reanimator's, with the share lost with the aura and without it; each copy of such a unit is counted beside the one unit it saves most, and that unit carries the job "Adds to the recovery of" it. To judge how hard one unit is to remove, simulate it as the defender; a leader's `sustained` shares show what the leader adds. The Durability rows describe the whole list, not one unit, and this index is per point. `wargearLeftOut` names free wargear the unit leaves off and what it would change. Leaving it off can be a deliberate trade-off, such as a faster unit with a worse save. `check_roster` lists such wargear under `wargearTradeOffs` when taking it would make any model worse; never call leaving it off a mistake.

Be straight with the player. Base every judgement of a unit or the list on a number from a tool, and lead with what the list lacks. If the player disagrees without new information, keep your assessment and explain it again rather than softening it. If they built the list for fun, for theme or from the models they own, judge it against that goal. Say where it departs from what wins rather than pretending it doesn't.

## Assess the list

You write the assessment from Praetorium’s evidence. The player’s plan, the mission and the opponent can change what a unit contributes.

1. Get the roster. `check_roster`, `grade_roster` and `compare_rosters` take a saved roster's id or praetorium.gg link in place of the roster: a public or unlisted roster, or the player's own when you are connected over MCP with read access. Otherwise pass the roster `get_my_roster` returns; find the player's with `list_my_rosters`. For a draft, use the shape `save_roster` takes. Ask about its plan when the answer would change your assessment. Otherwise state what plan you infer.
2. Call `check_roster` for points, problems and unchecked restrictions. Read the relevant army, detachment and unit rules through `get_reference_record`. Call `grade_roster` for the measured jobs and reference matchups, and `simulate_combat` for interactions the plan relies on.
3. Lead with how the list plans to score. Name the units doing each important job and where two jobs depend on the same unit. Explain what changes when a leader, support unit or transport is taken out of the plan.
4. Name the most consequential tradeoff. Say when a conclusion depends on a mission, a combat phase, a rule the simulator could not calculate, or an opponent you have not seen. Give the numerical grades when the player asks for them.

## Compare it with winning lists

`grade_roster`'s `tournament` sets the list beside its army's top-four lists, the cohort `cohort` names. Report facts, not a verdict:

- `cohort`: which lists: those with the list's exact detachments, those sharing one of them, or the whole faction.
- `stapleShare`: how much of its points are in datasheets at least 3 in 10 of those lists field.
- `leftOut`: the staples it does without.
- `unproven`: the datasheets it takes that no list in that cohort fields. One may still win with another detachment.

For their detachments and shapes, and to read one, call `list_winning_lists` and `get_winning_list`. Always say how many lists the comparison rests on (`lists`). Departing from the staples is fine when there is a reason; ask for it, or give one.

## Tune it

When the player wants a better list, or you built it and it shows gaps:

1. Pick the one or two gaps that matter most for what the list is for. A gap can be a deliberate trade-off, such as a melee list scoring low on deployment options; say so rather than fixing it.
2. Find what frees points: a unit with no job and no other reason to be there, a costly unit that overlaps another's job, or an upgrade that doesn't help its unit's job. Never cut a leader or support character on its grade alone. Read what it adds in its unit's `attached`, offence and survival over two turns with its recovery, and set that beside what the replacement would do. Recovery the grade can't read stays listed as `unsupported`, so weigh that yourself.
3. Propose one or two swaps, using only units and sizes `list_units` offers in the list's detachment, within the points the swap frees. Prefer a staple from `tournament.leftOut` when one does the missing job.
4. Change one thing per comparison, so each result says what that one change did. Test each swap on the job the gap names. For a damage gap, call `simulate_combat` with the new unit against that reference target, such as a Rhino or 20 Termagants. For the other categories, compare the rows' `detail`. To choose an enhancement, call `compare_enhancements` against the target the unit is for, with `points` set to what the list has spare. An enhancement marked `notCalculated` can't be compared that way, so say so.
5. Call `check_roster` and `grade_roster` on the changed list. For a saved list, pass its id with a `patch` (`remove`, `replace` or `add` picks, entries numbered as `check_roster` numbers them) instead of rebuilding it; the patch renumbers attachments and refuses one it would leave joined to a removed unit. Show the changed evidence and explain what the swap gains and gives up. Keep a swap only if it closes its gap without opening a worse one.

Never predict a score; grade the changed list instead.
