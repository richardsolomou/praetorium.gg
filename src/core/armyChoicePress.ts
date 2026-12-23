import {
  armyChoiceUsesOf,
  type ChoiceBlock,
  type ChoiceClock,
  choiceChangeBlocks,
  choiceLimitOf,
  type FrozenChoiceLimit,
} from './armyChoiceLimits'
import { type ChoiceUseChange, pressedChoiceChange } from './armyChoiceUses'
import type { ArmyChoiceUse, BattleState, PlayerId } from './battle'
import { type BattleChoice, type ChoiceSelection, savedBattleChoice } from './battleChoices'
import { momentOrder } from './battleMoments'
import { sameSide } from './battlePrimitives'

/** What a battle, or a view of one, tells an army's picks about the moment: enough to build its `ChoiceClock`. */
export type ChoiceBattle = Pick<BattleState, 'status' | 'round' | 'phase' | 'activePlayerId' | 'firstPlayerId'> & {
  players: readonly { id: PlayerId; side: number }[]
}

/** The clock `playerId`'s army reads its picks by, or null outside play, where nothing is pressed. */
export function armyChoiceClock(battle: ChoiceBattle, playerId: PlayerId): ChoiceClock | null {
  if (battle.status !== 'playing' || battle.round < 1 || !battle.activePlayerId) return null
  return {
    now: { round: battle.round, phase: battle.phase, turn: battle.activePlayerId },
    order: (moment) => momentOrder(battle, moment),
    own: (turn) => sameSide(battle, turn, playerId),
  }
}

/** A press of an army's option: the `use-army-choice` fields it sends, and why the limits its list froze block it. */
export type ArmyChoicePress = { change: ChoiceUseChange & { rolled?: boolean }; blocked?: ChoiceBlock }

/**
 * What pressing `label` of the army's `choice` sends now, `rolled` or chosen where the rule has a dice alternative, and
 * why its limits block it. Pressing an option used this round takes it back. A rule fielded without limits presses as it
 * always has. A rule that allows one pick at a time replaces the round's in its own window, keeping any use at another of
 * the round's moments where the rule picks at several (as Blood Tithe) and the other rolled options beside a rolled one;
 * a completed use stays as the battle holds it, so it is neither kept nor replaced here. A rule that allows several,
 * builds up or gains picks from another rule never drops one: the authority says how many can stand.
 */
export function armyChoicePress(
  limits: readonly FrozenChoiceLimit[] | undefined,
  choice: BattleChoice,
  allUses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  label: string,
  rolled?: boolean,
): ArmyChoicePress {
  const rule = choice.rule.name
  const limit = choiceLimitOf(limits, rule)
  const selection = limit?.selection
  const uses = armyChoiceUsesOf(allUses, rule)
  const thisRound = uses.filter((use) => use.round === clock.now.round && use.completed === undefined)
  const labelOf = (use: ArmyChoiceUse) => savedBattleChoice(choice, [use.option])[0]!
  if (!selection) return { change: pressedChoiceChange(choice, uses.filter((use) => use.round === clock.now.round).map(labelOf), label) }
  const how = selection.roll ? { rolled: Boolean(rolled) } : {}
  const keepsAll = Boolean(selection.stacks || selection.choose > 1 || limit?.addedBy?.length)
  const severalMoments = selection.at.length > 1 || selection.at.some((moment) => 'turn' in moment && moment.turn === 'either')
  const atNow = ({ round, phase, turn }: ArmyChoiceUse) =>
    phase !== undefined && typeof turn === 'string' && clock.order({ round, phase, turn }) === clock.order(clock.now)
  const keeps = (use: ArmyChoiceUse) =>
    keepsAll || (severalMoments && !atNow(use)) || (selection.roll !== undefined && rolled === true && use.rolled === true)
  const pressed = thisRound.find((use) => labelOf(use) === label)
  // Uses are listed in the order the battle holds them, as `alongside` keeps them.
  const stays = pressed ? thisRound.filter((use) => use !== pressed) : thisRound.filter(keeps)
  const alongside = stays.map(labelOf)
  const option = pressed ? null : label
  const change = { option, ...(alongside.length ? { alongside } : {}), ...(option === null ? {} : how) }
  if (option === null) return { change }
  const added: ArmyChoiceUse = { rule, option, ...clock.now, ...how }
  const removed = thisRound.filter((use) => !stays.includes(use))
  const blocked = choiceChangeBlocks(limit, uses, clock, { removed, added: [added] }).get(option)
  return { change, ...(blocked ? { blocked } : {}) }
}

/**
 * How the army's pick of a rule at the moment now came, where it has one: rolled, chosen, or unsaid. Chosen and rolled
 * options never mix at one moment, so the Choose / Rolled switch follows the moment's pick.
 */
export function momentPickRolled(allUses: readonly ArmyChoiceUse[], rule: string, clock: ChoiceClock) {
  const now = clock.order(clock.now)
  const use = armyChoiceUsesOf(allUses, rule).find(
    ({ round, phase, turn, completed }) =>
      completed === undefined && phase !== undefined && typeof turn === 'string' && clock.order({ round, phase, turn }) === now,
  )
  return use ? { rolled: use.rolled } : null
}

/**
 * When the army's next pick of a rule that picks only in some battle rounds opens, as Harbingers of Dread in rounds 1, 2
 * and 4: null in a round it picks, or for a rule that may pick in any; 0 once no round is left. Only words for the player:
 * a pick recorded outside them is never refused, as it may be one recorded late.
 */
export function nextPickRound(selection: ChoiceSelection, round: number) {
  const rounds = selection.at.map((moment) => ('rounds' in moment ? moment.rounds : undefined))
  if (rounds.some((only) => !only || only.includes(round))) return null
  const later = rounds.flatMap((only) => only?.filter((each) => each > round) ?? [])
  return later.length ? Math.min(...later) : 0
}

/**
 * What marks the army's pick of a rule that holds until it is completed, as a Murderous Agenda Contract, completed this
 * round: its latest use not yet completed, named as its own option with its `rolled` unchanged, as validation requires.
 */
export function armyChoiceCompletion(allUses: readonly ArmyChoiceUse[], rule: string) {
  const use = armyChoiceUsesOf(allUses, rule).findLast((each) => each.completed === undefined)
  if (!use) return null
  return {
    option: use.option,
    corrects: { round: use.round, option: use.option, completes: true as const },
    ...(use.rolled === undefined ? {} : { rolled: use.rolled }),
  }
}
