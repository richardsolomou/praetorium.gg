import { legacyOptionLabelMatches } from './choiceOption'
import type { ArmyChoiceUse, BattleMoment, PlayerId } from './battle'
import { PHASES, type Phase } from './battlePhases'
import type { ChoicePart, ChoiceSelection } from './battleChoices'
import { uniqueBy } from './collections'
import { type ChoiceRule, type ChoiceRuleLookup, choiceTextKey as key, sameChoiceRule } from './choiceRule'

export type FrozenExtraUse = { source: string; options?: string[]; count: number }
/** The only options units matching `units` can ever have, and the rule that says so. */
export type FrozenChoiceRestriction = { source: string; only: string[]; units: string[] }
/** How the army picks one rule's options, frozen at fielding from the rules its list holds (`withFrozenChoiceLimits`). */
export type FrozenChoiceLimit = ChoiceRule & {
  selection?: ChoiceSelection
  selectionFrom?: string
  extraUses?: FrozenExtraUse[]
  restrictions?: FrozenChoiceRestriction[]
  allActive?: string
  /**
   * Rules and bought Stratagems adding an army pick beside the rule's own, which `choose` doesn't count, as Skulls for the
   * Skull Throne.
   */
  addedBy?: string[]
}

/**
 * `locked` is a pick that holds for the battle or until completed; `spent` is one used this battle with no extra use left;
 * `at-once` is more picked at one moment than the rule allows.
 */
export type ChoiceBlock = 'always-active' | 'active' | 'locked' | 'spent' | 'at-once'

export type ChoiceClock = { now: BattleMoment; order: (moment: BattleMoment) => number; own: (turn: PlayerId) => boolean }

/**
 * A correction removes the use it rewrites, so it is checked as if it had been recorded so and no earlier pick is left to
 * lock it.
 */
export type ChoiceChange = { removed: readonly ArmyChoiceUse[]; added: readonly ArmyChoiceUse[] }

type Timed = ArmyChoiceUse & { phase: Phase; turn: PlayerId }
/** A use an older server folded has no moment: it never blocks a pick and never runs out. */
const timed = (use: ArmyChoiceUse): use is Timed => use.phase !== undefined && typeof use.turn === 'string'
const momentOf = ({ round, phase, turn }: Timed): BattleMoment => ({ round, phase, turn })

/** The panel and VS Data print the same option with different case and quotes. */
export const sameOption = (left: string, right: string) => legacyOptionLabelMatches(left, right)
const unique = (names: readonly string[]) => uniqueBy(names, key)

export const choiceLimitOf = (limits: readonly FrozenChoiceLimit[] | undefined, rule: ChoiceRuleLookup) =>
  limits?.find((limit) => sameChoiceRule(limit, rule))

/** A unit's own pick never spends the army's, so its uses are left out. */
export const armyChoiceUsesOf = (uses: readonly ArmyChoiceUse[], rule: ChoiceRuleLookup) =>
  uses.filter((use) => use.unitKey === undefined && sameChoiceRule(use, rule))

type Point = { round: number; order: number }
const turnOf = (order: number) => Math.floor(order / PHASES.length)

/** `openings` are the moments of a battle round a new pick opens at. */
function placesOf(selection: ChoiceSelection, clock: ChoiceClock) {
  const now = turnOf(clock.order(clock.now))
  // Whether the army's turns are the first or the second of each round, read from the turn being played.
  const own = clock.own(clock.now.turn) ? now % 2 : 1 - (now % 2)
  const openings = (round: number): number[] => {
    const start = (round - 1) * 2 * PHASES.length
    const at = (turn: number, phase: number) => start + turn * PHASES.length + phase
    return selection.at.flatMap((moment) => {
      if (!('phase' in moment)) return round === 1 ? [start - 1] : []
      if ((moment.firstRoundOnly && round !== 1) || (moment.rounds && !moment.rounds.includes(round))) return []
      const turns = moment.turn === 'either' ? [0, 1] : [moment.turn === 'your-turn' ? own : 1 - own]
      switch (moment.moment) {
        case 'round-start':
          return [start - 1]
        case 'round-end':
          return [at(1, PHASES.length - 1)]
        case 'turn-start':
          return turns.map((turn) => at(turn, 0))
        case 'turn-end':
          return turns.map((turn) => at(turn, PHASES.length - 1))
        default: {
          const phases = moment.phase === 'any' ? PHASES.map((_, phase) => phase) : [PHASES.indexOf(moment.phase)]
          return turns.flatMap((turn) => phases.map((phase) => at(turn, phase)))
        }
      }
    })
  }
  const ownCommand = selection.at.every((moment) => 'phase' in moment && moment.phase === 'command' && moment.turn === 'your-turn')
  // The player going second may press a Command phase pick as the round starts: it counts from that Command phase on, the
  // last one holding until then.
  const placed = (use: Timed) => {
    const order = clock.order(momentOf(use))
    const opens = ownCommand ? openings(use.round) : []
    return opens.length && order < Math.min(...opens) ? Math.min(...opens) : order
  }
  return { own, openings, placed }
}
type Places = ReturnType<typeof placesOf>

