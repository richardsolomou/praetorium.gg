import { type ChoiceClock, choiceLimitOf, type FrozenChoiceLimit } from './armyChoiceLimits'
import { choiceUsesAcross, type ChoiceUseChange, choiceUseChange } from './armyChoiceUses'
import { attachedUnits } from './attachedUnits'
import type { ArmyChoiceUse, UnitState } from './battle'
import { type BattleChoice, type BattleChoicePick, type ChoiceLasts, savedBattleChoice } from './battleChoices'
import { PHASES } from './battlePhases'
import { combatTextKey } from './combatRuleCompiler'
import { matchesKeywordSelector } from './keywords'

/**
 * A unit's own pick of an army-wide rule's options, as its datasheet offers it: the ability or Enhancement giving it, as
 * Strategic Acumen (none for one the player adds by hand, for a rule VS Data records no pick for), the member of the unit
 * holding it, the options it may take, whether it replaces the army's pick or adds to it, and how often and how long it
 * holds. `all` takes every option at once, with nothing to choose; `rolled` takes one from the dice.
 */
export type UnitPickGroup = {
  source?: string
  holder: string
  options: string[]
  with: 'adds' | 'replaces'
  all: boolean
  rolled: boolean
  once: boolean
  lasts?: ChoiceLasts
}

/** A pick a member of the unit holds, with the battle unit holding it. */
export type HeldChoicePick = BattleChoicePick & { holder: string }

/**
 * The units one datasheet stands for as the battle stands: an attached unit is one unit while both its parts stand, so a
 * pick made on any member is the whole unit's, and once its bodyguard falls each unit left reads its own, as the side
 * panel's lines do. A destroyed member's pick leaves with it; the unit opened still reads its own.
 */
export function unitChoiceKeys(units: readonly Pick<UnitState, 'key' | 'attachedTo' | 'destroyed'>[], unitKey: string): string[] {
  const stands = (key: string | undefined) => units.some((unit) => unit.key === key && !unit.destroyed)
  const standing = units.map((unit) =>
    unit.attachedTo === undefined || (stands(unit.key) && stands(unit.attachedTo)) ? unit : { ...unit, attachedTo: undefined },
  )
  return attachedUnits(standing, unitKey)
    .filter((member) => !member.destroyed || member.key === unitKey)
    .map((member) => member.key)
}

/** The options of a rule a unit picks from: its own, never one another rule makes active together, as "Both · Cognitive Reinforcement". */
const ownOptions = (choice: BattleChoice) =>
  choice.options.flatMap(({ label, combines }) => (combines || choice.together?.labels.includes(label) ? [] : [label]))

/** The labels a unit held to `only` of a rule's options may have, all of them where it's held to none. */
const heldTo = (labels: readonly string[], only: readonly string[] | undefined) =>
  only ? labels.filter((label) => only.some((kept) => combatTextKey(kept) === combatTextKey(label))) : [...labels]

/**
 * The groups a unit's own picks of `choice` show on its datasheet, from the picks its members' abilities give it
 * (`to: 'unit'`): only the options each may take, those the army picked left out where it may take any but those
 * (`notArmyPick`), and none past what the unit is held to (`only`). A pick copying another unit's is that unit's to give.
 * A pick that doesn't say whether it adds or replaces replaces, as a rule such as Combat Doctrines allows one at a time;
 * one with no end of its own lasts as the rule's selection does. Each source shows once, its first holder's, and one
 * left with no option the unit may take shows none.
 */
export function unitPickGroups(
  choice: BattleChoice,
  picks: readonly HeldChoicePick[],
  armyPick: readonly string[],
  selectionLasts: ChoiceLasts | undefined,
  only?: readonly string[],
): UnitPickGroup[] {
  const rule = combatTextKey(choice.rule.name)
  const seen = new Set<string>()
  return picks.flatMap((pick) => {
    if (pick.to !== 'unit' || pick.copies || combatTextKey(pick.rule) !== rule || seen.has(pick.source)) return []
    seen.add(pick.source)
    const named = pick.options
      ? savedBattleChoice(choice, pick.options).filter((label) => ownOptions(choice).includes(label))
      : ownOptions(choice)
    const options = heldTo(pick.notArmyPick ? named.filter((label) => !armyPick.includes(label)) : named, only)
    if (!options.length) return []
    const lasts = pick.lasts ?? selectionLasts
    return [
      {
        source: pick.source,
        holder: pick.holder,
        options,
        with: pick.with ?? 'replaces',
        all: Boolean(pick.all),
        rolled: Boolean(pick.rolled),
        once: pick.limit === 'once-per-battle',
        ...(lasts ? { lasts } : {}),
      },
    ]
  })
}

