import { type ChoiceRuleLookup, combatChoiceRule, sameChoiceRule } from './choiceRule'
import { type ChoiceClock, choiceLimitOf, type FrozenChoiceLimit } from './armyChoiceLimits'
import { armyPickShown, choiceUsesAcross, type ChoiceUseChange, choiceUseChange } from './armyChoiceUses'
import { attachedUnits } from './attachedUnits'
import { armyChoiceClock, type ChoiceBattle } from './armyChoicePress'
import type { ArmyChoiceUse, PlayerId, UnitState } from './battle'
import { type Phase, PHASES } from './battlePhases'
import type { StratagemLimit } from './battleStratagems'
import {
  type BattleChoice,
  type BattleChoicePick,
  type ChoiceLasts,
  type ChoicePick,
  savedBattleChoice,
  type StratagemChoicePick,
} from './battleChoices'
import { combatTextKey } from './combatRuleText'
import { matchesKeywordSelector } from './keywords'

/**
 * `all` takes every option at once, `rolled` takes one from the dice, and `source` is none for a pick the player adds by
 * hand, for a rule VS Data records no pick for.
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
  /** The other unit or Stratagem giving the pick, as Marneus Calgar gives Master Tactician. */
  from?: { unit: string; name: string; destroyed: boolean } | { stratagem: string }
  /** Set where one unit holding the pick keeps it from every other unit it can go to. */
  window?: PickWindow
  /** The ability whose pick it copies, as Demi-company Commander copies Strategic Acumen, and the units holding one now. */
  copies?: { ability: string; from: string[] }
}

/** Counted across every unit the pick can go to. */
export type PickWindow = 'phase' | 'turn' | 'round' | 'battle'

export type PickGiver = { pick: BattleChoicePick; key: string; name: string; destroyed: boolean }

/** An army unit as `unitChoiceKeys` groups it, for another unit's datasheet to tell who holds a pick or what a pick copies. */
export type PickLine = {
  keys: readonly string[]
  name: string
  picks: readonly HeldChoicePick[]
  keywords: readonly string[]
  /** The member whose datasheet is open, which a pick For this unit is recorded under. */
  key?: string
  /** A destroyed unit still holds the picks given it in their window, but no pick can be copied from it. */
  destroyed?: boolean
}

export type PickArmy = { lines: readonly PickLine[]; givers: readonly PickGiver[]; stratagems: readonly StratagemChoicePick[] }

export type HeldChoicePick = BattleChoicePick & { holder: string }

/**
 * An attached unit is one unit while both its parts stand, so a pick made on any member is the whole unit's; once its
 * bodyguard falls each unit left reads its own, and a destroyed member's pick leaves with it.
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

/** A choice recorded at this moment, by option ID. A label-only preference cannot establish the choice. */
export function unitOptionAt(
  uses: readonly ArmyChoiceUse[],
  ruleRecord: string | undefined,
  keys: readonly string[],
  at: { round: number; phase: Phase; turn: PlayerId | null },
) {
  return uses.findLast(
    (use) =>
      use.unitOptionId !== undefined &&
      use.ruleRecord === ruleRecord &&
      use.unitKey !== undefined &&
      keys.includes(use.unitKey) &&
      use.round === at.round &&
      use.phase === at.phase &&
      use.turn === at.turn,
  )
}

export const recordsUnitUses = ({ rule, armyWide, options, limit, selected, together }: BattleChoice) =>
  Boolean(rule.recordsUnitOption && !armyWide && !selected && !together && limit === 1 && options.every(({ optionId }) => optionId))

export function unitOptionLabels(choice: BattleChoice, id: string | undefined) {
  return id === undefined ? [] : choice.options.flatMap((option) => (option.optionId === id ? [option.label] : []))
}

/** Leaves out the option another rule makes of several active together, as "Both · Cognitive Reinforcement". */
const ownOptions = (choice: BattleChoice) =>
  choice.options.flatMap(({ label, combines }) => (combines || choice.together?.labels.includes(label) ? [] : [label]))

/** All of them where the unit is held to none. */
const heldTo = (labels: readonly string[], only: readonly string[] | undefined) =>
  only ? labels.filter((label) => only.some((kept) => combatTextKey(kept) === combatTextKey(label))) : [...labels]

/**
 * For picks its own members' abilities give (`to: 'unit'`): one that doesn't say whether it adds or replaces replaces, one
 * with no end lasts as the rule's selection does, and a source shows once, its first holder's.
 */