/** A use completed later still holds in the rounds before. */
const completedBy = (use: ArmyChoiceUse, round: number) => use.completed !== undefined && use.completed <= round

function ended(use: ArmyChoiceUse, selection: ChoiceSelection, places: Places, at: Point) {
  if (completedBy(use, at.round)) return true
  if (!timed(use)) return false
  const from = places.placed(use)
  switch (selection.lasts) {
    case 'battle':
    case 'until-completed':
      return false
    case 'battle-round':
      return at.round > use.round
    case 'phase':
      return at.order > from
    case 'next-own-turn':
    case 'next-own-command-phase':
      // A Command phase opens each turn, so either lasts until the army's next turn begins.
      return turnOf(at.order) >= turnOf(from) + (turnOf(from) % 2 === places.own ? 2 : 1)
  }
}

/**
 * Without `stacks` a round's picks replace earlier ones; where another rule adds a pick (`added`) they are the whole active
 * set, kept options being carried in (`carriedOver`), and a pick that holds for good stays beside them.
 */
function standingPicks(selection: ChoiceSelection, added: boolean, uses: readonly ArmyChoiceUse[]) {
  const rounds = [...new Set(uses.map((use) => use.round))].sort((left, right) => left - right)
  if (!added) return uses.filter((use) => use.round === rounds.at(-1))
  let standing: ArmyChoiceUse[] = []
  for (const round of rounds) {
    const picks = uses.filter((use) => use.round === round)
    standing = standing.length && locked(selection, uses, round) ? [...standing, ...picks] : picks
  }
  return uses.filter((use) => standing.includes(use))
}

function activeAt(selection: ChoiceSelection, added: boolean, uses: readonly ArmyChoiceUse[], places: Places, at: Point) {
  const before = uses.filter((use) => !timed(use) || places.placed(use) <= at.order)
  if (selection.stacks)
    return unique([...(selection.starts ?? []), ...before.filter((use) => !ended(use, selection, places, at)).map((use) => use.option)])
  const standing = standingPicks(selection, added, before)
  // A rule with an option active from the start, as Prioritised Efficiency, always has one: its last pick holds until
  // another takes its place.
  if (selection.starts?.length)
    return standing.length ? unique(standing.filter((use) => !completedBy(use, at.round)).map((use) => use.option)) : [...selection.starts]
  return unique(standing.filter((use) => !ended(use, selection, places, at)).map((use) => use.option))
}

/**
 * Only for a non-stacking rule another rule adds a pick to (`addedBy`): an option kept from an earlier round is folded as
 * `carried`, so it spends nothing, takes no moment's pick and is never refused as already active.
 */
export function carriedOver(limit: FrozenChoiceLimit | undefined, uses: () => readonly ArmyChoiceUse[], clock: ChoiceClock) {
  const selection = limit?.selection
  if (!selection || selection.stacks || limit.allActive || !limit.addedBy?.length) return () => false
  // The uses are read only here, for a rule that can carry: a fold asks this of every press.
  const active = activeAt(selection, true, uses(), placesOf(selection, clock), { round: clock.now.round, order: clock.order(clock.now) })
  return (option: string) => active.some((each) => sameOption(each, option))
}

