---
name: compare-units
description: Compare Warhammer 40,000 units with Praetorium's combat simulator and explain the expected result. Use when someone asks how one unit does against another, which of several units is worth its points against a target, which of two options hits harder, which wargear is best against a target, or what the odds are of destroying a target.
---

# Compare units

1. Find each unit with `list_units` for its faction and `query` set to its name, never the whole faction, and use the unit id it returns. Ask which unit the player means when a name matches more than one.
2. To use a unit from a saved roster, give the side `roster` (the roster's id or link) and `entry` (the main unit's 1-based number from `check_roster`). It comes with its attached units, saved wargear, enhancement and the list's Detachments, so skip step 1 for it. Only for a private roster this connection can't read, or a list that isn't saved, pass the main unit's `entryId` as `unit` with its `vs` unchanged, each pick whose `attachedTo` names it the same way under `attached`, and the list's `detachmentIds` as the side's `detachments`, which its enhancements need; leave `detachments` out when the list has none. Never pass `choices` or `spreads`: the simulator refuses them.
3. Call `simulate_combat` with the attacker and defender. Add leaders or attached units, model counts, a side's detachment, enhancements, nearby units whose auras reach a side, or modifiers such as cover only when the player gives them. A modifier such as `charged` never switches on a rule: when the player says the unit charged or remained stationary, also choose the rules whose options need it.
4. Report expected models destroyed for shooting, melee, and shooting followed by melee, plus the chance to destroy the target. Use the numbers the tool returns; don't compute odds yourself.
5. List every rule the result marks `notCalculated`, and any refusal, in plain words. Don't estimate what they would change. If the player wants one calculated, check `list_my_feedback` for an earlier report, then offer to send one with `send_feedback`, passing the rule id and the simulator link.
6. Share the returned simulator link so the player can change loadouts, rules and modifiers in Praetorium.
7. To run a pairing again with something changed, such as a modifier or a rule, pass `brief` true: it returns the odds and every warning without repeating the choices, wargear and link the first answer gave.

## Several units or targets

When the player weighs several units against each other, such as whether a unit is worth its points against the alternatives in their list, or one unit against several targets, call `compare_units` once with every attacker and defender instead of `simulate_combat` for each pair. It takes up to 6 attackers and 4 defenders, at most 12 pairs, each side as `simulate_combat` takes it, and ranks the attackers against each defender. Split a larger comparison into calls of 12 pairs or fewer. Report each row's outcome with its points, `modelsDestroyedPer100` and `woundsPer100`, which say what the unit does for what it costs. Relay a row whose outcome is refused, with its reasons, its `notCalculated` rules as in step 5, and any side the answer reports as refused. For one pair's weapons, rule choices or weapon modes, call `simulate_combat` with that pair.

## Best loadout

When the player asks which wargear does most against a target, call `optimize_loadout` with the same sides you would give `simulate_combat`, and `mode` `ranged` or `melee` when they ask about one phase. Report `best` against `current`: each unit's wargear by name and the chance to destroy the target. Say it is the best loadout only when `exhaustive` is true; otherwise relay its `notes`. To field it, pass each unit of `best` to `simulate_combat` with its `entryId` as `unit` and its `vs` unchanged, or save it as a roster pick `{entryId, vs}`. For one option against another, call `get_unit_options` for the unit's `vs` and option ids, and `simulate_combat` once with each option set in `vs.options`. For which enhancement does most, call `compare_enhancements` with the attacker's detachment named.

Without `vs`, the simulator uses default loadouts. A unit is at full strength unless you pass `modelsLost` or `woundsLost`. It refuses damage it cannot place exactly, such as models lost from a squad with mixed wargear; say so rather than guessing. The returned link opens every unit at full strength. Weapons with several profiles use the one that does most against the defender unless you pass `weaponModes`. A detachment, an enhancement, or another unit's aura applies only when you name it. Say so when the player's question depends on something else.