export function unitPickGroups(
  choice: BattleChoice,
  picks: readonly HeldChoicePick[],
  armyPick: readonly string[],
  selectionLasts: ChoiceLasts | undefined,
  only?: readonly string[],
): UnitPickGroup[] {
  const rule = combatChoiceRule(choice.rule)
  const seen = new Set<string>()
  return picks.flatMap((pick) => {
    if (pick.to !== 'unit' || pick.copies || !sameChoiceRule(pick, rule, combatTextKey) || seen.has(pick.source)) return []
    seen.add(pick.source)
    const options = pickOptions(choice, pick, armyPick, only)
    return options.length ? [pickGroup(pick, pick.holder, options, selectionLasts)] : []
  })
}

/** Leaves out the army's pick where the pick says so, and any option outside `only`. */
function pickOptions(choice: BattleChoice, pick: ChoicePick, armyPick: readonly string[], only: readonly string[] | undefined) {
  const named = pick.options
    ? savedBattleChoice(choice, pick.options).filter((label) => ownOptions(choice).includes(label))
    : ownOptions(choice)
  return heldTo(pick.notArmyPick ? named.filter((label) => !armyPick.includes(label)) : named, only)
}

function pickGroup(
  pick: BattleChoicePick,
  holder: string,
  options: string[],
  selectionLasts: ChoiceLasts | undefined,
  once = pick.limit === 'once-per-battle',
): UnitPickGroup {
  const lasts = pick.lasts ?? selectionLasts
  return {
    source: pick.source,
    holder,
    options,
    with: pick.with ?? 'replaces',
    all: Boolean(pick.all),
    rolled: Boolean(pick.rolled),
    once,
    ...(lasts ? { lasts } : {}),
  }
}

/** A pick stating no limit is made once a battle round, as it is used once in its phase. */
const pickWindow = (limit: ChoicePick['limit']): PickWindow =>
  limit === 'once-per-turn' ? 'turn' : limit === 'once-per-battle' ? 'battle' : 'round'

/** Holds where the Stratagem's pick states no limit; one used without limit has no window. */
const stratagemWindow = (limit: StratagemLimit): PickWindow | undefined =>
  limit === 'battle-round' ? 'round' : limit === 'unlimited' ? undefined : limit

/**
 * A friendly unit's pick for one unit it selects (Master Tactician), once per giver, and each Stratagem's for its target;
 * recorded under `holder`, each holds its window across every unit it can go to.
 */
export function givenPickGroups(
  choice: BattleChoice,
  army: Pick<PickArmy, 'givers' | 'stratagems'>,
  target: { holder: string; keywords: readonly string[] },
  armyPick: readonly string[],
  selectionLasts: ChoiceLasts | undefined,
  only?: readonly string[],
): UnitPickGroup[] {
  const rule = combatChoiceRule(choice.rule)
  const fits = (pick: ChoicePick) =>
    sameChoiceRule(pick, rule, combatTextKey) &&
    !pick.copies &&
    (!pick.recipientKeywords?.length || pick.recipientKeywords.some((selector) => matchesKeywordSelector(selector, target.keywords)))
  const seen = new Set<string>()
  const once = (id: string) => !seen.has(id) && Boolean(seen.add(id))
  const fromUnits = army.givers.flatMap(({ pick, key, name, destroyed }) => {
    if (pick.to !== 'selected-friendly' || !fits(pick) || !once(`${key}:${pick.source}`)) return []
    const options = pickOptions(choice, pick, armyPick, only)
    const window = pickWindow(pick.limit)
    if (!options.length) return []
    return [{ ...pickGroup(pick, target.holder, options, selectionLasts), from: { unit: key, name, destroyed }, window }]
  })
  const fromStratagems = army.stratagems.flatMap(({ stratagem, stratagemLimit, ...pick }) => {
    if (pick.to !== 'target' || !fits(pick) || !once(`stratagem:${stratagem}`)) return []
    const options = pickOptions(choice, pick, armyPick, only)
    const window = pick.limit ? pickWindow(pick.limit) : stratagemWindow(stratagemLimit)
    if (!options.length) return []
    const group = pickGroup(pick, target.holder, options, selectionLasts, window === 'battle')
    return [{ ...group, from: { stratagem }, ...(window ? { window } : {}) }]
  })
  return [...fromUnits, ...fromStratagems]
}

export type CopiedPick = { name: string; keywords: readonly string[]; source: string; current: readonly string[] }