/**
 * Copies later rounds carried follow a corrected or moved use until a round with uses of the rule carries none; null marks
 * a copy that goes, because the use was taken back, its round already has the option, or the move leaves it before the use.
 */
export function correctedCarries(
  allUses: readonly ArmyChoiceUse[],
  use: ArmyChoiceUse | undefined,
  option: string | null,
  movedTo?: number,
): Map<ArmyChoiceUse, ArmyChoiceUse | null> {
  const changes = new Map<ArmyChoiceUse, ArmyChoiceUse | null>()
  if (!use || use.unitKey !== undefined) return changes
  const uses = armyChoiceUsesOf(allUses, use)
  const rounds = [...new Set(uses.map((each) => each.round))].filter((round) => round > use.round).sort((left, right) => left - right)
  for (const round of rounds) {
    const copy = uses.find((each) => each.round === round && each.carried && sameOption(each.option, use.option))
    if (!copy) break
    const held = option !== null && uses.some((each) => each !== copy && each.round === round && sameOption(each.option, option))
    if (option === null || held || (movedTo !== undefined && round <= movedTo)) changes.set(copy, null)
    else if (!sameOption(copy.option, option)) {
      const { overLimit: _stale, ...kept } = copy
      changes.set(copy, { ...kept, option })
    }
  }
  return changes
}

/** A once-per-battle rule's use spends its option unless it was, or may have been, rolled: a roll spends nothing. */
const spends = (use: ArmyChoiceUse, selection: ChoiceSelection) =>
  selection.repeat === 'once-per-battle' && (!selection.roll || selection.roll.spends || use.rolled === false)

/** A rule with no dice alternative has its options chosen, whatever the use says. */
const howPicked = (use: ArmyChoiceUse, selection: ChoiceSelection) =>
  !selection.roll || use.rolled === false ? 'chosen' : use.rolled ? 'rolled' : 'unknown'

/**
 * Matches repeats of spent options to the extra uses covering them, the option-specific ones first so what is left reads
 * right: two Assaults under Assault Mastery and Codex Discipline leave Codex Discipline's for any.
 */
function matchedRepeats(uses: readonly ArmyChoiceUse[], selection: ChoiceSelection, pools: readonly FrozenExtraUse[]) {
  const seen = new Set<string>()
  const repeats = uses.flatMap((use) => {
    if (use.carried || !spends(use, selection)) return []
    const first = !seen.has(key(use.option))
    seen.add(key(use.option))
    return first ? [] : [use.option]
  })
  const slots = pools.flatMap((pool) => Array.from({ length: pool.count }, () => pool))
  const holder: (number | undefined)[] = slots.map(() => undefined)
  // Each repeat takes a free slot that covers it, or one whose holder can move to another (an augmenting path).
  const place = (repeat: number, tried: Set<number>, any: boolean): boolean =>
    slots.some((pool, slot) => {
      if (tried.has(slot) || (pool.options ? !pool.options.some((option) => sameOption(option, repeats[repeat]!)) : !any)) return false
      tried.add(slot)
      if (holder[slot] !== undefined && !place(holder[slot], tried, any)) return false
      holder[slot] = repeat
      return true
    })
  // An augmenting path never frees a slot, so those for some options stay as taken once any may be.
  const specific = repeats.map((_, repeat) => place(repeat, new Set(), false))
  const unmatched = repeats.filter((_, repeat) => !specific[repeat] && !place(repeat, new Set(), true)).length
  return { unmatched, left: pools.map((pool) => pool.count - slots.filter((slot, at) => slot === pool && holder[at] !== undefined).length) }
}

/** The round of the pick is its own window, so it never locks itself. */
function locked(selection: ChoiceSelection, uses: readonly ArmyChoiceUse[], round: number) {
  const earlier = uses.filter((use) => use.round < round)
  const latest = earlier.filter((use) => use.round === Math.max(...earlier.map((other) => other.round)))
  if (!latest.length) return false
  if (selection.lasts === 'until-completed') return latest.some((use) => !completedBy(use, round))
  return picksOnlyAtStart(selection)
}

/** Such a rule's pick holds for the battle. */
export function picksOnlyAtStart(selection: ChoiceSelection) {
  return selection.at.every(
    (moment) => !('phase' in moment) || moment.firstRoundOnly || Boolean(moment.rounds?.every((only) => only === 1)),
  )
}