/**
 * The group For this unit adds, for a unit with no pick VS Data records: any of the rule's options, in place of the army's,
 * lasting as the rule's selection does, so a rule missing from the data never blocks a legal pick.
 */
export function manualPickGroup(choice: BattleChoice, holder: string, selectionLasts: ChoiceLasts | undefined, only?: readonly string[]) {
  const options = heldTo(ownOptions(choice), only)
  const group: UnitPickGroup = { holder, options, with: 'replaces', all: false, rolled: false, once: false }
  return selectionLasts ? { ...group, lasts: selectionLasts } : group
}

/** A turn's place in the battle, from a moment's (`momentOrder`): each turn holds every phase, two to a battle round. */
const turnOf = (order: number) => Math.floor(order / PHASES.length)

/**
 * Whether a unit's use still holds now. One with no end recorded, by its pick or the rule's selection, or with no moment,
 * as an older server folded it, holds in its own battle round only, as does every use outside play (no `clock`). A use
 * that lasts until the army's next turn or Command phase made outside the army's turn before its turn that round counts
 * from that turn, as the pick authority places a press made as the round starts.
 */
export function unitUseHolds(use: ArmyChoiceUse, lasts: ChoiceLasts | undefined, clock: ChoiceClock | null, round: number) {
  if (!clock || !lasts || use.phase === undefined || typeof use.turn !== 'string') return use.round === (clock?.now.round ?? round)
  const from = clock.order({ round: use.round, phase: use.phase, turn: use.turn })
  const now = clock.order(clock.now)
  switch (lasts) {
    case 'battle':
    case 'until-completed':
      return true
    case 'battle-round':
      return clock.now.round === use.round
    case 'phase':
      return now === from
    case 'next-own-turn':
    case 'next-own-command-phase': {
      const turn = turnOf(from)
      const own = clock.own(use.turn)
      // The second turn of a round is odd; a press in the opponent's first turn waits for the army's own.
      const start = !own && turn % 2 === 0 ? turn + 1 : turn
      return turnOf(now) < start + (own || start !== turn ? 2 : 1)
    }
  }
}

/**
 * The unit's own pick of a rule as the battle stands, read across the units it stands for (`unitChoiceKeys`): its
 * latest round's options while they hold (`current`), those of this round, which a press changes (`thisRound`), the
 * member they were recorded under, and every round it picked in, for a pick once per battle.
 */
export function unitPickNow(
  choice: BattleChoice,
  uses: readonly ArmyChoiceUse[],
  keys: readonly string[],
  lasts: ChoiceLasts | undefined,
  clock: ChoiceClock | null,
  round: number,
) {
  const own = choiceUsesAcross(uses, choice.rule.name, keys)
  const latest = own.at(-1)?.round
  const label = (use: ArmyChoiceUse) => savedBattleChoice(choice, [use.option])[0]!
  const standing = own.filter((use) => use.round === latest && unitUseHolds(use, lasts, clock, round))
  const thisRound = own.filter((use) => use.round === (clock?.now.round ?? round))
  return {
    current: [...new Set(standing.map(label))],
    thisRound: thisRound.map(label),
    recordedUnder: thisRound.at(-1)?.unitKey,
    rounds: [...new Set(own.map((use) => use.round))],
  }
}

/**
 * Which of a unit's groups each battle round's pick of a rule is, as a use names no source: one of every option a group
 * takes all at once is that group's, and any other the first group taking one at a time held by the member it was
 * recorded under, else the first such group. A unit holds one pick of a rule a round, so pressing another group's option
 * replaces the round's pick, as the fold keeps one per unit and round.
 */
export function unitPickRounds(groups: readonly UnitPickGroup[], own: readonly ArmyChoiceUse[]): Map<number, number> {
  const owners = new Map<number, number>()
  for (const round of new Set(own.map((use) => use.round))) {
    const uses = own.filter((use) => use.round === round)
    const used = new Set(uses.map((use) => combatTextKey(use.option)))
    const every = groups.findIndex((group) => group.all && group.options.every((label) => used.has(combatTextKey(label))))
    const single = (holder?: string) => groups.findIndex((group) => !group.all && (holder === undefined || group.holder === holder))
    owners.set(round, [every, single(uses.at(-1)?.unitKey), single()].find((index) => index >= 0) ?? 0)
  }
  return owners
}

