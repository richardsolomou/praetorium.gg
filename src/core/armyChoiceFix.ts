import { combatChoiceRule } from './choiceRule'
import {
  armyChoiceUsesOf,
  type ChoiceBlock,
  type ChoiceClock,
  choiceChangeBlocks,
  choiceLimitOf,
  correctedCarries,
  type FrozenChoiceLimit,
} from './armyChoiceLimits'
import { armyChoicePress, type ChoiceBattle } from './armyChoicePress'
import type { ArmyChoiceUse, BattleMoment, PlayerId } from './battle'
import type { Phase } from './battlePhases'
import { type BattleChoice, savedBattleChoice } from './battleChoices'

export type ChoiceFixSend = {
  option: string | null
  alongside?: string[]
  rolled?: boolean
  corrects?: { round: number; option: string }
  missed?: BattleMoment
}

/**
 * The option was wrong (`change`), nothing was picked (`take-back`), it was picked at another moment (`move`), a pick was
 * never recorded (`add`), or one was marked completed by mistake (`reopen`).
 */
export type ChoiceFix =
  | { kind: 'change'; use: ArmyChoiceUse; option: string; rolled?: boolean }
  | { kind: 'take-back'; use: ArmyChoiceUse }
  | { kind: 'reopen'; use: ArmyChoiceUse }
  | { kind: 'move'; use: ArmyChoiceUse; to: BattleMoment }
  | { kind: 'add'; option: string; at: BattleMoment; rolled?: boolean }

type Timed = ArmyChoiceUse & { phase: NonNullable<ArmyChoiceUse['phase']>; turn: PlayerId }
const timed = (use: ArmyChoiceUse): use is Timed => use.phase !== undefined && typeof use.turn === 'string'
const momentOf = ({ round, phase, turn }: Timed): BattleMoment => ({ round, phase, turn })
const corrects = (use: ArmyChoiceUse) => ({ round: use.round, option: use.option })
// A correction that omits `rolled` records the use as unsaid, so every one sends what it should be.
const how = (rolled: boolean | undefined) => (rolled === undefined ? {} : { rolled })

/**
 * Changing a pick to an option spent at another use swaps the two, ordered so each step is legal on its own, because an
 * army pick never rebases (`queuedOperation`) and a failed step drops the ones behind it.
 */
export function armyChoiceFix(
  limits: readonly FrozenChoiceLimit[] | undefined,
  choice: BattleChoice,
  allUses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  fix: ChoiceFix,
): { sends: ChoiceFixSend[]; blocked?: ChoiceBlock; swapped?: ArmyChoiceUse } {
  const rule = combatChoiceRule(choice.rule)
  const limit = choiceLimitOf(limits, rule)
  const uses = armyChoiceUsesOf(allUses, rule)
  const labelOf = (option: string) => savedBattleChoice(choice, [option])[0]!
  const blocks = (removed: ArmyChoiceUse[], added: ArmyChoiceUse[], option: string) =>
    choiceChangeBlocks(limit, uses, clock, { removed, added }).get(option)
  // The copies later rounds carried of a use follow its correction or move, as the battle does it (`correctedCarries`).
  const withCarries = (use: ArmyChoiceUse, changed: ArmyChoiceUse, option: string, movedTo?: number) => {
    const carries = correctedCarries(allUses, use, option, movedTo)
    const copies = [...carries.values()].filter((copy): copy is ArmyChoiceUse => copy !== null)
    return blocks([use, ...carries.keys()], [changed, ...copies], option)
  }
  // Mirrors the battle's refusals (`missedChoiceRefusal`, `choiceCorrectionRefusal`): a round that already has the option
  // open reads as active, a completed use moved past its completion as locked.
  const placed = (option: string, round: number, use?: ArmyChoiceUse): ChoiceBlock | undefined =>
    use?.completed !== undefined && round > use.completed
      ? 'locked'
      : uses.some(
            (each) =>
              each !== use &&
              each.round === round &&
              (each.completed === undefined || each.completed > round) &&
              labelOf(each.option) === labelOf(option),
          )
        ? 'active'
        : undefined
  // Recorded late where the moment has passed, else pressed now, with `rolled` left unsaid where the use never said it.
  const again = (option: string, moment: BattleMoment, rolled: boolean | undefined, after: readonly ArmyChoiceUse[]): ChoiceFixSend => {
    if (clock.order(moment) < clock.order(clock.now)) return { option, missed: moment, ...how(rolled) }
    const { rolled: said, ...pressed } = armyChoicePress(limits, choice, after, clock, option, rolled).change
    return { ...pressed, ...how(rolled === undefined ? undefined : said) }
  }
  if (fix.kind === 'take-back') return { sends: [{ option: null, corrects: corrects(fix.use) }] }
  if (fix.kind === 'reopen') {
    // No command takes a completion back and a move keeps it, so the pick is taken back and recorded again at its own
    // moment.
    const { completed: _completed, overLimit: _stale, ...open } = fix.use
    const blocked = fix.use.completed === undefined ? 'locked' : blocks([fix.use], [open], fix.use.option)
    const option = labelOf(fix.use.option)
    const after = allUses.filter((each) => each !== fix.use)
    const send: ChoiceFixSend = timed(fix.use)
      ? again(option, momentOf(fix.use), fix.use.rolled, after)
      : armyChoicePress(limits, choice, after, clock, option, fix.use.rolled).change
    return { sends: [{ option: null, corrects: corrects(fix.use) }, send], ...(blocked ? { blocked } : {}) }
  }
  if (fix.kind === 'add') {
    const added = { ...rule, option: fix.option, ...fix.at, ...how(fix.rolled) }
    const blocked = placed(fix.option, fix.at.round) ?? blocks([], [added], fix.option)
    return { sends: [{ option: fix.option, missed: fix.at, ...how(fix.rolled) }], ...(blocked ? { blocked } : {}) }
  }
  if (fix.kind === 'move') {
    const option = labelOf(fix.use.option)
    const blocked =
      placed(fix.use.option, fix.to.round, fix.use) ?? withCarries(fix.use, { ...fix.use, ...fix.to }, fix.use.option, fix.to.round)
    return {
      sends: [{ option, corrects: corrects(fix.use), missed: fix.to, ...how(fix.use.rolled) }],
      ...(blocked ? { blocked } : {}),
    }
  }
  const { use, option } = fix
  const rolled = fix.rolled ?? use.rolled
  const changed = { ...use, option, ...how(rolled) }
  const send: ChoiceFixSend = { option, corrects: corrects(use), ...how(rolled) }
  const sameRound = labelOf(option) === labelOf(use.option) ? undefined : placed(option, use.round, use)
  const blocked = sameRound ?? withCarries(use, changed, option)
  // An option spent elsewhere, or still active from an earlier pick of a rule that builds up, is the other use's to swap.
  const swaps =
    (limit?.selection?.repeat === 'once-per-battle' && blocked === 'spent') ||
    (limit?.selection?.stacks && blocked === 'active' && !sameRound)
  const other = swaps ? swapped(uses, use, option, labelOf) : undefined
  if (!other || !timed(other)) return { sends: [send], ...(blocked ? { blocked } : {}) }
  const back = { ...other, option: use.option }
  const swapBlocked = blocks([use, other], [changed, back], option) ?? blocks([use, other], [changed, back], use.option)
  if (swapBlocked) return { sends: [send], blocked: swapBlocked }
  const after = allUses.filter((each) => each !== other).map((each) => (each === use ? changed : each))
  const restore = again(labelOf(use.option), momentOf(other), other.rolled, after)
  return { sends: [{ option: null, corrects: corrects(other) }, send, restore], swapped: other }
}

