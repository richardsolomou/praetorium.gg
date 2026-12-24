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

/** The fields of one `use-army-choice` a correction sends for the army, as the command takes them. */
export type ChoiceFixSend = {
  option: string | null
  alongside?: string[]
  rolled?: boolean
  corrects?: { round: number; option: string }
  missed?: BattleMoment
}

/**
 * A pick recorded by mistake and what it should have been: another option or the same one picked the other way
 * (`change`), no pick at all (`take-back`), the moment it was really picked (`move`), a pick never recorded (`add`), or a
 * pick marked completed by mistake, as a Murderous Agenda Contract or Code Chivalric's Deed, not completed (`reopen`).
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
// A correction that leaves `rolled` out records the use as unsaid, so every one sends what it should be.
const how = (rolled: boolean | undefined) => (rolled === undefined ? {} : { rolled })

/**
 * The commands that make `fix` to the army's uses of `choice`, in order, and why its frozen limits block it. Every step is
 * checked as the authority reads it. Changing a pick to an option spent at another use of a rule picked once per battle
 * swaps the two: that use is taken back, this one corrected, and the first option recorded at the other's moment, so
 * each step stands where the swap as a whole does, and the use it swaps with comes back as `swapped`; a rule that builds
 * up swaps an option another round's pick holds the same way. An army pick never rebases (`queuedOperation`), so the page
 * sends a step the other seat wrote ahead of again where the army's picks, list and moment held (`holds`); a step that
 * still doesn't land drops the ones behind it and tells the player which were saved, for Correct to finish.
 */
export function armyChoiceFix(
  limits: readonly FrozenChoiceLimit[] | undefined,
  choice: BattleChoice,
  allUses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  fix: ChoiceFix,
): { sends: ChoiceFixSend[]; blocked?: ChoiceBlock; swapped?: ArmyChoiceUse } {
  const rule = choice.rule.name
  const limit = choiceLimitOf(limits, rule)
  const uses = armyChoiceUsesOf(allUses, rule)
  const labelOf = (option: string) => savedBattleChoice(choice, [option])[0]!
  const blocks = (removed: ArmyChoiceUse[], added: ArmyChoiceUse[], option: string) =>
    choiceChangeBlocks(limit, uses, clock, { removed, added }).get(option)
  // A correction or move of a use changes the copies later rounds carried of it too, as the battle does (`correctedCarries`).
  const withCarries = (use: ArmyChoiceUse, changed: ArmyChoiceUse, option: string, movedTo?: number) => {
    const carries = correctedCarries(allUses, use, option, movedTo)
    const copies = [...carries.values()].filter((copy): copy is ArmyChoiceUse => copy !== null)
    return blocks([use, ...carries.keys()], [changed, ...copies], option)
  }
  // The battle refuses a use placed in a round that already has the option open, and a completed one moved past its
  // completion (`missedChoiceRefusal`, `choiceCorrectionRefusal`): the first reads as active there, the second as locked.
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
  // An option recorded again at a use's moment, as it was: late where that has passed, else pressed now, with its
  // `rolled` left unsaid where the use never said it.
  const again = (option: string, moment: BattleMoment, rolled: boolean | undefined, after: readonly ArmyChoiceUse[]): ChoiceFixSend => {
    if (clock.order(moment) < clock.order(clock.now)) return { option, missed: moment, ...how(rolled) }
    const { rolled: said, ...pressed } = armyChoicePress(limits, choice, after, clock, option, rolled).change
    return { ...pressed, ...how(rolled === undefined ? undefined : said) }
  }
  if (fix.kind === 'take-back') return { sends: [{ option: null, corrects: corrects(fix.use) }] }
  if (fix.kind === 'reopen') {
    // No command takes a completion back, and a move keeps it, so the pick is taken back and recorded again as it was, at
    // its own moment: late where that has passed, else pressed now.
    const { completed: _completed, overLimit: _stale, ...open } = fix.use
    const blocked = fix.use.completed === undefined ? 'locked' : blocks([fix.use], [open], fix.use.option)
    const option = labelOf(fix.use.option)
    const after = allUses.filter((each) => each !== fix.use)
    const send: ChoiceFixSend = timed(fix.use)
      ? again(option, momentOf(fix.use), fix.use.rolled, after)
      : armyChoicePress(limits, choice, after, clock, option, fix.use.rolled === true).change
    return { sends: [{ option: null, corrects: corrects(fix.use) }, send], ...(blocked ? { blocked } : {}) }
  }
  if (fix.kind === 'add') {
    const added = { rule, option: fix.option, ...fix.at, ...how(fix.rolled) }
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
  // The first option goes where the other was: recorded late at an earlier moment, or pressed now at this one.
  const after = allUses.filter((each) => each !== other).map((each) => (each === use ? changed : each))
  const restore = again(labelOf(use.option), momentOf(other), other.rolled, after)
  return { sends: [{ option: null, corrects: corrects(other) }, send, restore], swapped: other }
}

/** The use in another round that spent or holds `option`, the one a change of `use` to it would swap with. */
const swapped = (uses: readonly ArmyChoiceUse[], use: ArmyChoiceUse, option: string, labelOf: (option: string) => string) =>
  uses.findLast((each) => each !== use && each.round !== use.round && each.completed === undefined && labelOf(each.option) === option)

/** A moment the army's rule picks at, as a correction names it, and whether it is the army's own turn there. */
export type PickMoment = { moment: BattleMoment; own: boolean }

/**
 * The moments up to now at which the army could have picked the rule's options, earliest first: each round the rule picks
 * in, at its own moment, a pick before the first battle round or at the start of a round counting as the first player's
 * Command phase. A late pick names an earlier one; a move may also name the moment now.
 */
export function choicePickMoments(
  choice: BattleChoice,
  limits: readonly FrozenChoiceLimit[] | undefined,
  battle: ChoiceBattle,
  playerId: PlayerId,
  clock: ChoiceClock,
): PickMoment[] {
  const selection = choiceLimitOf(limits, choice.rule.name)?.selection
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
