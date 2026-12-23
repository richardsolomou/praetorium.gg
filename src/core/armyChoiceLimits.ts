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

/** Whether a use's pick has ended by `at`: completed, or run out by how long the rule says a pick lasts. */
function ended(use: ArmyChoiceUse, selection: ChoiceSelection, clock: ChoiceClock, at: BattleMoment) {
  if (use.completed !== undefined) return true
  if (!timed(use)) return false
  const turn = (moment: BattleMoment) => Math.floor(clock.order(moment) / PHASES.length)
  switch (selection.lasts) {
    case 'battle':
    case 'until-completed':
      return false
    case 'battle-round':
      return at.round > use.round
    case 'phase':
      return clock.order(at) > clock.order(momentOf(use))
    case 'next-own-turn':
    case 'next-own-command-phase':
      // A Command phase opens each turn, so either lasts until the army's next turn begins.
      return turn(at) >= turn(momentOf(use)) + (clock.own(use.turn) ? 2 : 1)
  }
}

/** The options a rule's uses up to `at` leave active there. */
function activeAt(selection: ChoiceSelection, uses: readonly ArmyChoiceUse[], clock: ChoiceClock, at: BattleMoment) {
  const before = uses.filter((use) => !timed(use) || clock.order(momentOf(use)) <= clock.order(at))
  if (selection.stacks)
    return unique([...(selection.starts ?? []), ...before.filter((use) => !ended(use, selection, clock, at)).map((use) => use.option)])
  // Without `stacks`, a pick takes the place of the earlier ones, each round's press replacing that round's.
  const latest = before.filter((use) => use.round === Math.max(...before.map((other) => other.round)))
  // A rule with an option active from the start, as Prioritised Efficiency, always has one: its last pick holds until
  // another takes its place.
  if (selection.starts?.length)
    return latest.length ? latest.filter((use) => use.completed === undefined).map((use) => use.option) : [...selection.starts]
  return latest.filter((use) => !ended(use, selection, clock, at)).map((use) => use.option)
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
  if (limit?.selection) return activeAt(limit.selection, uses, clock, clock.now)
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
 * options, or any, `count` times. A repeat is unmatched only where no assignment of repeats to extra uses covers it.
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
  const place = (repeat: number, tried: Set<number>): boolean =>
    slots.some((pool, slot) => {
      if (tried.has(slot) || (pool.options && !pool.options.some((option) => sameOption(option, repeats[repeat]!)))) return false
      tried.add(slot)
      if (holder[slot] !== undefined && !place(holder[slot]!, tried)) return false
      holder[slot] = repeat
      return true
    })
  const unmatched = repeats.filter((_, repeat) => !place(repeat, new Set())).length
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
  const base = uses.filter((use) => timed(use) && !change.removed.includes(use))
  const candidate = [...base, ...change.added.filter(timed)]
  const pools = limit.extraUses ?? []
  for (const use of change.added) {
    const block = addedBlock(use)
    if (block) blocks.set(use.option, block)
  }
  return blocks

  function addedBlock(use: ArmyChoiceUse): ChoiceBlock | null {
    if (limit!.allActive) return 'always-active'
    if (!selection || !timed(use)) return null
    if (selection.stacks && selection.starts?.some((option) => sameOption(option, use.option))) return 'always-active'
    if (activeAt(selection, base, clock, momentOf(use)).some((option) => sameOption(option, use.option))) return 'active'
    if (locked(selection, base, use.round)) return 'locked'
    if (spends(use, selection) && matchedRepeats(candidate, selection, pools).unmatched > matchedRepeats(base, selection, pools).unmatched)
      return 'spent'
    // Limits count per moment of the battle, never per battle round: a rule bought in each Command phase, as Blood Tithe,
    // is bought again in the next. One the player didn't say was rolled or chosen is never counted against either, and
    // a rule another adds an army pick of beside its own, as Skulls for the Skull Throne, isn't held to `choose`.
    const how = howPicked(use, selection)
    if (how === 'unknown') return null
    const at = candidate.filter(
      (other) => other.round === use.round && other.phase === use.phase && other.turn === use.turn && howPicked(other, selection) === how,
    ).length
    if (how === 'rolled' ? at > selection.roll!.count : !limit!.addedBy?.length && at > selection.choose) return 'at-once'
    return null
  }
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
 * it where the rule allows several, and else takes their place, and pressing an option used this round takes it back.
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
  const thisRound = uses.filter((use) => use.round === clock.now.round)
  const keeps = Boolean(selection && (selection.stacks || selection.choose > 1 || limit?.addedBy?.length))
  const press = (option: string): ArmyChoiceUse => ({ rule, option, ...clock.now, ...(rolled === undefined ? {} : { rolled }) })
  return {
    limited: Boolean(selection || limit?.allActive),
    active,
    options: options.map((option) => {
      const blocked = thisRound.some((use) => sameOption(use.option, option))
        ? undefined
        : choiceChangeBlocks(limit, uses, clock, { removed: keeps ? [] : thisRound, added: [press(option)] }).get(option)
      return { option, active: active.some((name) => sameOption(name, option)), ...(blocked ? { blocked } : {}) }
    }),
    locked: Boolean(selection && locked(selection, uses.filter(timed), clock.now.round)),
    extraUses: (limit?.extraUses ?? []).map(({ source, options: only, count }, at) => ({
      source,
      ...(only ? { options: only } : {}),
      left: selection ? matchedRepeats(uses, selection, limit!.extraUses!).left[at]! : count,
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
