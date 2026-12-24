import type { ArmyChoiceUse, BattleMoment, PlayerId } from './battle'
import { PHASES, type Phase } from './battlePhases'
import type { ChoicePart, ChoiceSelection } from './battleChoices'
import { foldedText } from './text'

/** Spent options of a rule the army may pick again, `count` times between them, as a Detachment's rule gives them. */
export type FrozenExtraUse = { source: string; options?: string[]; count: number }
/** The only options of the rule units matching `units` can ever have, and the rule that says so. */
export type FrozenChoiceRestriction = { source: string; only: string[]; units: string[] }
/**
 * How the army picks one rule's options, as fielding froze it from the rules its list holds (`withFrozenChoiceLimits`):
 * the rule's selection, or the one another rule puts in its place (`selectionFrom`); the extra uses of spent options its
 * rules bring; the options some units are held to; the army or Detachment rule that keeps every option active; and the
 * rules and bought Stratagems that add an army pick of it beside the rule's own, which `choose` doesn't count.
 */
export type FrozenChoiceLimit = {
  rule: string
  selection?: ChoiceSelection
  selectionFrom?: string
  extraUses?: FrozenExtraUse[]
  restrictions?: FrozenChoiceRestriction[]
  allActive?: string
  /** The list's rules that add an army pick of this rule beside its own, as Skulls for the Skull Throne. */
  addedBy?: string[]
}

/**
 * Why an army may not pick an option now: another rule keeps every option active, or this one from the start
 * (`always-active`); the option is already active (`active`); the pick holds for the battle, or until it is completed
 * (`locked`); the option was used this battle and no extra use is left (`spent`); or more options are picked at one
 * moment than the rule allows (`at-once`).
 */
export type ChoiceBlock = 'always-active' | 'active' | 'locked' | 'spent' | 'at-once'

/** The battle as one army reads its picks: the moment now, each moment's place in the battle, and whose turns are its own. */
export type ChoiceClock = { now: BattleMoment; order: (moment: BattleMoment) => number; own: (turn: PlayerId) => boolean }

/**
 * What a `use-army-choice` changes in the army's uses of a rule: the uses it takes away and the ones it records, as the
 * fold would. A correction removes the use it rewrites, so it is checked as if it had been recorded so, and a locked pick
 * may be corrected: no earlier pick is left to hold it.
 */
export type ChoiceChange = { removed: readonly ArmyChoiceUse[]; added: readonly ArmyChoiceUse[] }

type Timed = ArmyChoiceUse & { phase: Phase; turn: PlayerId }
/** A use an older server folded has no moment: it never blocks a pick and never runs out. */
const timed = (use: ArmyChoiceUse): use is Timed => use.phase !== undefined && typeof use.turn === 'string'
const momentOf = ({ round, phase, turn }: Timed): BattleMoment => ({ round, phase, turn })

/** Option names as the panel and VS Data both print them, compared without case or typographic quotes. */
const key = (name: string) => foldedText(name).replaceAll(/\s+/g, ' ').trim()
export const sameOption = (left: string, right: string) => key(left) === key(right)
// Folds each name once, as a rule at its most uses runs this for each use against the ones before it.
const unique = (names: readonly string[]) => {
  const seen = new Set<string>()
  return names.filter((name) => {
    const folded = key(name)
    if (seen.has(folded)) return false
    seen.add(folded)
    return true
  })
}

/** A rule's frozen limits, by its name, from what a list froze. */
export const choiceLimitOf = (limits: readonly FrozenChoiceLimit[] | undefined, rule: string) =>
  limits?.find((limit) => key(limit.rule) === key(rule))

/** The army's uses of a rule, oldest moment first. A unit's own pick never spends the army's, so its uses are left out. */
export const armyChoiceUsesOf = (uses: readonly ArmyChoiceUse[], rule: string) =>
  uses.filter((use) => use.unitKey === undefined && key(use.rule) === key(rule))

/** A point of the battle a rule's picks are read at: its battle round, and its place as `ChoiceClock.order` gives it. */
type Point = { round: number; order: number }
/** A turn's place in the battle, from a moment's: each turn holds every phase. */
const turnOf = (order: number) => Math.floor(order / PHASES.length)

