## Common problems

### A weapon shows "Unsupported: …" and that phase has no result

The weapon has a rule the simulator can't calculate. Switch that weapon off to get odds for the rest.

### "See Breakdown" appears instead of a destruction chance

One phase couldn't be calculated, so there's no combined result. The phase that works still shows in **Breakdown**.

### "Choose the attacker's surviving models and weapons to calculate attacks."

In a battle, the battle log doesn't show exactly who survived. Use **Survivors** on that unit.

### A unit shows a rule its attachments break

The simulator still calculates the unit as you set it up, so you can check, for example, how a Support character fares on its own. The warning only reminds you that the pairing isn't legal in a game.

### "Fix the attacker's attachments to calculate attacks."

A unit attached to it couldn't be loaded, so its stats are missing. Remove that unit or choose another.

### Several attackers have no combined estimate

The message names the reason. The simulator doesn't guess how the target's state carries from one attacker to the next, so it stops when:

- the defender uses a stratagem, or has one re-roll a phase, and more than one unit attacks in that phase
- the defender's defences change as it loses wounds
- two attackers use the same stratagem in a phase
- one of the added units has a weapon it can't calculate. Set **Attacks in** to the other phase, or change its loadout.

**Breakdown** still shows the first unit on its own.

### Optimize is greyed out

It needs a defender, both units to have finished loading, and a legal attacker. It's only on the attacker side.

### "The full search could not finish."

The search hit its time limit. The best loadout found so far is kept.

### An ability, detachment rule or stratagem is missing from Rules & buffs

The simulator applies a rule only once Praetorium has read what it does. A rule it hasn't read yet is left out rather than guessed.

### A buff does nothing

Check **Calculation uses**. If a chip is dimmed, hover it for the reason.

A rule that depends on range, such as one that lets only close units target its unit, does nothing until you set a **Range** for shooting. Its line under **Rules & buffs** says what it does at that range.

### The roster comparison stopped partway

It has a five-minute limit and can be cancelled. Completed pairings are kept. Press **Retry** to finish.

### "Search other players' rosters or paste a roster link…"

You have no rosters of your own to pick yet. Under **From a roster** in a side's unit picker, type to find other players' public rosters and armies from finished battles, or paste a roster link. To use your own lists, sign in, then save or [import](/docs/import-a-list) them.

## Limits

- The simulator doesn't know range, line of sight, positioning or which stratagems you've used. You turn those on.
- Rules it can't calculate are left out or named. It never guesses, so a result with a rule missing isn't the full picture.
- It calculates up to six units attacking one target. It doesn't plan targets across your army, and neither does the roster comparison.