/** Offers what the copied units hold now, which may be nothing. */
export function copiedPickGroups(
  choice: BattleChoice,
  picks: readonly HeldChoicePick[],
  copied: readonly CopiedPick[],
  selectionLasts: ChoiceLasts | undefined,
  only?: readonly string[],
): UnitPickGroup[] {
  const rule = combatChoiceRule(choice.rule)
  const seen = new Set<string>()
  return picks.flatMap((pick) => {
    const copies = pick.copies
    if (pick.to !== 'unit' || !copies || !sameChoiceRule(pick, rule, combatTextKey) || seen.has(pick.source)) return []
    seen.add(pick.source)
    const from = copied.filter(
      (other) =>
        other.current.length &&
        combatTextKey(other.source) === combatTextKey(copies.ability) &&
        (!copies.keywords?.length || copies.keywords.some((selector) => matchesKeywordSelector(selector, other.keywords))),
    )
    const held = new Set(from.flatMap((other) => other.current))
    const options = heldTo(
      ownOptions(choice).filter((label) => held.has(label)),
      only,
    )
    return [
      {
        ...pickGroup(pick, pick.holder, options, selectionLasts),
        copies: { ability: copies.ability, from: from.map((other) => other.name) },
      },
    ]
  })
}

/**
 * For a unit VS Data records no pick for: any option in place of the army's, so a rule missing from the data never blocks a
 * legal pick.
 */
export function manualPickGroup(choice: BattleChoice, holder: string, selectionLasts: ChoiceLasts | undefined, only?: readonly string[]) {
  const options = heldTo(ownOptions(choice), only)
  const group: UnitPickGroup = { holder, options, with: 'replaces', all: false, rolled: false, once: false }
  return selectionLasts ? { ...group, lasts: selectionLasts } : group
}

/** Each turn holds every phase, two turns to a battle round. */
const turnOf = (order: number) => Math.floor(order / PHASES.length)

/**
 * A use with no recorded end or moment, or read outside play, holds in its own battle round only; one lasting to the army's
 * next turn but pressed before its turn that round counts from that turn, as the authority places a press made as the round
 * starts.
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
 * `current` is the latest round's options while they hold and `thisRound` those a press changes; every round picked in is
 * kept for a pick once per battle.
 */
export function unitPickNow(
  choice: BattleChoice,
  uses: readonly ArmyChoiceUse[],
  keys: readonly string[],
  lasts: ChoiceLasts | undefined,
  clock: ChoiceClock | null,
  round: number,
) {
  const own = choiceUsesAcross(uses, combatChoiceRule(choice.rule), keys)
  const latest = own.at(-1)?.round
  const label = (use: ArmyChoiceUse) => savedBattleChoice(choice, [use.option])[0]!
  const standing = own.filter((use) => use.round === latest && unitUseHolds(use, lasts, clock, round))
  const thisRound = own.filter((use) => use.round === (clock?.now.round ?? round))
  return {
    current: [...new Set(standing.map(label))],
    thisRound: thisRound.map(label),
    recordedUnder: thisRound.at(-1)?.unitKey,
    rounds: [...new Set(own.map((use) => use.round))],
    /** The source this round's pick was recorded under, exactly as recorded: none for one an older press named none for. */
    recordedAs: thisRound.at(-1)?.source,
  }
}

/**
 * For uses that name no source: matched by taking every option at once, then by the member recorded under, then by fit; two
 * groups alike in all of that can't be told apart, so the round is the first's.
 */
export function unitPickRounds(groups: readonly UnitPickGroup[], own: readonly ArmyChoiceUse[]): Map<number, number> {
  const owners = new Map<number, number>()
  for (const round of new Set(own.map((use) => use.round))) {
    const uses = own.filter((use) => use.round === round)
    const used = new Set(uses.map((use) => combatTextKey(use.option)))
    const last = uses.at(-1)
    const every = groups.findIndex((group) => group.all && group.options.every((label) => used.has(combatTextKey(label))))
    const takes = (group: UnitPickGroup) => !last || group.options.some((label) => combatTextKey(label) === combatTextKey(last.option))
    const single = (holder: string | undefined, fit: boolean) =>
      groups.findIndex((group) => !group.all && (holder === undefined || group.holder === holder) && (!fit || takes(group)))
    const found = [every, single(last?.unitKey, true), single(undefined, true), single(last?.unitKey, false), single(undefined, false)]
    owners.set(round, found.find((index) => index >= 0) ?? 0)
  }
  return owners
}

