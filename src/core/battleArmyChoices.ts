import { type ChoiceRule, exactChoiceName, sameChoiceRule } from './choiceRule'
import { refuse, sameSide } from './battlePrimitives'
import {
  armyChoiceUsesOf,
  carriedOver,
  correctedCarries,
  type ChoiceBlock,
  type ChoiceClock,
  choiceBlockMessage,
  choiceChangeBlocks,
  choiceLimitOf,
  overLimitUses,
} from './armyChoiceLimits'
import { PHASES } from './battlePhases'
import { playedMoment, momentOrder } from './battleMoments'
import { unitChoiceKeys } from './unitChoicePicks'
import type { BattleMoment, Command, Refusal, PlayerState, ArmyChoiceUse, BattleState } from './battle'

/**
 * The army's or the unit's open uses this round; a completed use is out of its round, so a press neither replaces it nor takes it back.
 */
export function roundChoiceUses(
  state: Pick<BattleState, 'round'>,
  player: PlayerState,
  command: Extract<Command, { kind: 'use-army-choice' }>,
): ArmyChoiceUse[] {
  return player.choiceUses.filter(
    (use) =>
      sameChoiceRule(use, command, exactChoiceName) &&
      use.unitKey === command.unitKey &&
      use.source === command.source &&
      use.round === state.round &&
      use.unitOptionId === undefined &&
      (use.completed === undefined || use.completed > state.round),
  )
}

const choiceIdentity = ({ rule, ruleRecord }: ChoiceRule, previous?: ChoiceRule): ChoiceRule => {
  const record = ruleRecord ?? previous?.ruleRecord
  return { rule, ...(record ? { ruleRecord: record } : {}) }
}

export function applyArmyChoice(state: BattleState, player: PlayerState, command: Extract<Command, { kind: 'use-army-choice' }>) {
  if (command.unitOptionId !== undefined && command.unitKey) {
    applyUnitOption(state, player, command)
    return
  }
  if (command.corrects?.completes) {
    const completed = correctedChoiceUse(player, command, command.corrects)
    player.choiceUses = player.choiceUses.map((use) => (use === completed ? { ...use, completed: state.round } : use))
    return
  }
  if (command.missed && command.option !== null) {
    // A late use goes before the rule's first army use at a later moment, and otherwise last; a unit's use never places it, since a press
    // moves the army's uses past a unit's that came later.
    const corrected = command.corrects && correctedChoiceUse(player, command, command.corrects)
    const { round, phase, turn } = command.missed
    // The copies later rounds carried of a moved use follow it, and those it now comes after go.
    const carries = correctedCarries(player.choiceUses, corrected, command.option, round)
    const late: ArmyChoiceUse = {
      ...choiceIdentity(command, corrected || undefined),
      option: command.option,
      round,
      phase,
      turn,
      ...(command.rolled === undefined ? {} : { rolled: command.rolled }),
      ...(corrected && corrected.completed !== undefined ? { completed: corrected.completed } : {}),
    }
    const order = choiceUseOrder(state)
    const uses = player.choiceUses.filter((use) => use !== corrected).flatMap((use) => carriedAs(carries, use))
    const later = uses.findIndex(
      (use) => sameChoiceRule(use, late, exactChoiceName) && use.unitKey === undefined && order(use) > order(late),
    )
    uses.splice(later < 0 ? uses.length : later, 0, late)
    player.choiceUses = uses
    return
  }
  if (command.corrects) {
    // A correction rewrites the use where it stands, keeping its round, moment and place.
    const corrected = correctedChoiceUse(player, command, command.corrects)
    const carries = correctedCarries(player.choiceUses, corrected, command.option)
    player.choiceUses = player.choiceUses.flatMap((use) => {
      if (use !== corrected) return carriedAs(carries, use)
      if (command.option === null) return []
      return [
        {
          ...correctedFields(use, command.option),
          ...(command.ruleRecord ? { ruleRecord: command.ruleRecord } : {}),
          option: command.option,
          ...(command.rolled === undefined ? {} : { rolled: command.rolled }),
        },
      ]
    })
    return
  }
  // The round's open uses move last, the command's own option newest, since the last one is read as the latest.
  const now = roundChoiceUses(state, player, command)
  const carried = armyCarriedOver(state, player, command)
  player.choiceUses = player.choiceUses.filter((use) => !now.includes(use))
  for (const option of roundChoiceOptions(command)) {
    const own = option === command.option
    player.choiceUses.push(
      (own ? undefined : now.findLast((use) => use.option === option)) ?? {
        ...choiceIdentity(
          command,
          now.findLast((use) => use.option === option),
        ),
        option,
        round: state.round,
        phase: state.phase,
        turn: state.activePlayerId,
        ...(own && command.rolled !== undefined ? { rolled: command.rolled } : {}),
        ...(command.unitKey === undefined ? {} : { unitKey: command.unitKey }),
        ...(command.source === undefined ? {} : { source: command.source }),
        ...(!own && carried(option) ? { carried: true as const } : {}),
      },
    )
  }
}