export const inPart = (part: ChoicePart, option: string) => part.options.some((each) => sameOption(each, option))

/** Some picks are made of parts, as Code Chivalric's Deed and Quality. */
export const choicePartOf = (selection: ChoiceSelection | undefined, option: string) =>
  selection?.parts?.find((part) => inPart(part, option))

/** A part's own pick in the terms a whole rule's is read in. */
export function partSelection(selection: ChoiceSelection, part: ChoicePart): ChoiceSelection {
  const { parts: _parts, roll: _roll, ...rest } = selection
  return { ...rest, choose: part.choose, ...(part.roll ? { roll: part.roll } : {}), lasts: part.lasts }
}

const partUses = (part: ChoicePart, uses: readonly ArmyChoiceUse[]) => uses.filter((use) => inPart(part, use.option))

const countUpTo = (sorted: readonly number[], limit: number) => {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (sorted[middle]! <= limit) low = middle + 1
    else high = middle
  }
  return low
}

/**
 * A pick takes `choose` options chosen or `roll.count` rolled, never a mix; options with neither recorded (lists from
 * before parts) fill the room left first, so they count for no more picks than they could have been.
 */
function picksOf(part: ChoicePart, chosen: number, rolled: number, unsaid: number) {
  const count = part.roll?.count ?? 1
  const chosenPicks = Math.ceil(chosen / part.choose)
  const rolledPicks = part.roll ? Math.ceil(rolled / count) : 0
  const room = chosenPicks * part.choose - chosen + (part.roll ? rolledPicks * count - rolled : 0)
  const largest = Math.max(part.choose, part.roll ? count : 0)
  return chosenPicks + rolledPicks + Math.ceil(Math.max(0, unsaid - room) / largest)
}

/**
 * Read once so each moment costs a search: `allowed` is one pick per part for an at-start rule, else one more per held part
 * completed by then (Heroes of Legend sets up a new Oath), and null where no part holds until completed.
 */
function partPicks(
  selection: ChoiceSelection,
  uses: readonly ArmyChoiceUse[],
  places: Places,
  partOf: (option: string) => ChoicePart | undefined = (option) => choicePartOf(selection, option),
) {
  const parts = selection.parts ?? []
  const placed = new Map(parts.map((part) => [part, { chosen: [] as number[], rolled: [] as number[], unsaid: [] as number[] }]))
  const completions: number[] = []
  for (const use of uses) {
    const part = partOf(use.option)
    if (!part) continue
    if (part.lasts === 'until-completed' && use.completed !== undefined) completions.push(use.completed)
    if (!timed(use) || use.carried) continue
    const how = !part.roll || use.rolled === false ? 'chosen' : use.rolled ? 'rolled' : 'unsaid'
    placed.get(part)![how].push(places.placed(use))
  }
  const ascending = (left: number, right: number) => left - right
  for (const each of placed.values()) for (const list of Object.values(each)) list.sort(ascending)
  completions.sort(ascending)
  const leads = parts.some((part) => part.lasts === 'until-completed')
  const once = picksOnlyAtStart(selection)
  return {
    needed: (part: ChoicePart, at: number) => {
      const { chosen, rolled, unsaid } = placed.get(part)!
      return picksOf(part, countUpTo(chosen, at), countUpTo(rolled, at), countUpTo(unsaid, at))
    },
    allowed: (round: number) => (!leads ? null : once ? 1 : 1 + countUpTo(completions, round)),
  }
}

/**
 * Uses already recorded always stand and timing never blocks one: only what the change adds past the rule is refused, a
 * late pick being checked at its own moment.
 */