/**
 * A use naming its source is that group's and the rest go by round, so a pick once per battle is spent by its own group's
 * use only.
 */
export function unitPicksNow(
  choice: BattleChoice,
  groups: readonly UnitPickGroup[],
  uses: readonly ArmyChoiceUse[],
  keys: readonly string[],
  clock: ChoiceClock | null,
  round: number,
) {
  const owned = groupUses(choice, groups, uses, keys)
  const nows = owned.map((own, index) => unitPickNow(choice, own, keys, groups[index]!.lasts, clock, round))
  return oneReplacing(groups, owned, nows, uses)
}

/**
 * A group holds one source's pick a round, its latest use's, so a round mixing an older device's unnamed use with a named
 * one shows the newest press, which the next press changes.
 */
function groupUses(choice: BattleChoice, groups: readonly UnitPickGroup[], uses: readonly ArmyChoiceUse[], keys: readonly string[]) {
  const own = choiceUsesAcross(uses, combatChoiceRule(choice.rule), keys)
  // A use naming a source no group here gives, as one this device can't read yet, is read by fit as an older use is.
  const named = (use: ArmyChoiceUse) =>
    use.source === undefined
      ? -1
      : groups.findIndex((group) => group.source !== undefined && combatTextKey(group.source) === combatTextKey(use.source!))
  const owners = unitPickRounds(
    groups,
    own.filter((use) => named(use) < 0),
  )
  return groups.map((_, index) => {
    const mine = own.filter((use) => (named(use) < 0 ? owners.get(use.round) : named(use)) === index)
    const latest = new Map(mine.map((use) => [use.round, use.source]))
    return mine.filter((use) => use.source === latest.get(use.round))
  })
}

/** Outside play, and for a use with no moment, nothing falls in a window narrower than the battle. */
export function inPickWindow(use: ArmyChoiceUse, window: PickWindow, clock: ChoiceClock | null) {
  if (window === 'battle') return true
  if (!clock || use.round !== clock.now.round) return false
  if (window === 'round') return true
  return use.turn === clock.now.turn && (window === 'turn' || use.phase === clock.now.phase)
}

/** The same unit's ability, or the same Stratagem, gives the same pick on every datasheet. */
const giverOf = (group: UnitPickGroup) =>
  !group.from ? undefined : 'stratagem' in group.from ? `stratagem:${group.from.stratagem}` : `${group.from.unit}:${group.source}`

export type UnitPickRead = {
  armyPick: readonly string[]
  selectionLasts: ChoiceLasts | undefined
  only: (keywords: readonly string[]) => readonly string[] | undefined
  uses: readonly ArmyChoiceUse[]
  clock: ChoiceClock | null
  round: number
  /** Whether a unit no recorded pick reaches gets one For this unit (`manualPickGroup`). */
  manual: boolean
}

/** `heldBy` names the units holding the pick it gives in its window. */
export type ShownUnitPick = { group: UnitPickGroup; now: ReturnType<typeof unitPickNow>; heldBy: string[] }

/**
 * A giver's pick another unit holds in its window names that unit, destroyed or not, so it isn't given twice; a destroyed
 * giver's group shows only while its pick holds, and one For this unit stands in when nothing else shows.
 */