function unitOptionUses(state: BattleState, player: PlayerState, command: Extract<Command, { kind: 'use-army-choice' }>) {
  const keys = unitChoiceKeys(player.units, command.unitKey!)
  const current = player.choiceUses.filter(
    (use) =>
      use.unitOptionId !== undefined &&
      use.ruleRecord === command.ruleRecord &&
      use.unitKey !== undefined &&
      keys.includes(use.unitKey) &&
      use.round === state.round &&
      use.phase === state.phase &&
      use.turn === state.activePlayerId,
  )
  return { keys, current }
}

export function unitOptionRefusal(state: BattleState, player: PlayerState, command: Extract<Command, { kind: 'use-army-choice' }>) {
  if (
    !command.unitKey ||
    !command.ruleRecord ||
    (command.unitOptionId === null) !== (command.option === null) ||
    command.alongside ||
    command.corrects ||
    command.missed ||
    command.source
  )
    return refuse('invalid-correction', 'a unit option records one pick for the current phase')
  const { current } = unitOptionUses(state, player, command)
  if (command.unitOptionId === null && !current.length) return refuse('use-unchanged', 'nothing was picked this phase to take back')
  if (command.unitOptionId && current.at(-1)?.unitOptionId === command.unitOptionId)
    return refuse('use-unchanged', 'that option was already picked this phase')
  return null
}

function applyUnitOption(state: BattleState, player: PlayerState, command: Extract<Command, { kind: 'use-army-choice' }>) {
  const { keys, current } = unitOptionUses(state, player, command)
  player.choiceUses = player.choiceUses.filter((use) => !current.includes(use))
  const { option, unitOptionId } = command
  if (option === null || !unitOptionId) return
  // Store the choice on the members as they stood. If the bodyguard falls, the leader still used it this phase.
  for (const unitKey of keys)
    player.choiceUses.push({
      ...choiceIdentity(command),
      option,
      unitOptionId,
      unitKey,
      round: state.round,
      phase: state.phase,
      turn: state.activePlayerId,
    })
}

/** The use after a correction: its changed copy, null where a carried one is dropped, else itself. */
function carriedAs(carries: ReadonlyMap<ArmyChoiceUse, ArmyChoiceUse | null>, use: ArmyChoiceUse): ArmyChoiceUse[] {
  if (!carries.has(use)) return [use]
  const copy = carries.get(use)
  return copy ? [copy] : []
}

/** Whether the press carries an option from an earlier round (`carriedOver`), as the uses stand before it. */
function armyCarriedOver(state: BattleState, player: PlayerState, command: Extract<Command, { kind: 'use-army-choice' }>) {
  // The army's uses are read only for a rule that can carry, as a hostile log may name a new rule with every press.
  if (command.unitKey !== undefined || !command.alongside?.length) return () => false
  const clock = armyChoiceClock(state, player)
  if (!clock) return () => false
  const limit = choiceLimitOf(player.roster?.built?.choiceLimits, command)
  return carriedOver(limit, () => armyChoiceUsesOf(player.choiceUses, limit ?? command), clock)
}

function correctedFields(use: ArmyChoiceUse, option: string) {
  const { rolled: _, carried, ...rest } = use
  return { ...rest, ...(carried && option === rest.option ? { carried } : {}) }
}

/** Null before a turn is played. */
function armyChoiceClock(state: BattleState, player: PlayerState, playing = state.activePlayerId): ChoiceClock | null {
  if (!playing) return null
  return {
    now: { round: state.round, phase: state.phase, turn: playing },
    order: (moment) => momentOrder(state, moment),
    own: (turn) => sameSide(state, turn, player.id),
  }
}

/**
 * Run once after the fold, since a correction, an undo or a refielded list changes marks already set; a finished battle reads its turns
 * by the turn it ended in.
 */
export function markOverLimit(state: BattleState) {
  for (const player of state.players) {
    const limits = player.roster?.built?.choiceLimits
    const clock = armyChoiceClock(state, player, state.activePlayerId ?? state.resumePlayerId)
    if (!limits || !clock) continue
    const marks = new Map<ArmyChoiceUse, ChoiceBlock>()
    // Once per limit, never per spelling a log gives its rule, or a hostile log could multiply the checks.
    for (const limit of limits) {
      if (choiceLimitOf(limits, limit) !== limit) continue
      const uses = armyChoiceUsesOf(player.choiceUses, limit)
      if (uses.length) for (const [use, mark] of overLimitUses(limit, uses, clock)) marks.set(use, mark)
    }
    if (marks.size) player.choiceUses = player.choiceUses.map((use) => (marks.has(use) ? { ...use, overLimit: marks.get(use) } : use))
  }
}