export function choiceChangeBlocks(
  limit: FrozenChoiceLimit | undefined,
  uses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  change: ChoiceChange,
): Map<string, ChoiceBlock> {
  const blocks = new Map<string, ChoiceBlock>()
  const selection = limit?.selection
  if (!limit || (!selection && !limit.allActive)) return blocks
  const recorded = uses.filter(timed)
  const base = recorded.filter((use) => !change.removed.includes(use))
  const candidate = [...base, ...change.added.filter(timed)]
  const { allActive, extraUses: pools = [] } = limit
  const added = Boolean(limit.addedBy?.length)
  const places = selection && placesOf(selection, clock)
  for (const use of change.added) {
    const block = selection?.parts && !allActive ? partBlock(selection, use) : addedBlock(use)
    if (block) blocks.set(use.option, block)
  }
  return blocks

  /**
   * Each part is limited as a rule of its own, within the picks its completed parts allow (`partPicks`); an option in no
   * part, as one an older list names, is never blocked.
   */
  function partBlock(whole: ChoiceSelection, use: ArmyChoiceUse): ChoiceBlock | null {
    const part = choicePartOf(whole, use.option)
    if (!part || !places || !timed(use) || use.carried) return null
    const own = partSelection(whole, part)
    const of = (among: readonly ArmyChoiceUse[]) => partUses(part, among)
    const alone = choiceChangeBlocks({ ...limit, selection: own }, of(uses), clock, {
      removed: of(change.removed),
      added: [use],
    }).get(use.option)
    if (alone === 'active' || alone === 'spent' || alone === 'always-active') return alone
    // Found once, as a rule at its most uses runs this for each use against the ones before it.
    const found = new Map<string, ChoicePart | undefined>()
    const partOf = (option: string) => {
      if (!found.has(option)) found.set(option, choicePartOf(whole, option))
      return found.get(option)
    }
    const after = partPicks(whole, candidate, places, partOf)
    if (after.allowed(use.round) === null) return alone ?? null
    const without = partPicks(
      whole,
      candidate.filter((other) => other !== use),
      places,
      partOf,
    )
    const unchanged = partPicks(whole, recorded, places, partOf)
    const from = places.placed(use)
    // A late pick counts towards the picks after it, and taking back a Deed's completion leaves room for fewer Qualities,
    // so every part's later moments are checked; a part already over is the synced picks' to mark, not this change's.
    const moments = new Map<number, number>()
    for (const other of candidate)
      if (timed(other) && !other.carried && partOf(other.option)) moments.set(places.placed(other), other.round)
    for (const [at, round] of [...moments].sort(([left], [right]) => left - right)) {
      const allowed = after.allowed(round)!
      if (at >= from) {
        const need = after.needed(part, at)
        const before = without.needed(part, at)
        if (need > allowed && need > before) return before >= allowed ? 'locked' : 'at-once'
      }
      const was = unchanged.allowed(round)!
      if (whole.parts!.some((other) => other !== part && after.needed(other, at) > allowed && unchanged.needed(other, at) <= was))
        return 'locked'
    }
    return null
  }

  function addedBlock(use: ArmyChoiceUse): ChoiceBlock | null {
    if (allActive) return 'always-active'
    if (!selection || !places || !timed(use) || use.carried) return null
    if (selection.stacks && selection.starts?.some((option) => sameOption(option, use.option))) return 'always-active'
    const from = places.placed(use)
    // Read before the change, so switching back to an earlier option replaces this round's pick instead of reading as
    // active, and a use rewritten to its own option isn't its own reason to be active.
    const before = recorded.filter((other) => !(change.removed.includes(other) && sameOption(other.option, use.option)))
    const holds = (among: readonly ArmyChoiceUse[], at: Point) =>
      activeAt(selection, added, among, places, at).some((option) => sameOption(option, use.option))
    if (holds(before, { round: use.round, order: from })) return 'active'
    // A late or corrected use must not still hold where the same option was picked later, or the option would be held
    // twice; a carried use is no pick of its own.
    const heldAfter = (other: Timed) => {
      const at = { round: other.round, order: places.placed(other) }
      const without = (among: readonly ArmyChoiceUse[]) => among.filter((each) => each !== other)
      return (
        !other.carried &&
        at.order > from &&
        sameOption(other.option, use.option) &&
        holds(without(candidate), at) &&
        !holds(without(base), at)
      )
    }
    if (base.some(heldAfter)) return 'active'
    // A rule with an added pick, as Final Ingredient, may pick past a held one, as its own pick can't be told from the
    // added one; otherwise a hold blocks in both directions, including a late pick into an earlier round.
    const lockedAfter = (round: number) => round > use.round && locked(selection, candidate, round) && !locked(selection, base, round)
    const rounds = [...new Set(base.map((other) => other.round))]
    if (!added && (locked(selection, base, use.round) || rounds.some(lockedAfter))) return 'locked'
    // Only this use's own repeat blocks it, so a press keeping a new option beside a spent one blocks the spent one.
    const unmatched = (among: readonly ArmyChoiceUse[]) => matchedRepeats(among, selection, pools).unmatched
    if (spends(use, selection) && unmatched(candidate) > unmatched(candidate.filter((other) => other !== use))) return 'spent'
    return atOnce(use, from) ? 'at-once' : null
  }

  /**
   * Checks the use's moment and every later one of its round, since a pick recorded later counts towards moments opened
   * before it, as two Blood Tithe buys in the second Command phase; a rule with an added pick isn't held to `choose`.
   */
  function atOnce(use: Timed, from: number) {
    if (!selection || !places || howPicked(use, selection) === 'unknown') return false
    const round = candidate.filter((other) => other.round === use.round && (other === use || !completedBy(other, use.round)))
    const opens = places.openings(use.round)
    const needed = (picks: readonly Timed[], at: number) => {
      const upTo = picks.filter((each) => places.placed(each) <= at)
      const count = (how: 'chosen' | 'rolled') => upTo.filter((each) => howPicked(each, selection) === how).length
      return (added ? 0 : Math.ceil(count('chosen') / selection.choose)) + Math.ceil(count('rolled') / (selection.roll?.count ?? 1))
    }
    const without = round.filter((other) => other !== use)
    return round.some((other) => {
      const at = places.placed(other)
      if (at < from) return false
      const need = needed(round, at)
      const moments = selection.stacks ? Math.max(1, opens.filter((open) => open <= at).length) : 1
      return need > moments && need > needed(without, at)
    })
  }
}