/**
 * Where one army's picks of a rule fall in the battle: the moments of a battle round a new pick opens at (`openings`),
 * each use's place (`placed`), and whether a turn is the army's own.
 */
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
  // A press of a rule picked in the army's own Command phase made earlier in the round, as the player going second
  // presses it as the round starts, is the round's pick from that Command phase on, the last one holding until then.
  const placed = (use: Timed) => {
    const order = clock.order(momentOf(use))
    const opens = ownCommand ? openings(use.round) : []
    return opens.length && order < Math.min(...opens) ? Math.min(...opens) : order
  }
  return { own, openings, placed }
}
type Places = ReturnType<typeof placesOf>

/** Whether a use is completed by a battle round: from the round it was completed in on, as it held until then. */
const completedBy = (use: ArmyChoiceUse, round: number) => use.completed !== undefined && use.completed <= round

/** Whether a use's pick has ended by `at`: completed, or run out by how long the rule says a pick lasts. */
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
 * The picks of a rule that doesn't stack still standing among `uses`: without `stacks`, a round's picks take the place
 * of the earlier ones, each round's press replacing that round's. Where another rule adds an army pick (`added`), as
 * Final Ingredient, they are the whole set the player records as active, an option kept from an earlier round being
 * carried into the round (`carriedOver`); a pick that holds for good stays beside them.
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

/** The options a rule's uses up to `at` leave active there, each once, as a pick a later round carries is still the one. */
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
 * Whether a press of a rule that doesn't stack, where another rule adds an army pick (`addedBy`), as Final Ingredient,
 * carries an option it keeps beside its own (`alongside`) from an earlier round: one active now that the round hasn't
 * used. The fold records it in the round as `carried`, no new pick: it spends nothing, takes no moment's pick and is
 * never refused as already active. Every other rule records each option a press keeps that the round hasn't used as a
 * new pick.
 */
export function carriedOver(limit: FrozenChoiceLimit | undefined, uses: () => readonly ArmyChoiceUse[], clock: ChoiceClock) {
  const selection = limit?.selection
  if (!selection || selection.stacks || limit.allActive || !limit.addedBy?.length) return () => false
  // The uses are read only here, for a rule that can carry: a fold asks this of every press.
  const active = activeAt(selection, true, uses(), placesOf(selection, clock), { round: clock.now.round, order: clock.order(clock.now) })
  return (option: string) => active.some((each) => sameOption(each, option))
}

/**
 * What a correction of an army use to `option` (null: taken back), or a move of it into battle round `movedTo`, does to the
 * copies later rounds carried of it (`carriedOver`), as the picked option still standing there: each later round with uses
 * of the rule that carries its option holds one, until a round with uses of the rule carries none, as where the option
 * was dropped or picked again, which starts a chain of its own. A round with no uses of the rule leaves the pick standing,
 * so the chain goes on past it. Each copy follows the use to its new option, and goes where the use is taken back, where
 * its round already has that option, or where a move leaves it before the use: null in the map.
 */