/**
 * Well past any legal battle (5 rounds of 13 picks, two at once, is 130), it bounds what a hostile log can make `overLimitUses` check.
 */
const ARMY_CHOICE_USES_MAX = 200

/** Refused live and from a queue alike. */
export function choiceUsesFullRefusal(state: BattleState, player: PlayerState, command: Extract<Command, { kind: 'use-army-choice' }>) {
  if (command.unitKey !== undefined || command.corrects) return null
  const adds = command.missed ? 1 : roundChoiceOptions(command).length - roundChoiceUses(state, player, command).length
  const limit = choiceLimitOf(player.roster?.built?.choiceLimits, command)
  return adds > 0 && armyChoiceUsesOf(player.choiceUses, limit ?? command).length + adds > ARMY_CHOICE_USES_MAX
    ? refuse('choice-uses-full', `the army has recorded as many uses of ${command.rule} as a battle can hold`)
    : null
}

const correctedChoiceUse = (
  player: PlayerState,
  command: Extract<Command, { kind: 'use-army-choice' }>,
  corrects: { round: number; option: string },
) =>
  // A unit's pick given by two sources may hold one option twice in a round.
  player.choiceUses.findLast(
    (use) =>
      sameChoiceRule(use, command, exactChoiceName) &&
      use.unitOptionId === undefined &&
      use.unitKey === command.unitKey &&
      use.source === command.source &&
      use.round === corrects.round &&
      use.option === corrects.option,
  )

/** A correction names a use already recorded, by round and option, and keeps no others beside it. */
export function choiceCorrectionRefusal(
  state: BattleState,
  player: PlayerState,
  command: Extract<Command, { kind: 'use-army-choice' }>,
  corrects: { round: number; option: string },
): Refusal | null {
  if (command.alongside) return refuse('invalid-correction', 'a correction changes one use and keeps no others beside it')
  if (corrects.round > state.round) return refuse('out-of-range', 'that round has not been played yet')
  const corrected = correctedChoiceUse(player, command, corrects)
  if (!corrected) return refuse('nothing-to-correct', `${corrects.option} was not used that round`)
  if (command.option === corrects.option)
    return command.rolled === corrected.rolled ? refuse('use-unchanged', 'that use is already recorded so') : null
  if (command.option !== null && roundChoiceUses({ round: corrects.round }, player, command).some((use) => use.option === command.option))
    return refuse('use-unchanged', 'that option is already used that round')
  return null
}

/**
 * A completion repeats the use's option and `rolled`, so a bundle that doesn't know `completes` reads a correction that changes nothing.
 */
export function choiceCompletionRefusal(
  state: BattleState,
  player: PlayerState,
  command: Extract<Command, { kind: 'use-army-choice' }>,
  corrects: { round: number; option: string },
): Refusal | null {
  if (command.alongside || command.missed || command.option !== corrects.option)
    return refuse('invalid-correction', 'a completion names the use it completes and nothing else')
  if (corrects.round > state.round) return refuse('out-of-range', 'that round has not been played yet')
  const completed = correctedChoiceUse(player, command, corrects)
  if (!completed) return refuse('nothing-to-correct', `${corrects.option} was not used that round`)
  if (completed.completed !== undefined) return refuse('use-unchanged', `${corrects.option} is already completed`)
  return command.rolled === completed.rolled ? null : refuse('invalid-correction', 'a completion keeps how the use was picked')
}

/** Any earlier moment of the battle is allowed, since a pick's limits never turn on when it was recorded. */
export function missedChoiceRefusal(
  state: BattleState,
  player: PlayerState,
  command: Extract<Command, { kind: 'use-army-choice' }>,
  missed: BattleMoment,
): Refusal | null {
  // An attached unit shows whichever of its units changed a use last, which a use placed by its moment would hide, so a unit's own pick
  // is never recorded late.
  if (command.unitKey !== undefined) return refuse('invalid-correction', 'a unit’s own use is recorded only as it happens')
  if (command.option === null || command.alongside)
    return refuse('invalid-correction', 'a use recorded late names one option and keeps no others beside it')
  const now = playedMoment(state)
  if (!now || !state.players.some((seated) => seated.id === missed.turn))
    return refuse('missed-moment', 'a use recorded late belongs to an earlier moment of this battle')
  // Only a move may name this moment, as a Blood Tithe buy recorded in the other player's Command phase: as two commands, one undo would
  // lose the pick or its completion.
  const order = momentOrder(state, missed) - momentOrder(state, now)
  if (command.corrects ? order > 0 : order >= 0)
    return refuse(
      'missed-moment',
      command.corrects ? 'a use moves to this moment or an earlier one' : 'a use recorded late belongs to an earlier moment of this battle',
    )
  const corrected = command.corrects && correctedChoiceUse(player, command, command.corrects)
  if (command.corrects && !corrected) return refuse('nothing-to-correct', `${command.corrects.option} was not used that round`)
  if (corrected?.completed !== undefined && missed.round > corrected.completed)
    return refuse('missed-moment', 'a completed use belongs to a round before it was completed')
  const taken = roundChoiceUses({ round: missed.round }, player, command).some((use) => use !== corrected && use.option === command.option)
  if (taken) return refuse('use-unchanged', 'that option is already used that round')
  const same =
    corrected &&
    corrected.option === command.option &&
    corrected.rolled === command.rolled &&
    corrected.round === missed.round &&
    corrected.phase === missed.phase &&
    // Allies on one side share their turn, as `momentOrder` reads it.
    sameSide(state, corrected.turn ?? null, missed.turn)
  return same ? refuse('use-unchanged', 'that use is already recorded so') : null
}