export function unitPicksShown(choice: BattleChoice, line: Omit<PickLine, 'name'>, army: PickArmy, read: UnitPickRead): ShownUnitPick[] {
  const host = line.keys[0]!
  const groupsOf = (unit: Omit<PickLine, 'name'>, copied: readonly CopiedPick[]) => {
    const only = read.only(unit.keywords)
    return [
      ...unitPickGroups(choice, unit.picks, read.armyPick, read.selectionLasts, only),
      ...copiedPickGroups(choice, unit.picks, copied, read.selectionLasts, only),
      ...givenPickGroups(choice, army, { holder: unit.keys[0]!, keywords: unit.keywords }, read.armyPick, read.selectionLasts, only),
    ]
  }
  const others = army.lines
    .filter((other) => !other.keys.some((key) => line.keys.includes(key)))
    .map((other) => {
      const groups = groupsOf(other, [])
      const uses = groupUses(choice, groups, read.uses, other.keys)
      return { other, groups, uses }
    })
  const copied = others.flatMap(({ other, groups, uses }) =>
    groups.flatMap((group, index) =>
      group.source && !other.destroyed
        ? [
            {
              ...other,
              source: group.source,
              current: unitPickNow(choice, uses[index]!, other.keys, group.lasts, read.clock, read.round).current,
            },
          ]
        : [],
    ),
  )
  const holding = (groups: readonly UnitPickGroup[]) => {
    const nows = unitPicksNow(choice, groups, read.uses, line.keys, read.clock, read.round)
    return groups.flatMap((group, index) => {
      const now = nows[index]!
      return group.from && 'unit' in group.from && group.from.destroyed && !now.current.length ? [] : [{ group, now }]
    })
  }
  const recorded = holding(groupsOf(line, copied))
  const manual = manualPickGroup(choice, line.key ?? host, read.selectionLasts, read.only(line.keywords))
  const groups = recorded.length || !read.manual ? recorded : holding([manual])
  return groups.map(({ group, now }) => {
    // A copied option still shows once the unit it was copied from picks another.
    const shown = group.copies ? { ...group, options: [...new Set([...group.options, ...now.current])] } : group
    const giver = giverOf(group)
    const window = group.window
    const heldBy =
      giver && window
        ? others.flatMap(({ other, groups: theirs, uses }) =>
            theirs.some(
              (each, at) =>
                giverOf(each) === giver &&
                // A use naming another source is that source's, though read by fit into this group, as a Stratagem's where
                // the datasheet offers no group of it.
                uses[at]!.some(
                  (use) => (use.source === undefined || sameSource(use.source, each.source)) && inPickWindow(use, window, read.clock),
                ),
            )
              ? [other.name]
              : [],
          )
        : []
    return { group: shown, now, heldBy }
  })
}

const sameSource = (source: string, other: string | undefined) => other !== undefined && combatTextKey(source) === combatTextKey(other)

/**
 * Only the last pressed of several replacing picks holds, as the fold keeps a round's uses last; `unitPickRecords` keeps it
 * so, and this covers uses recorded otherwise, leaving `thisRound` alone so a press still finds them.
 */
function oneReplacing<Now extends { current: readonly string[] }>(
  groups: readonly UnitPickGroup[],
  owned: readonly (readonly ArmyChoiceUse[])[],
  nows: readonly Now[],
  uses: readonly ArmyChoiceUse[],
): Now[] {
  const holding = groups.flatMap((group, index) => (group.with === 'replaces' && nows[index]!.current.length ? [index] : []))
  if (holding.length < 2) return [...nows]
  const pressed = (index: number) => uses.indexOf(owned[index]!.at(-1)!)
  const last = holding.reduce((latest, index) => (pressed(index) > pressed(latest) ? index : latest))
  return nows.map((now, index) => (holding.includes(index) && index !== last ? { ...now, current: [] } : now))
}

/** In place of the army's pick where any holding group replaces it, else beside it. */
export function unitPicksActive(
  armyPick: readonly string[],
  shown: readonly { group: UnitPickGroup; now: { current: readonly string[] } }[],
  only?: readonly string[],
) {
  const holding = shown.filter(({ now }) => now.current.length)
  const own = [...new Set(holding.flatMap(({ now }) => now.current))]
  return unitActiveOptions(armyPick, own, holding.some(({ group }) => group.with === 'replaces') ? 'replaces' : 'adds', only)
}

export function unitActiveOptions(
  armyPick: readonly string[],
  own: readonly string[],
  how: UnitPickGroup['with'] | undefined,
  only?: readonly string[],
) {
  const picked = !own.length ? armyPick : how === 'adds' ? [...new Set([...armyPick, ...own])] : own
  return heldTo(picked, only)
}

/** As Sanguinius' Fury holds the Death Company to Assault Doctrine, from the limits the list froze. */
export function unitChoiceRestriction(
  limits: readonly FrozenChoiceLimit[] | undefined,
  rule: ChoiceRuleLookup,
  keywords: readonly string[],
) {
  const restriction = (choiceLimitOf(limits, rule)?.restrictions ?? []).find(({ units }) =>
    units.some((selector) => matchesKeywordSelector(selector, keywords)),
  )
  return restriction && { source: restriction.source, only: restriction.only }
}

export type UnitPickSource = {
  key: string
  keys: readonly string[]
  picks: readonly HeldChoicePick[]
  /** Of every unit it stands for, as a rule holding units with a keyword to some options reads them. */
  keywords: readonly string[]
  /** A pick given to this unit is read across them. */
  army: PickArmy
  limits?: readonly FrozenChoiceLimit[] | undefined
  clock: ChoiceClock | null
  /** The battle round its picks are read in where there is no clock. */
  round: number
}