export function correctedCarries(
  allUses: readonly ArmyChoiceUse[],
  use: ArmyChoiceUse | undefined,
  option: string | null,
  movedTo?: number,
): Map<ArmyChoiceUse, ArmyChoiceUse | null> {
  const changes = new Map<ArmyChoiceUse, ArmyChoiceUse | null>()
  if (!use || use.unitKey !== undefined) return changes
  const uses = armyChoiceUsesOf(allUses, use.rule)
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

/** Whether a use spends its option: a once-per-battle rule's, unless it was rolled, or may have been, where a roll spends nothing. */
const spends = (use: ArmyChoiceUse, selection: ChoiceSelection) =>
  selection.repeat === 'once-per-battle' && (!selection.roll || selection.roll.spends || use.rolled === false)

/** Whether a use was rolled, chosen, or may have been either: a rule with no dice alternative has its options chosen. */
const howPicked = (use: ArmyChoiceUse, selection: ChoiceSelection) =>
  !selection.roll || use.rolled === false ? 'chosen' : use.rolled ? 'rolled' : 'unknown'

/**
 * The second and later uses of spent options, matched to the extra uses that cover them: each extra use covers its
 * options, or any, `count` times. A repeat is unmatched only where no assignment of repeats to extra uses covers it, and
 * the extra uses for some options take the repeats they can before one for any option does, so what is left reads as
 * the assignment allows: two Assaults under Assault Mastery and Codex Discipline leave Codex Discipline's for any.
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

/**
 * Whether the army's pick before `round` holds so no new one may be made: until it is completed, or for the battle where
 * the rule picks only in the first battle round or before it. The round of the pick is its own window.
 */
function locked(selection: ChoiceSelection, uses: readonly ArmyChoiceUse[], round: number) {
  const earlier = uses.filter((use) => use.round < round)
  const latest = earlier.filter((use) => use.round === Math.max(...earlier.map((other) => other.round)))
  if (!latest.length) return false
  // Once completed, any option may be picked again, from the round it was completed in.
  if (selection.lasts === 'until-completed') return latest.some((use) => !completedBy(use, round))
  return picksOnlyAtStart(selection)
}

/** Whether a rule picks only in the first battle round or before it, so its pick holds for the battle. */
export function picksOnlyAtStart(selection: ChoiceSelection) {
  return selection.at.every(
    (moment) => !('phase' in moment) || moment.firstRoundOnly || Boolean(moment.rounds?.every((only) => only === 1)),
  )
}

/** Whether `option` is one of a part's, as a Deed of Code Chivalric's Deed. */
export const inPart = (part: ChoicePart, option: string) => part.options.some((each) => sameOption(each, option))

/** The part of a pick made of parts that holds `option`, as Code Chivalric's Deed or Quality, if the rule has parts. */
export const choicePartOf = (selection: ChoiceSelection | undefined, option: string) =>
  selection?.parts?.find((part) => inPart(part, option))

/** A part's own pick in the terms the authority reads a rule's: the rule's moments and repeat, the part's pick and how long it holds. */
export function partSelection(selection: ChoiceSelection, part: ChoicePart): ChoiceSelection {
  const { parts: _parts, roll: _roll, ...rest } = selection
  return { ...rest, choose: part.choose, ...(part.roll ? { roll: part.roll } : {}), lasts: part.lasts }
}

/** The uses of one part's options. */
const partUses = (part: ChoicePart, uses: readonly ArmyChoiceUse[]) => uses.filter((use) => inPart(part, use.option))

/** How many of the sorted values are at most `limit`. */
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
 * How many picks a part's options take: each pick takes `choose` options chosen or `roll.count` rolled, never a mix. One
 * the player didn't say was chosen or rolled, as a list or bundle from before parts records, fills the room a pick has
 * left first, then takes picks of the larger size, so it counts for no more picks than it could have been, and never none.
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
 * The picks of each part of a pick made of parts, read once from `uses`, so the authority asks them at each moment for
 * the cost of a search: `needed` is how many of a part's picks the uses placed up to `at` take, a completed pick still
 * counting as the pick it was, and `allowed` how many picks each part may take by battle round `round`: one where the
 * rule picks only in the first battle round or before it, as Code Chivalric's Oath, its Deed completed or not; else one
 * more for each pick of a part held until completed that is completed by then, as Heroes of Legend sets up a new Oath
 * once the Deed is completed. `allowed` is null where no part holds until completed: each part then reads as a rule of
 * its own.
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
 * Why the army may not make a change to its uses of a rule, by each option it records, or none for those it may. A rule
 * fielded without limits blocks nothing, and the uses already recorded always stand: an option is blocked only for what
 * the change adds past the rule. Timing never blocks one: a pick recorded late is checked at its own moment.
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
   * A pick made of parts, as Code Chivalric's Deed and Quality: each part is limited as a rule of its own, from its own
   * options, chosen or rolled on its own and holding as long as it says, and takes no more picks than the parts held
   * until completed allow (`partPicks`): one for the battle, or another once the Deed is completed where a rule opens
   * more, as Heroes of Legend. An option in no part, as one an older list names, is never blocked.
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
    // Each option's part found once, as a rule at its most uses runs this for each use against the ones before it.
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
    // Each moment a pick of any part is placed at is checked: this part's from this use on, as one recorded late counts
    // towards the picks after it too, and every other part's, as a change that takes a Deed's completion back leaves
    // room for fewer Qualities. A part already over before the change is the synced picks' to mark, not this change's.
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
    // Against the uses before the change, so a press that switches back to the start's option, or an earlier round's,
    // takes the place of this round's pick rather than reading as active. A use the change rewrites to its own option,
    // as a correction of `rolled` alone or a press of it again, isn't its own reason to be active.
    const before = recorded.filter((other) => !(change.removed.includes(other) && sameOption(other.option, use.option)))
    const holds = (among: readonly ArmyChoiceUse[], at: Point) =>
      activeAt(selection, added, among, places, at).some((option) => sameOption(option, use.option))
    if (holds(before, { round: use.round, order: from })) return 'active'
    // One recorded late, or a correction, of an option picked later in the battle would leave that later pick already
    // active where this one still holds there, so the option would be held twice, as a late pick into a round that holds
    // would lock a later one. A carried use is no pick of its own.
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
    // A rule another adds an army pick of, as Final Ingredient, may pick past a pick that holds: the authority can't tell
    // its own pick from the added one. Otherwise an earlier pick holds this one off, and a pick recorded late into an
    // earlier round holds off one already recorded after it.
    const lockedAfter = (round: number) => round > use.round && locked(selection, candidate, round) && !locked(selection, base, round)
    const rounds = [...new Set(base.map((other) => other.round))]
    if (!added && (locked(selection, base, use.round) || rounds.some(lockedAfter))) return 'locked'
    // Spent where this use's repeat is one no extra use covers, so a press keeping a new option beside a spent one blocks
    // the spent one, as the uses before the change always stand.
    const unmatched = (among: readonly ArmyChoiceUse[]) => matchedRepeats(among, selection, pools).unmatched
    if (spends(use, selection) && unmatched(candidate) > unmatched(candidate.filter((other) => other !== use))) return 'spent'
    return atOnce(use, from) ? 'at-once' : null
  }

  /**
   * Whether a use takes more picks than its round's moments open so far: each moment the rule opens a pick at takes
   * `choose` options chosen or `roll.count` rolled, never a mix. A pick recorded later in the round counts towards the
   * moments opened before it, as two Blood Tithe buys recorded together in the second Command phase, and every moment
   * after the use's is checked, as its pick counts there too, where it makes that moment need more than it did. A rule
   * that doesn't stack holds one moment's pick at a time, however many moments its round opens, as Manifold Maladies at
   * battle formations and as round 1 begins. A completed use is out of its round, one the player didn't say was rolled or
   * chosen counts towards neither, and a rule another adds an army pick of beside its own, as Skulls for the Skull Throne,
   * isn't held to `choose`, so a use it carries (`carriedOver`), never said to be rolled, takes no moment's pick.
   */
  function atOnce(use: Timed, from: number) {
    if (!selection || !places || howPicked(use, selection) === 'unknown') return false
    const round = candidate.filter((other) => other.round === use.round && (other === use || !completedBy(other, use.round)))
    const opens = places.openings(use.round)
    // How many of the round's moments the picks recorded by `at` take.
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
 * Why each of the army's uses of a rule is past its limits as the uses stand, for the fold to mark (`overLimit`): each
 * checked as if recorded after the ones before it in the battle, so a correction or an undo of an earlier one changes
 * the mark. A pick of an option already active isn't marked for a rule that doesn't stack: a press that took the place
 * of the round's pick leaves no trace of it, so a switch back to the option can't be told from a repeat of it.
 */
export function overLimitUses(limit: FrozenChoiceLimit | undefined, uses: readonly ArmyChoiceUse[], clock: ChoiceClock) {
  const marks = new Map<ArmyChoiceUse, ChoiceBlock>()
  const selection = limit?.selection
  const places = selection && placesOf(selection, clock)
  const place = (use: ArmyChoiceUse) => (!timed(use) ? -Infinity : places ? places.placed(use) : clock.order(momentOf(use)))
  // By their place in the battle, and the order they were recorded at one place; NaN between two with none keeps that.
  const sorted = [...uses].sort((left, right) => place(left) - place(right) || uses.indexOf(left) - uses.indexOf(right))
  sorted.forEach((use, at) => {
    const block = choiceChangeBlocks(limit, sorted.slice(0, at), clock, { removed: [], added: [use] }).get(use.option)
    if (block && !(block === 'active' && !selection?.stacks)) marks.set(use, block)
  })
  return marks
}

/**
 * What the panel, the alert and the datasheet read of an army's rule as the battle stands: what is active now, whether a
 * pick holds so no other may be made, and the extra uses left and where each comes from. Whether a press of an option is
 * blocked is the authority's to say for the press itself (`choiceChangeBlocks`).
 */
export type ArmyChoiceStanding = {
  active: string[]
  locked: boolean
  extraUses: { source: string; options?: string[]; left: number }[]
  /** Each part of a pick made of parts, as Code Chivalric's Deed and Quality, read as a rule of its own. */
  parts?: ArmyPartStanding[]
}
/**
 * One part of a pick made of parts as the battle stands: what of it is active now, whether no new pick of it may be made
 * now (`locked`), and whether a pick of it now would be one past the first, as an extra Oath under Heroes of Legend.
 */
export type ArmyPartStanding = { part: ChoicePart; active: string[]; locked: boolean; extra: boolean }

/**
 * The army's standing on one rule (`ArmyChoiceStanding`), from the limits its list froze, every use the battle recorded
 * and the rule's options, all of which are active under a rule that keeps them so. A rule fielded without limits has
 * none to read: the panel keeps the line it always had for it.
 */
export function armyChoiceStanding(
  limits: readonly FrozenChoiceLimit[] | undefined,
  rule: string,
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
      // Of the uses with a moment, as a use with none never runs out (`choiceChangeBlocks`).
      left: selection ? matchedRepeats(uses.filter(timed), selection, limit.extraUses!).left[at]! : count,
    })),
    ...(parts ? { parts } : {}),
  }
}