/**
 * For the fold to mark (`overLimit`), each use checked as if recorded after those before it; a non-stacking rule's repeat
 * of an active option isn't marked, as a switch back can't be told from it.
 */
export function overLimitUses(limit: FrozenChoiceLimit | undefined, uses: readonly ArmyChoiceUse[], clock: ChoiceClock) {
  const marks = new Map<ArmyChoiceUse, ChoiceBlock>()
  const selection = limit?.selection
  const places = selection && placesOf(selection, clock)
  const place = (use: ArmyChoiceUse) => (!timed(use) ? -Infinity : places ? places.placed(use) : clock.order(momentOf(use)))
  // By place in the battle, then recording order; NaN between two with no place keeps that order.
  const sorted = [...uses].sort((left, right) => place(left) - place(right) || uses.indexOf(left) - uses.indexOf(right))
  sorted.forEach((use, at) => {
    const block = choiceChangeBlocks(limit, sorted.slice(0, at), clock, { removed: [], added: [use] }).get(use.option)
    if (block && !(block === 'active' && !selection?.stacks)) marks.set(use, block)
  })
  return marks
}

/** What readers show of a rule as the battle stands; whether a press is blocked is `choiceChangeBlocks`'s to say. */
export type ArmyChoiceStanding = {
  active: string[]
  locked: boolean
  extraUses: { source: string; options?: string[]; left: number }[]
  parts?: ArmyPartStanding[]
}
/** `extra` is a pick past the first, as another Oath under Heroes of Legend. */
export type ArmyPartStanding = { part: ChoicePart; active: string[]; locked: boolean; extra: boolean }

