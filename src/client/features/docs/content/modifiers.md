Switch on what's in effect in **Rules & buffs**, add anything else in **Manual modifiers**, then check **Calculation uses** to see what was counted. Both sections start open on a tablet or computer and closed on a phone.

## Rules & buffs

This lists the rules on each side the simulator can calculate for this matchup, including those from attached units, enhancements and the detachment. Each side groups them under **Abilities**, **Detachment** and **Stratagems**, with the source and any condition under each rule's name.

With [several attackers](/docs/set-up-a-matchup#attack-with-several-units), each unit's own list sits under it instead, the defender's included, and starts closed. A list you open stays open when you add another attacker.

Always-on effects that only change a profile sit under **Stats applied**. Anything that depends on the table, like a target, a range, a stratagem or a once-per-battle ability, starts off. Switch it on when it's actually in effect. The exception is an option a battle recorded, which [starts on](/docs/simulate-from-a-roster#from-a-battle) when you open the simulator from that battle.

A rule marked **Check range** is an aura, so confirm the distance yourself.

A once-per-battle ability that lasts one phase and affects both, like Lion El'Jonson's **The Emperor's Shield**, has a choice of **Used in the fight** or **Used in shooting** in place of a switch. One that affects a single phase keeps its switch. **Shooting** and **Melee** each count it either way, as if that phase happened alone. **Combined** counts its once-per-battle part only in the phase you picked, and the rest of the ability in both.

A rule whose options you pick several of, like **Blessings of Khorne**, has a switch for each option, so you can turn on any of them together, including more than the rule usually allows when another rule grants extra.

**Crushing Impact** appears under **Stratagems** for a **MONSTER** or **VEHICLE** that's attacking. Switched on, it rolls one D6 per point of the unit's highest Toughness before the fight, and each 5+ is a mortal wound on the target, up to 6. The mortal wounds your own unit takes on each 1 aren't shown.

## Fire Overwatch

**Fire Overwatch** appears under **Stratagems** for an attacker with a ranged weapon that isn't **TITANIC**. Switched on, the unit's shooting hits only on an unmodified 6. Its BS, modifiers and re-rolls to hit change nothing, and no hit is a Critical Hit, so Lethal Hits and Sustained Hits don't work. Wound rolls, saves and melee are as usual. With a **Range** over 24" set, nothing reaches.

- A unit whose ability makes it hit on a better roll, like the **Hexmark Destroyer**, uses that roll. Where the better roll depends on something, like being near an objective, pick it from the list.
- A few abilities that improve the roll aren't calculated yet. The switch names the ability and counts 6s.
- [TORRENT] weapons still hit automatically. That's our reading: the rules don't say how the two work together.
- Some rules stop a unit being targeted by Fire Overwatch or snap shooting. The simulator doesn't check for them, so check the defender's rules yourself.

## Manual modifiers

Choose **All**, **Shooting** or **Melee**, then pick from these. A phase tab overrides **All**.

Values you count up or down, like a hit modifier or a Feel No Pain roll, are steppers: press **−** or **+**, tap the value to pick one directly, or tap the name to put the unit's own value back.

- **Rolls**: hit and wound modifiers, and the rolls that score Critical Hits and Critical Wounds.
- **Re-rolls**: re-roll 1s or every failed roll, to hit and to wound.
- **Command Re-roll**: the attacker's stratagem, once in that phase, on a hit, wound or Attacks roll.
- **Stats**: A, BS or WS, S, AP and D, from −6 to +6. The weapon cards show the changed values.
- **Abilities**: Sustained Hits, Lethal Hits, Devastating Wounds and damage re-rolls.
- **Situation**: **Cover (−1 BS)**, **Plunging Fire (+1 BS)**, **Half range**, **Charged**, plus indirect fire and **Decline Lethal Hits** when a weapon has them. Conversion weapons score Critical Hits on 4+ unless they're within half range.
- **Plunging Fire** is for shooting only. Switch it on when the attacker is on terrain at least 3" high, or is **TOWERING** with the target within 12", and it can see a target with a model at ground level. It does nothing for indirect fire, or when either unit is an **AIRCRAFT**.
- **Range**: on the Shooting tab, how many inches away the target is. Its steps are where one of the unit's weapons reaches its half range or its full range. Weapons that can't reach are left out and marked **Out of range**, and each weapon gets Rapid Fire, Melta and Conversion by its own half range. Setting a range replaces **Half range**, which treats every weapon as within half range.
- **Defender**: T and Sv, an invulnerable save, Feel No Pain, save re-rolls, the defender's **Command Re-roll** on a save (in both phases), **−1 Damage** and **Half damage**.

A dimmed chip, or a stepper with a dashed border, wouldn't change anything. Hover it to see why. **Reset** clears every modifier and weapon choice.

Modifiers stay on when you change either unit, so you can check one situation against several targets. Weapons you switched off stay off while the attacker is the same. Swapping attacker and defender starts the other direction with its own modifiers, since the roles change, and swapping back brings yours back.

![Manual modifiers on the Shooting tab with Half range selected.](screenshot:compare-loadouts-modifiers 'The All, Shooting and Melee tabs choose which attacks a modifier affects')

## Shooting type

A unit that can shoot in more than one way gets a **Shooting type** choice under **Shooting**. It starts on **Normal**.

- **Normal, target engaged**: against a Monster or Vehicle that's engaged with your other units. [BLAST] weapons can't fire and every attack is at -1 to hit.
- **Assault**: the unit advanced this turn, so only its [ASSAULT] weapons fire.
- **Close-quarters**: the unit is engaged and shoots a unit it's engaged with. Monsters and Vehicles fire everything except [BLAST] weapons, at -1 to hit unless the weapon is [CLOSE-QUARTERS] or [PISTOL]. Everything else fires only those weapons.

**Fire Overwatch** is a type of its own, so this choice goes away while it's switched on.

When a shooting type costs a weapon -1 to hit, its card shows the roll it needs in place of BS, and hovering the number shows the printed value.

## Check what's included

**Calculation uses**, under the modifiers, lists everything behind the current numbers for each phase. Look here when a result surprises you.

![Calculation uses listing the profile changes, rules, weapon choices and a manual Half range modifier.](screenshot:compare-loadouts-calculation-uses 'Your manual modifiers appear on their own line for each phase')

## How some rules are applied

**Command Re-roll** re-rolls the first failed hit, wound or save roll no other rule already re-rolled, taking weapons in order, or the first single-die Attacks roll below its average. Each player has their own, so the defender's on a save counts alongside the attacker's, and the comparison under the results removes both. Hit rolls for indirect fire can't be re-rolled. A damage roll, an Attacks roll of several dice, and saves when the defender's models or critical wounds need different saves aren't calculated, and that phase says so.

Rules that re-roll one hit or wound roll, such as the Adeptus Custodes **Magna Imperator**, work the same way: the first failed roll of that kind each phase. An attached unit gets it once. A rule that re-rolls one damage roll, such as the Gladiator Lancer's **Aquilon Optics**, spends it on the first damage roll a free re-roll of any damage roll would take (see below). A rule limited to attacks against some targets, such as **MONSTER** or **VEHICLE** units, applies only when the defender has one of those keywords.

Rules that re-roll any Damage roll, such as Fire Dragons' **Assured Destruction**, re-roll only when a fresh roll is expected to take more wounds off the model the attack is allocated to. A roll that already destroys that model is kept.

An enhancement or ability that makes both **Doctrina Imperatives** active, such as **Cognitive Reinforcement**, applies the Protector and Conqueror Imperatives together. The option you pick under **Doctrina Imperatives** then only says whether the conditions they state are met.

**Voice of Command** on an Astra Militarum unit picks the Order it's under. Check that an officer who can issue that Order to the unit is in range.

**Aspect Shrine Token** appears once an Aeldari Aspect Warrior unit's loadout takes a token. Pick the phase and whether it changes a hit or a wound roll. It changes the first failed roll of that kind made by a model that isn't a **CHARACTER** to an unmodified 6, spending one token in that phase. It can't be combined with a **Command Re-roll** or another single re-roll in the same phase.