/**
 * What of the army's rule is active now as every reader of its pick shows it, the panel's row and each unit's datasheet
 * alike, or null for a rule its list froze no limits for, whose readers keep the reading they always had. The authority
 * lets a later pick stand even where it synced over the limit, as a Hyper-adaptation recorded offline in round 2 past
 * round 1's, so a rule that holds one pick at a time reads active what stands without such picks: the valid one stays
 * active. Picks that build up keep one over the limit beside the rest, a Contract reads as the authority does, since
 * Completed marks its latest open use, over the limit or not, and so does a pick made of parts, whose parts each say so.
 */
export function armyChoiceActive(
  limits: readonly FrozenChoiceLimit[] | undefined,
  rule: string,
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
 * Each part's standing (`ArmyPartStanding`) at `now`: a part is locked once its picks take every pick the parts held until
 * completed allow (`partPicks`), or, where no part holds until completed, as a rule of its own would be.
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

/** What a player reads when a pick is refused for its limit. */
export function choiceBlockMessage(block: ChoiceBlock, rule: string, option: string, selection?: ChoiceSelection) {
  switch (block) {
    case 'always-active':
      return `${option} is always active, so there is nothing to pick`
    case 'active':
      return `${option} is already active`
    case 'locked': {
      // A part of a pick made of parts says which part holds, and what it waits on where a rule opens another pick.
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
 * Whether a use of the army's rule falls in the pick window open at `at` (the moment now unless named), as the authority
 * places each use: the same battle round, from the latest moment the rule opens a pick at up to `at`'s place, until the
 * next. A press in a later phase of a round with one opening is that opening's pick, and a round with no opening is one
 * window.
 */
export function inChoiceWindow(selection: ChoiceSelection, clock: ChoiceClock, at: BattleMoment = clock.now) {
  const places = placesOf(selection, clock)
  const order = places.placed({ rule: '', option: '', ...at })
  const opens = places.openings(at.round)
  const from = Math.max(-Infinity, ...opens.filter((open) => open <= order))
  const until = Math.min(Infinity, ...opens.filter((open) => open > order))
  return (use: ArmyChoiceUse) => use.round === at.round && timed(use) && places.placed(use) >= from && places.placed(use) < until
}