/**
 * Each group's own pick of a rule as the battle stands (`unitPickNow`): a use naming its source, its group's; the rest
 * from the rounds that are a group's (`unitPickRounds`). Each lasts as its group's pick does, so a pick once per battle is
 * spent by its own group's use only.
 */
export function unitPicksNow(
  choice: BattleChoice,
  groups: readonly UnitPickGroup[],
  uses: readonly ArmyChoiceUse[],
  keys: readonly string[],
  clock: ChoiceClock | null,
  round: number,
) {
  const own = choiceUsesAcross(uses, choice.rule.name, keys)
  // A use naming a source no group here gives, as one this device can't read yet, is read by fit as an older use is.
  const named = (use: ArmyChoiceUse) =>
    use.source === undefined
      ? -1
      : groups.findIndex((group) => group.source !== undefined && combatTextKey(group.source) === combatTextKey(use.source!))
  const owners = unitPickRounds(
    groups,
    own.filter((use) => named(use) < 0),
  )
  return groups.map((group, index) =>
    unitPickNow(
      choice,
      own.filter((use) => (named(use) < 0 ? owners.get(use.round) : named(use)) === index),
      keys,
      group.lasts,
      clock,
      round,
    ),
  )
}

/**
 * What the unit has of a rule from all its groups' picks now: each one's options, in place of the army's where any of
 * those holding replaces it, else beside it (`unitActiveOptions`).
 */
export function unitPicksActive(
  armyPick: readonly string[],
  shown: readonly { group: UnitPickGroup; now: { current: readonly string[] } }[],
  only?: readonly string[],
) {
  const holding = shown.filter(({ now }) => now.current.length)
  const own = [...new Set(holding.flatMap(({ now }) => now.current))]
  return unitActiveOptions(armyPick, own, holding.some(({ group }) => group.with === 'replaces') ? 'replaces' : 'adds', only)
}

/** What the unit has of a rule: the army's pick, or the unit's own in its place or beside it, held to its `only` options. */
export function unitActiveOptions(
  armyPick: readonly string[],
  own: readonly string[],
  how: UnitPickGroup['with'] | undefined,
  only?: readonly string[],
) {
  const picked = !own.length ? armyPick : how === 'adds' ? [...new Set([...armyPick, ...own])] : own
  return heldTo(picked, only)
}

/**
 * The only options of a rule a unit can ever have, and the rule holding it to them, as Sanguinius' Fury holds the Death
 * Company to Assault Doctrine, from the limits its list froze, by the unit's keywords.
 */
export function unitChoiceRestriction(limits: readonly FrozenChoiceLimit[] | undefined, rule: string, keywords: readonly string[]) {
  const restriction = (choiceLimitOf(limits, rule)?.restrictions ?? []).find(({ units }) =>
    units.some((selector) => matchesKeywordSelector(selector, keywords)),
  )
  return restriction && { source: restriction.source, only: restriction.only }
}

/**
 * What pressing `label` of a unit's own pick sends: this round's pick of the option taken back, or the option in place
 * of the unit's pick this round, every option at once for a pick of all of them, and marked rolled where dice give it.
 */
export function unitPickPress(group: UnitPickGroup, thisRound: readonly string[], label: string): ChoiceUseChange & { rolled?: true } {
  if (group.all) return thisRound.length ? { option: null } : choiceUseChange([], group.options)
  if (thisRound.includes(label)) return { option: null }
  return { option: label, ...(group.rolled ? { rolled: true as const } : {}) }
}

/**
 * The `use-army-choice` a press of `label` in a unit's group sends (`unitPickPress`), under the member this round's pick
 * of the group was recorded under, so a press on any member of an attached unit changes the one pick, else the member
 * holding the group.
 */
export function unitPickRecord(
  group: UnitPickGroup,
  now: { thisRound: readonly string[]; recordedUnder?: string | undefined },
  label: string,
) {
  return { change: unitPickPress(group, now.thisRound, label), unitKey: now.recordedUnder ?? group.holder }
}

/** How long a unit's pick holds, as the line under it says it, or nothing where no end is recorded. */
export function unitPickLasts(lasts: ChoiceLasts | undefined) {
  switch (lasts) {
    case 'phase':
      return 'for this phase'
    case 'battle-round':
      return 'for this battle round'
    case 'next-own-turn':
      return 'until your next turn'
    case 'next-own-command-phase':
      return 'until your next Command phase'
    case 'battle':
      return 'for the battle'
    case 'until-completed':
      return 'until it is completed'
    case undefined:
      return undefined
  }
}