/** The use in another round that spent or holds `option`, which a change of `use` to it swaps with. */
const swapped = (uses: readonly ArmyChoiceUse[], use: ArmyChoiceUse, option: string, labelOf: (option: string) => string) =>
  uses.findLast((each) => each !== use && each.round !== use.round && each.completed === undefined && labelOf(each.option) === option)

/** `own` is whether it is the army's own turn there. */
export type PickMoment = { moment: BattleMoment; own: boolean }

/**
 * Moments up to now at which the army could have picked, earliest first; a late pick names an earlier one, and a move may
 * also name now.
 */
export function choicePickMoments(
  choice: BattleChoice,
  limits: readonly FrozenChoiceLimit[] | undefined,
  battle: ChoiceBattle,
  playerId: PlayerId,
  clock: ChoiceClock,
): PickMoment[] {
  const selection = choiceLimitOf(limits, combatChoiceRule(choice.rule))?.selection
  if (!selection) return []
  const side = battle.players.find((player) => player.id === playerId)?.side
  const ownTurn = battle.players.find((player) => player.side === side)?.id ?? playerId
  const otherTurn = battle.players.find((player) => player.side !== side)?.id
  const first = battle.firstPlayerId ?? ownTurn
  const moments: PickMoment[] = []
  for (let round = 1; round <= battle.round; round++)
    for (const at of selection.at) {
      // A pick before the first battle round counts as one in the first player's first Command phase.
      if (!('phase' in at)) {
        if (round === 1) moments.push({ moment: { round, phase: 'command', turn: first }, own: clock.own(first) })
        continue
      }
      if ((at.rounds && !at.rounds.includes(round)) || (at.firstRoundOnly && round > 1)) continue
      const phase: Phase = at.phase === null || at.phase === 'any' ? 'command' : at.phase
      const roundWide = at.moment === 'round-start' || at.moment === 'round-end'
      const turns = roundWide
        ? [first]
        : at.turn === 'your-turn'
          ? [ownTurn]
          : at.turn === 'opponent-turn'
            ? [otherTurn]
            : [first, first === ownTurn ? otherTurn : ownTurn]
      for (const turn of turns) if (turn !== undefined) moments.push({ moment: { round, phase, turn }, own: clock.own(turn) })
    }
  const now = clock.order(clock.now)
  const seen = new Set<number>()
  return moments
    .filter(({ moment }) => {
      const order = clock.order(moment)
      if (order > now || seen.has(order)) return false
      seen.add(order)
      return true
    })
    .sort((left, right) => clock.order(left.moment) - clock.order(right.moment))
}