export type UnitPickShown = {
  groups: ShownUnitPick[]
  armyPick: readonly string[]
  restriction?: { source: string; only: string[] }
  active: string[]
}

/**
 * Shown by the datasheet and fought with by the simulator; a unit no recorded pick reaches gets one once `opened`, or once
 * a use is recorded for it.
 */
export function readUnitPick(choice: BattleChoice, uses: readonly ArmyChoiceUse[], unit: UnitPickSource, opened = false): UnitPickShown {
  const rule = combatChoiceRule(choice.rule)
  const armyPick = armyPickShown(choice, uses, unit.limits, unit.clock)
  const restriction = unitChoiceRestriction(unit.limits, rule, unit.keywords)
  const only = restriction && savedBattleChoice(choice, restriction.only)
  const groups = unitPicksShown(choice, unit, unit.army, {
    armyPick,
    selectionLasts: choiceLimitOf(unit.limits, rule)?.selection?.lasts,
    only: (held) => {
      const other = unitChoiceRestriction(unit.limits, rule, held)
      return other && savedBattleChoice(choice, other.only)
    },
    uses,
    clock: unit.clock,
    round: unit.round,
    manual: opened || choiceUsesAcross(uses, rule, unit.keys).length > 0,
  })
  return {
    groups,
    armyPick,
    ...(restriction && only ? { restriction: { source: restriction.source, only } } : {}),
    active: unitPicksActive(armyPick, groups, only),
  }
}

/** Pressing this round's option takes it back; a pick of all options sends every one at once. */
export function unitPickPress(group: UnitPickGroup, thisRound: readonly string[], label: string): ChoiceUseChange & { rolled?: true } {
  if (group.all) return thisRound.length ? { option: null } : choiceUseChange([], group.options)
  if (thisRound.includes(label)) return { option: null }
  return { option: label, ...(group.rolled ? { rolled: true as const } : {}) }
}

export type UnitPickChange = ChoiceUseChange & { rolled?: true; source?: string; unitOptionId?: string | null }

/**
 * Named by the source and member this round's pick was recorded under, exactly as the fold matches them (none for an older
 * press), so a press on any member of an attached unit changes the one pick the group shows.
 */
export function unitPickRecord(
  group: UnitPickGroup,
  now: { thisRound: readonly string[]; recordedUnder?: string | undefined; recordedAs?: string | undefined },
  label: string,
): { change: UnitPickChange; unitKey: string } {
  const source = now.thisRound.length ? now.recordedAs : group.source
  const unitKey = now.recordedUnder ?? group.holder
  return { change: { ...unitPickPress(group, now.thisRound, label), ...(source === undefined ? {} : { source }) }, unitKey }
}

/**
 * Choosing a pick that replaces the army's takes back this round's pick of every other replacing group, so the unit holds
 * one; where the group already holds the option behind another's pick, taking that back is all it sends.
 */
export function unitPickRecords(
  groups: readonly { group: UnitPickGroup; now: Parameters<typeof unitPickRecord>[1] & { current: readonly string[] } }[],
  index: number,
  label: string,
): { change: UnitPickChange; unitKey: string }[] {
  const { group, now } = groups[index]!
  const own = unitPickRecord(group, now, label)
  const choosing = group.all ? !now.current.length : !now.current.includes(label)
  if (group.with !== 'replaces' || !choosing) return [own]
  const others = groups.flatMap((each, at) =>
    at !== index && each.group.with === 'replaces' && each.now.thisRound.length
      ? [unitPickRecord(each.group, each.now, each.now.thisRound[0]!)]
      : [],
  )
  const behind = group.all ? now.thisRound.length > 0 : now.thisRound.includes(label)
  return [...others, ...(behind ? [] : [own])]
}

/**
 * Once the battle ends, the turn it ended in (`resumePlayerId`), so a pick still holding then still shows; a view from
 * before that field reads the last round's second turn, where most battles end.
 */
export function unitPickClock(battle: ChoiceBattle & { resumePlayerId?: PlayerId | null | undefined }, playerId: PlayerId) {
  if (battle.status !== 'finished') return armyChoiceClock(battle, playerId)
  const first = battle.players.find((player) => player.id === battle.firstPlayerId)
  const last = battle.resumePlayerId ?? (first && battle.players.find((player) => player.side !== first.side)?.id)
  return last ? armyChoiceClock({ ...battle, status: 'playing', activePlayerId: last }, playerId) : null
}

/** Nothing where no end is recorded. */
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