/** A rule fielded without limits has no standing: the panel keeps the line it always had. */
export function armyChoiceStanding(
  limits: readonly FrozenChoiceLimit[] | undefined,
  rule: ChoiceRuleLookup,
  allUses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  options: readonly string[],
): ArmyChoiceStanding {
  const limit = choiceLimitOf(limits, rule)
  const uses = armyChoiceUsesOf(allUses, rule)
  const selection = limit?.selection
  const places = selection && placesOf(selection, clock)
  const added = Boolean(limit?.addedBy?.length)
  const now = { round: clock.now.round, order: clock.order(clock.now) }
  const parts = selection?.parts && places && !limit?.allActive ? partStandings(selection, added, uses, places, now) : undefined
  return {
    active: limit?.allActive
      ? [...options]
      : parts
        ? unique(parts.flatMap((part) => part.active))
        : selection && places
          ? activeAt(selection, added, uses, places, now)
          : [],
    // A rule another adds an army pick of picks past one that holds, as the authority takes it (`choiceChangeBlocks`).
    locked: parts
      ? parts.every((part) => part.locked)
      : Boolean(selection && !added && locked(selection, uses.filter(timed), clock.now.round)),
    extraUses: (limit?.extraUses ?? []).map(({ source, options: only, count }, at) => ({
      source,
      ...(only ? { options: only } : {}),
      // A use with no moment never runs out, so it is left out as in `choiceChangeBlocks`.
      left: selection ? matchedRepeats(uses.filter(timed), selection, limit.extraUses!).left[at]! : count,
    })),
    ...(parts ? { parts } : {}),
  }
}

/**
 * Null for a rule with no frozen limits; a one-pick rule skips picks synced over the limit so the valid one shows, while
 * picks that build up, a Contract and a pick made of parts keep theirs, as the authority does.
 */
export function armyChoiceActive(
  limits: readonly FrozenChoiceLimit[] | undefined,
  rule: ChoiceRuleLookup,
  uses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  options: readonly string[],
): string[] | null {
  const limit = choiceLimitOf(limits, rule)
  if (!limit || (!limit.selection && !limit.allActive)) return null
  const selection = limit.selection
  const all = selection?.stacks || selection?.lasts === 'until-completed' || selection?.parts
  return armyChoiceStanding(limits, rule, all ? uses : uses.filter((use) => !use.overLimit), clock, options).active
}

/**
 * A part locks once its picks use all that completed parts allow (`partPicks`), or as a rule of its own where none holds
 * until completed.
 */
function partStandings(selection: ChoiceSelection, added: boolean, uses: readonly ArmyChoiceUse[], places: Places, now: Point) {
  const picks = partPicks(selection, uses.filter(timed), places)
  const allowed = picks.allowed(now.round)
  return selection.parts!.map((part): ArmyPartStanding => {
    const own = partSelection(selection, part)
    const of = partUses(part, uses)
    const need = picks.needed(part, Infinity)
    return {
      part,
      active: activeAt(own, added, of, places, now),
      locked: allowed === null ? locked(own, of.filter(timed), now.round) : need >= allowed,
      extra: allowed !== null && allowed > 1 && need < allowed,
    }
  })
}

export function choiceBlockMessage(block: ChoiceBlock, rule: string, option: string, selection?: ChoiceSelection) {
  switch (block) {
    case 'always-active':
      return `${option} is always active, so there is nothing to pick`
    case 'active':
      return `${option} is already active`
    case 'locked': {
      const part = choicePartOf(selection, option)
      const lead = selection?.parts?.find((each) => each.lasts === 'until-completed')
      if (part && selection && lead)
        return picksOnlyAtStart(selection)
          ? `the ${rule} ${part.name} holds for the whole battle; correct it only if it was recorded by mistake`
          : `a new ${rule} ${part.name} waits until the ${lead.name} is completed`
      return selection?.lasts === 'until-completed'
        ? `the ${rule} pick stays until it is completed`
        : `the ${rule} pick holds for the whole battle; correct it only if it was recorded by mistake`
    }
    case 'spent':
      return `${option} was already used this battle, and no extra use is left`
    case 'at-once':
      return `${rule} can’t pick that many options at once`
  }
}

/**
 * From the latest moment the rule opens a pick at until the next, in the same round, so a press in a later phase is that
 * opening's pick; a round with no opening is one window.
 */
export function inChoiceWindow(selection: ChoiceSelection, clock: ChoiceClock, at: BattleMoment = clock.now) {
  const places = placesOf(selection, clock)
  const order = places.placed({ rule: '', option: '', ...at })
  const opens = places.openings(at.round)
  const from = Math.max(-Infinity, ...opens.filter((open) => open <= order))
  const until = Math.min(Infinity, ...opens.filter((open) => open > order))
  return (use: ArmyChoiceUse) => use.round === at.round && timed(use) && places.placed(use) >= from && places.placed(use) < until
}
