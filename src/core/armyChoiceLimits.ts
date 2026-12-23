import type { ArmyChoiceUse, BattleMoment, PlayerId } from './battle'
import { PHASES, type Phase } from './battlePhases'
import type { ChoiceSelection } from './battleChoices'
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
const sameOption = (left: string, right: string) => key(left) === key(right)
const unique = (names: readonly string[]) => names.filter((name, at) => names.findIndex((other) => sameOption(other, name)) === at)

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

/** Whether a use's pick has ended by `at`: completed, or run out by how long the rule says a pick lasts. */
function ended(use: ArmyChoiceUse, selection: ChoiceSelection, places: Places, at: Point) {
  if (use.completed !== undefined) return true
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
 * The picks of a rule that doesn't stack still standing among `uses`: without `stacks`, a pick takes the place of the
 * earlier ones, each round's press replacing that round's. Where another rule adds an army pick (`added`), as Final
 * Ingredient, a round's first picks are the rule's own and take the place of the earlier own ones, unless those hold for
 * good, and the rest are added picks, which stay.
 */
function standingPicks(selection: ChoiceSelection, added: boolean, uses: readonly ArmyChoiceUse[]) {
  const rounds = [...new Set(uses.map((use) => use.round))].sort((left, right) => left - right)
  if (!added) return uses.filter((use) => use.round === rounds.at(-1))
  const own = Math.max(selection.choose, selection.roll?.count ?? 0)
  let held: ArmyChoiceUse[] = []
  const kept: ArmyChoiceUse[] = []
  for (const round of rounds) {
    const picks = uses.filter((use) => use.round === round)
    if (held.length && locked(selection, uses, round)) kept.push(...picks)
    else {
      held = picks.slice(0, own)
      kept.push(...picks.slice(own))
    }
  }
  return uses.filter((use) => held.includes(use) || kept.includes(use))
}

/** The options a rule's uses up to `at` leave active there. */
function activeAt(selection: ChoiceSelection, added: boolean, uses: readonly ArmyChoiceUse[], places: Places, at: Point) {
  const before = uses.filter((use) => !timed(use) || places.placed(use) <= at.order)
  if (selection.stacks)
    return unique([...(selection.starts ?? []), ...before.filter((use) => !ended(use, selection, places, at)).map((use) => use.option)])
  const standing = standingPicks(selection, added, before)
  // A rule with an option active from the start, as Prioritised Efficiency, always has one: its last pick holds until
  // another takes its place.
  if (selection.starts?.length)
    return standing.length ? standing.filter((use) => use.completed === undefined).map((use) => use.option) : [...selection.starts]
  return standing.filter((use) => !ended(use, selection, places, at)).map((use) => use.option)
}

/**
 * The options active now, from the army's uses of the rule (`armyChoiceUsesOf`). With no limits recorded, the latest
 * round's picks, as the battle has always read them; with a rule keeping every option active, all of `options`.
 */
export function activeChoiceOptions(
  limit: FrozenChoiceLimit | undefined,
  uses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  options: readonly string[],
) {
  if (limit?.allActive) return [...options]
  if (limit?.selection) {
    const places = placesOf(limit.selection, clock)
    const now = { round: clock.now.round, order: clock.order(clock.now) }
    return activeAt(limit.selection, Boolean(limit.addedBy?.length), uses, places, now)
  }
  const round = uses.at(-1)?.round
  return uses.flatMap((use) => (use.round === round ? [use.option] : []))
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
    if (!spends(use, selection)) return []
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
  // Once completed, any option may be picked again.
  if (selection.lasts === 'until-completed') return latest.some((use) => use.completed === undefined)
  return selection.at.every(
    (moment) => !('phase' in moment) || moment.firstRoundOnly || Boolean(moment.rounds?.every((only) => only === 1)),
  )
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
    const block = addedBlock(use)
    if (block) blocks.set(use.option, block)
  }
  return blocks

  function addedBlock(use: ArmyChoiceUse): ChoiceBlock | null {
    if (allActive) return 'always-active'
    if (!selection || !places || !timed(use)) return null
    if (selection.stacks && selection.starts?.some((option) => sameOption(option, use.option))) return 'always-active'
    const from = places.placed(use)
    // Against the uses before the change, so a press that switches back to the start's option, or an earlier round's,
    // takes the place of this round's pick rather than reading as active. A use the change rewrites to its own option,
    // as a correction of `rolled` alone or a press of it again, isn't its own reason to be active.
    const before = recorded.filter((other) => !(change.removed.includes(other) && sameOption(other.option, use.option)))
    if (activeAt(selection, added, before, places, { round: use.round, order: from }).some((option) => sameOption(option, use.option)))
      return 'active'
    // A rule another adds an army pick of, as Final Ingredient, may pick past a pick that holds: the authority can't tell
    // its own pick from the added one. Otherwise an earlier pick holds this one off, and a pick recorded late into an
    // earlier round holds off one already recorded after it.
    const lockedAfter = (round: number) => round > use.round && locked(selection, candidate, round) && !locked(selection, base, round)
    if (!added && (locked(selection, base, use.round) || base.some((other) => lockedAfter(other.round)))) return 'locked'
    if (spends(use, selection) && matchedRepeats(candidate, selection, pools).unmatched > matchedRepeats(base, selection, pools).unmatched)
      return 'spent'
    return atOnce(use, from) ? 'at-once' : null
  }

  /**
   * Whether a use takes more picks than its round's moments open so far: each moment the rule opens a pick at takes
   * `choose` options chosen or `roll.count` rolled, never a mix. A pick recorded later in the round counts towards the
   * moments opened before it, as two Blood Tithe buys recorded together in the second Command phase, and every moment
   * after the use's is checked, as its pick counts there too, where it makes that moment need more than it did. A
   * completed use is out of its round, one the player didn't say was rolled or chosen counts towards neither, and a rule
   * another adds an army pick of beside its own, as Skulls for the Skull Throne, isn't held to `choose`.
   */
  function atOnce(use: Timed, from: number) {
    if (!selection || !places || howPicked(use, selection) === 'unknown') return false
    const round = candidate.filter((other) => other.round === use.round && (other === use || other.completed === undefined))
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
      return need > Math.max(1, opens.filter((open) => open <= at).length) && need > needed(without, at)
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

/** One option of a rule as the army stands: active now, and else why a press of it now is blocked. */
export type ChoiceOptionStanding = { option: string; active: boolean; blocked?: ChoiceBlock }
/**
 * What the panel, the alert and the datasheet read of an army's rule as the battle stands: whether fielding recorded its
 * limits (none: nothing is blocked), what is active now, each option as a press of it now would stand, whether the pick
 * holds for good, the extra uses left and where each comes from, and the options some units are held to.
 */
export type ArmyChoiceStanding = {
  limited: boolean
  active: string[]
  options: ChoiceOptionStanding[]
  locked: boolean
  extraUses: { source: string; options?: string[]; left: number }[]
  restrictions: FrozenChoiceRestriction[]
}

/**
 * The army's standing on one rule (`ArmyChoiceStanding`), from the limits its list froze, every use the battle recorded
 * and the rule's options; a press is `rolled`, chosen, or unsaid where absent. A press keeps the round's others beside
 * it where the rule allows several, and a rolled one the round's other rolled ones where the rule rolls several, and
 * else takes their place; pressing an option used this round takes it back.
 */
export function armyChoiceStanding(
  limits: readonly FrozenChoiceLimit[] | undefined,
  rule: string,
  allUses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  options: readonly string[],
  rolled?: boolean,
): ArmyChoiceStanding {
  const limit = choiceLimitOf(limits, rule)
  const uses = armyChoiceUsesOf(allUses, rule)
  const selection = limit?.selection
  const active = activeChoiceOptions(limit, uses, clock, options)
  // A completed use is out of its round: a press neither takes it back nor takes its place.
  const thisRound = uses.filter((use) => use.round === clock.now.round && use.completed === undefined)
  const keepsAll = Boolean(selection && (selection.stacks || selection.choose > 1 || limit?.addedBy?.length))
  // A rolled press keeps the round's other rolled options where the rule rolls several, as Combat Drugs' two.
  const keeps = (use: ArmyChoiceUse) => keepsAll || (rolled === true && (selection?.roll?.count ?? 0) > 1 && use.rolled === true)
  const press = (option: string): ArmyChoiceUse => ({ rule, option, ...clock.now, ...(rolled === undefined ? {} : { rolled }) })
  return {
    limited: Boolean(selection || limit?.allActive),
    active,
    options: options.map((option) => {
      const blocked = thisRound.some((use) => sameOption(use.option, option))
        ? undefined
        : choiceChangeBlocks(limit, uses, clock, { removed: thisRound.filter((use) => !keeps(use)), added: [press(option)] }).get(option)
      return { option, active: active.some((name) => sameOption(name, option)), ...(blocked ? { blocked } : {}) }
    }),
    locked: Boolean(selection && locked(selection, uses.filter(timed), clock.now.round)),
    extraUses: (limit?.extraUses ?? []).map(({ source, options: only, count }, at) => ({
      source,
      ...(only ? { options: only } : {}),
      left: selection ? matchedRepeats(uses, selection, limit.extraUses!).left[at]! : count,
    })),
    restrictions: limit?.restrictions ?? [],
  }
}

/** What a player reads when a pick is refused for its limit. */
export function choiceBlockMessage(block: ChoiceBlock, rule: string, option: string, selection?: ChoiceSelection) {
  switch (block) {
    case 'always-active':
      return `${option} is always active, so there is nothing to pick`
    case 'active':
      return `${option} is already active`
    case 'locked':
      return selection?.lasts === 'until-completed'
        ? `the ${rule} pick stays until it is completed`
        : `the ${rule} pick holds for the whole battle; correct it only if it was recorded by mistake`
    case 'spent':
      return `${option} was already used this battle, and no extra use is left`
    case 'at-once':
      return `${rule} can’t pick that many options at once`
  }
}