/**
 * Why the frozen limits block each use this command records (`choiceChangeBlocks`), mirroring `applyArmyChoice`; a unit's own pick and a
 * completion never spend the army's.
 */
function armyChoiceBlocks(state: BattleState, player: PlayerState, command: Extract<Command, { kind: 'use-army-choice' }>) {
  const limit = choiceLimitOf(player.roster?.built?.choiceLimits, command)
  const clock = armyChoiceClock(state, player)
  if (!limit || command.unitKey !== undefined || command.corrects?.completes || !clock) return new Map<string, ChoiceBlock>()
  const { now } = clock
  const uses = armyChoiceUsesOf(player.choiceUses, limit)
  const rolled = command.rolled === undefined ? {} : { rolled: command.rolled }
  const corrected = command.corrects && correctedChoiceUse(player, command, command.corrects)
  if (command.missed || corrected) {
    if (command.option === null || (command.corrects && !corrected)) return new Map<string, ChoiceBlock>()
    const before: ArmyChoiceUse = corrected ?? { ...choiceIdentity(command), option: command.option, round: now.round }
    const { rolled: _, overLimit: _stale, carried: _carried, ...kept } = before
    // As the fold does: a correction in place keeps the carry of a use left on its option, and one recorded late is new.
    const carried = !command.missed && corrected && correctedFields(corrected, command.option).carried
    const added = { ...kept, ...command.missed, option: command.option, ...rolled, ...(carried ? { carried } : {}) }
    const carries = correctedCarries(player.choiceUses, corrected, command.option, command.missed?.round)
    const copies = [...carries.values()].filter((copy): copy is ArmyChoiceUse => copy !== null)
    return choiceChangeBlocks(limit, uses, clock, {
      removed: corrected ? [corrected, ...carries.keys()] : [],
      added: [added, ...copies],
    })
  }
  // The command's own option is recorded anew with its `rolled`, so a rolled option pressed again as chosen is a chosen use.
  const round = roundChoiceUses(state, player, command)
  const next = roundChoiceOptions(command)
  const kept = (option: string) => option !== command.option && next.includes(option) && round.some((use) => use.option === option)
  const carried = armyCarriedOver(state, player, command)
  const added = next.flatMap((option) => {
    if (kept(option)) return []
    const own = option === command.option
    return [
      {
        ...choiceIdentity(command),
        option,
        ...now,
        ...(own ? rolled : {}),
        ...(!own && carried(option) ? { carried: true as const } : {}),
      },
    ]
  })
  return choiceChangeBlocks(limit, uses, clock, { removed: round.filter((use) => !kept(use.option)), added })
}

/** A queued command is accepted and marked by the fold, as refusing it would hold back the rest of its queue. */
export function pickLimitRefusal(
  state: BattleState,
  player: PlayerState,
  command: Extract<Command, { kind: 'use-army-choice' }>,
  queued: boolean,
): Refusal | null {
  if (queued) return null
  const [blocked] = armyChoiceBlocks(state, player, command)
  if (!blocked) return null
  const selection = choiceLimitOf(player.roster?.built?.choiceLimits, command)?.selection
  // A current device never offers this, so whoever meets it is on an older app or lost a race with another device.
  return refuse(
    'pick-limit',
    `${choiceBlockMessage(blocked[1], command.rule, blocked[0], selection)}. Update Praetorium if it still offers this pick`,
  )
}

/** A use an older server folded without a moment takes its round's start. */
const choiceUseOrder = (state: BattleState) => (use: ArmyChoiceUse) =>
  use.phase && use.turn ? momentOrder(state, { round: use.round, phase: use.phase, turn: use.turn }) : (use.round - 1) * 2 * PHASES.length

/** A log written before `alongside` names one option at most. */
export const roundChoiceOptions = ({ option, alongside = [] }: Extract<Command, { kind: 'use-army-choice' }>) => [
  ...new Set([...alongside, ...(option === null ? [] : [option])]),
]
