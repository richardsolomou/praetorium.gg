import { type ChoiceClock, choiceLimitOf, type FrozenChoiceLimit } from './armyChoiceLimits'
import { armyChoicePicks, choiceUsesAcross, type ChoiceUseChange, choiceUseChange } from './armyChoiceUses'
import { attachedUnits } from './attachedUnits'
import { armyChoiceClock, type ChoiceBattle } from './armyChoicePress'
import type { ArmyChoiceUse, PlayerId, StratagemLimit, UnitState } from './battle'
import {
  type BattleChoice,
  type BattleChoicePick,
  type ChoiceLasts,
  type ChoicePick,
  savedBattleChoice,
  type StratagemChoicePick,
} from './battleChoices'
import { PHASES } from './battlePhases'
import { combatTextKey } from './combatRuleCompiler'
import { matchesKeywordSelector } from './keywords'

/**
 * A unit's own pick of an army-wide rule's options, as its datasheet offers it: the ability, Enhancement or Stratagem
 * giving it, as Strategic Acumen (none for one the player adds by hand, for a rule VS Data records no pick for), the
 * member of the unit it is recorded under, the options it may take, whether it replaces the army's pick or adds to it,
 * and how often and how long it holds. `all` takes every option at once, with nothing to choose; `rolled` takes one from
 * the dice.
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
  /** Who gives it where the unit doesn't: another unit, as Marneus Calgar gives Master Tactician, or a Stratagem, by its key. */
  from?: { unit: string; name: string; destroyed: boolean } | { stratagem: string }
  /** The window one pick of it holds in across every unit it can go to: one unit holding it then keeps it from the rest. */
  window?: PickWindow
  /** The ability whose pick it copies, as Demi-company Commander copies a Captain's Strategic Acumen, and the units holding one now. */
  copies?: { ability: string; from: string[] }
}

/** How often a pick another unit or a Stratagem gives can be made, across every unit it can go to. */
export type PickWindow = 'phase' | 'turn' | 'round' | 'battle'

/** A pick another unit gives one friendly unit it selects, with the battle unit giving it, its name, and whether it fell. */
export type PickGiver = { pick: BattleChoicePick; key: string; name: string; destroyed: boolean }

/**
 * One unit of the army as the battle stands (`unitChoiceKeys`), with the picks its members' abilities give it and every
 * keyword its members have, as another unit's datasheet reads it to tell who holds a pick or what a pick copies.
 */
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

/** The army's units, the picks its units give others, and the picks its Stratagems give their target. */
export type PickArmy = { lines: readonly PickLine[]; givers: readonly PickGiver[]; stratagems: readonly StratagemChoicePick[] }

/** A pick a member of the unit holds, with the battle unit holding it. */
export type HeldChoicePick = BattleChoicePick & { holder: string }

/**
 * The units one datasheet stands for as the battle stands: an attached unit is one unit while both its parts stand, so a
 * pick made on any member is the whole unit's, and once its bodyguard falls each unit left reads its own on its datasheet.
 * A destroyed member's pick leaves with it; the unit opened still reads its own.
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
    const options = pickOptions(choice, pick, armyPick, only)
    return options.length ? [pickGroup(pick, pick.holder, options, selectionLasts)] : []
  })
}

/** The options a pick may take for a unit: those it names, or any, but the army's where it says so, held to `only`. */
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

/** A pick's own limit as a window; one stating none is made once a battle round, as it is used once in its phase. */
const pickWindow = (limit: ChoicePick['limit']): PickWindow =>
  limit === 'once-per-turn' ? 'turn' : limit === 'once-per-battle' ? 'battle' : 'round'

/** A Stratagem's limit as a window, which holds where its pick states none; one used without limit has none. */
const stratagemWindow = (limit: StratagemLimit): PickWindow | undefined =>
  limit === 'battle-round' ? 'round' : limit === 'unlimited' ? undefined : limit

/**
 * The groups the picks other units and Stratagems give a unit show on its datasheet: each friendly unit's pick for one
 * unit it selects (`to: 'selected-friendly'`), as Marneus Calgar's Master Tactician, once for each unit giving it, and
 * each Stratagem's pick for its target, as Adaptive Strategy, where the unit has a keyword the pick asks for, if any.
 * A pick is recorded under the unit (`holder`), as its own is, and holds for the window its limit, or its Stratagem's,
 * sets across every unit it can go to.
 */
export function givenPickGroups(
  choice: BattleChoice,
  army: Pick<PickArmy, 'givers' | 'stratagems'>,
  target: { holder: string; keywords: readonly string[] },
  armyPick: readonly string[],
  selectionLasts: ChoiceLasts | undefined,
  only?: readonly string[],
): UnitPickGroup[] {
  const rule = combatTextKey(choice.rule.name)
  const fits = (pick: ChoicePick) =>
    combatTextKey(pick.rule) === rule &&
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

/** Another unit's pick now, as one that copies it reads it: the unit's name and keywords, the ability, and its options holding now. */
export type CopiedPick = { name: string; keywords: readonly string[]; source: string; current: readonly string[] }

/**
 * The groups a unit's picks that copy another unit's show, as a Lieutenant's Demi-company Commander copies a Captain's
 * Strategic Acumen: the options the units it may copy, by the ability and keywords it names, hold now, which may be none.
 */
export function copiedPickGroups(
  choice: BattleChoice,
  picks: readonly HeldChoicePick[],
  copied: readonly CopiedPick[],
  selectionLasts: ChoiceLasts | undefined,
  only?: readonly string[],
): UnitPickGroup[] {
  const rule = combatTextKey(choice.rule.name)
  const seen = new Set<string>()
  return picks.flatMap((pick) => {
    const copies = pick.copies
    if (pick.to !== 'unit' || !copies || combatTextKey(pick.rule) !== rule || seen.has(pick.source)) return []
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
    /** The source this round's pick was recorded under, exactly as recorded: none for one an older press named none for. */
    recordedAs: thisRound.at(-1)?.source,
  }
}

/**
 * Which of a unit's groups each battle round's pick of a rule is, as a use names no source: one of every option a group
 * takes all at once is that group's, and any other the first group taking one at a time that may take its option, held
 * by the member it was recorded under, else any that may take it, else as before by holder alone. A unit holds one pick
 * of a rule a round, so pressing another group's option replaces the round's pick, as the fold keeps one per unit and
 * round. Two groups alike in all of that, as a Captain's own Strategic Acumen and Master Tactician given to him, can't be
 * told apart, so the round is the first's.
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
 * Each group's own pick of a rule as the battle stands (`unitPickNow`): a use naming its source, its group's; the rest
 * from the rounds that are a group's (`unitPickRounds`). Each lasts as its group's pick does, so a pick once per battle is
 * spent by its own group's use only, and of those replacing the army's pick only the one pressed last holds
 * (`oneReplacing`).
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
 * Each group's uses of a rule across the units the datasheet stands for: a use naming a group's source, that group's; the
 * rest by the rounds that are a group's (`unitPickRounds`). A group holds one source's pick a round, its latest use's: a
 * round where it reads uses recorded under several, as an older device's unnamed use beside a named one, shows the newest
 * press, which the next press changes (`unitPickRecord`).
 */
function groupUses(choice: BattleChoice, groups: readonly UnitPickGroup[], uses: readonly ArmyChoiceUse[], keys: readonly string[]) {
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
  return groups.map((_, index) => {
    const mine = own.filter((use) => (named(use) < 0 ? owners.get(use.round) : named(use)) === index)
    const latest = new Map(mine.map((use) => [use.round, use.source]))
    return mine.filter((use) => use.source === latest.get(use.round))
  })
}

/**
 * Whether a use falls in a pick's window now: any time for one made once a battle, else in the clock's round, and for one
 * made once a turn or phase in its turn or phase too. Outside play, and for a use with no moment, nothing falls in it.
 */
export function inPickWindow(use: ArmyChoiceUse, window: PickWindow, clock: ChoiceClock | null) {
  if (window === 'battle') return true
  if (!clock || use.round !== clock.now.round) return false
  if (window === 'round') return true
  return use.turn === clock.now.turn && (window === 'turn' || use.phase === clock.now.phase)
}

/** Who gives a group: the same unit's ability, or the same Stratagem, gives the same pick on every datasheet. */
const giverOf = (group: UnitPickGroup) =>
  !group.from ? undefined : 'stratagem' in group.from ? `stratagem:${group.from.stratagem}` : `${group.from.unit}:${group.source}`

/** What the datasheet reads a unit's picks of a rule by (`unitPicksShown`). */
export type UnitPickRead = {
  armyPick: readonly string[]
  selectionLasts: ChoiceLasts | undefined
  /** The options a unit with these keywords is held to, if any (`unitChoiceRestriction`). */
  only: (keywords: readonly string[]) => readonly string[] | undefined
  uses: readonly ArmyChoiceUse[]
  clock: ChoiceClock | null
  round: number
  /** Whether a unit no recorded pick reaches gets one For this unit (`manualPickGroup`). */
  manual: boolean
}

/** A group as the datasheet shows it: what it holds now, and the units holding the pick it gives in its window. */
export type ShownUnitPick = { group: UnitPickGroup; now: ReturnType<typeof unitPickNow>; heldBy: string[] }

/**
 * Every group of a rule a unit's datasheet shows, with what each holds now: its own picks, those copying another unit's,
 * those other units give it and those its army's Stratagems give their target (`givenPickGroups`), else one For this
 * unit. A giver's pick another unit holds in its window names that unit (`heldBy`), a destroyed one too, so it isn't
 * given twice; a destroyed giver's group shows only while its pick still holds, as it gives nothing new, and one For this
 * unit stands in for groups that show nothing.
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
 * A unit holds one pick replacing the army's at a time. Where several groups replacing it hold a pick, as a Captain's
 * Strategic Acumen and Master Tactician given to him, only the one pressed last holds, as the fold keeps a round's uses
 * last, and the others read as holding nothing, so the datasheet applies one pick. A press keeps it so
 * (`unitPickRecords`); this reads uses recorded otherwise, as a pick from an earlier round still holding, so the newest
 * stands. Their picks this round stay in `thisRound`, so a press still finds them.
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
 * The army's pick of a rule a battle records, as a datasheet shows it: its latest round's options, up to as many as the
 * rule allows at once, as Blessings of Khorne does.
 */
export const armyPickShown = (choice: BattleChoice, uses: readonly ArmyChoiceUse[]) =>
  savedBattleChoice(choice, armyChoicePicks(uses, choice.rule.name).slice(-choice.limit))

/**
 * What reading a unit's own picks takes: the battle unit, the units it stands for as the battle stands
 * (`unitChoiceKeys`), the picks their abilities give it, the limits its list froze, which hold some units to some options
 * and say how long a pick lasts, and the army's clock.
 */
export type UnitPickSource = {
  key: string
  keys: readonly string[]
  picks: readonly HeldChoicePick[]
  /** The keywords of every unit it stands for, as a rule holding units with a keyword to some options reads them. */
  keywords: readonly string[]
  /** The army's units and the picks its units and Stratagems give, as a pick given to this one is read across them. */
  army: PickArmy
  limits?: readonly FrozenChoiceLimit[] | undefined
  clock: ChoiceClock | null
  /** The battle round its picks are read in where there is no clock. */
  round: number
}

/**
 * A unit's own picks of an army-wide rule: a group for each source giving one, its own, another unit's or a Stratagem's
 * (`ShownUnitPick`), with what it holds now, the army's pick they replace or add to, the options the unit is held to, and
 * what the unit has of the rule.
 */
export type UnitPickShown = {
  groups: ShownUnitPick[]
  armyPick: readonly string[]
  restriction?: { source: string; only: string[] }
  active: string[]
}

/**
 * What a unit has of a rule from the uses a battle records, which its datasheet shows and the simulator fights with. A unit
 * no recorded pick reaches gets one once `opened`, or once a use is recorded for it.
 */
export function readUnitPick(
  choice: BattleChoice,
  uses: readonly ArmyChoiceUse[],
  unit: UnitPickSource,
  armyPick: readonly string[],
  opened = false,
): UnitPickShown {
  const rule = choice.rule.name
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

/**
 * What pressing `label` of a unit's own pick sends: this round's pick of the option taken back, or the option in place
 * of the unit's pick this round, every option at once for a pick of all of them, and marked rolled where dice give it.
 */
export function unitPickPress(group: UnitPickGroup, thisRound: readonly string[], label: string): ChoiceUseChange & { rolled?: true } {
  if (group.all) return thisRound.length ? { option: null } : choiceUseChange([], group.options)
  if (thisRound.includes(label)) return { option: null }
  return { option: label, ...(group.rolled ? { rolled: true as const } : {}) }
}

/** What a press of a unit's own pick sends beside its option: whether dice gave it, and the source giving the pick. */
export type UnitPickChange = ChoiceUseChange & { rolled?: true; source?: string }

/**
 * The `use-army-choice` a press of `label` in a unit's group sends (`unitPickPress`), naming the group's source, its
 * ability or Stratagem, so it changes only that source's pick of the round, under the member this round's pick of the
 * group was recorded under, so a press on any member of an attached unit changes the one pick, else the member holding the
 * group. Once the group holds a pick this round, the press names the source that pick was recorded under, exactly as the
 * fold matches it: none for one an older press named none for, or another source the group was read by fit for, as a
 * Stratagem's where the datasheet offers no group of it, so the press changes the pick the group shows.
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
 * What a press of `label` in a unit's `index`th group sends (`unitPickRecord`). Choosing a pick that replaces the army's
 * also takes back this round's pick of every other group replacing it, so the unit holds one, as pressing one replaced the
 * other's before presses named a source; where the group already holds the option this round behind another's pick,
 * taking that back is all it sends.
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
 * The clock a unit's picks are read by: in play, the moment played, and once the battle ends, the turn it ended in, which
 * the view names (`resumePlayerId`), so a pick still holding then still shows. A view from before it names that turn reads
 * the last round's second turn, where most battles end.
 */
export function unitPickClock(battle: ChoiceBattle & { resumePlayerId?: PlayerId | null | undefined }, playerId: PlayerId) {
  if (battle.status !== 'finished') return armyChoiceClock(battle, playerId)
  const first = battle.players.find((player) => player.id === battle.firstPlayerId)
  const last = battle.resumePlayerId ?? (first && battle.players.find((player) => player.side !== first.side)?.id)
  return last ? armyChoiceClock({ ...battle, status: 'playing', activePlayerId: last }, playerId) : null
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
