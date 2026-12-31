import { type ChoiceRuleLookup, combatChoiceRule } from './choiceRule'
import {
  armyChoiceStanding,
  armyChoiceUsesOf,
  carriedOver,
  type ChoiceBlock,
  type ChoiceClock,
  choiceChangeBlocks,
  choiceLimitOf,
  choicePartOf,
  inPart,
  type FrozenChoiceLimit,
  inChoiceWindow,
} from './armyChoiceLimits'
import { type ChoiceUseChange, pressedChoiceChange } from './armyChoiceUses'
import type { ArmyChoiceUse, BattleState, PlayerId } from './battle'
import { type BattleChoice, type ChoicePart, type ChoiceSelection, savedBattleChoice } from './battleChoices'
import { momentOrder } from './battleMoments'
import { sameSide } from './battlePrimitives'

export type ChoiceBattle = Pick<BattleState, 'status' | 'round' | 'phase' | 'activePlayerId' | 'firstPlayerId'> & {
  players: readonly { id: PlayerId; side: number }[]
}

/** Null outside play, where nothing is pressed. */
export function armyChoiceClock(battle: ChoiceBattle, playerId: PlayerId): ChoiceClock | null {
  if (battle.status !== 'playing' || battle.round < 1 || !battle.activePlayerId) return null
  return {
    now: { round: battle.round, phase: battle.phase, turn: battle.activePlayerId },
    order: (moment) => momentOrder(battle, moment),
    own: (turn) => sameSide(battle, turn, playerId),
  }
}

export type ArmyChoicePress = { change: ChoiceUseChange & { rolled?: boolean }; blocked?: ChoiceBlock }

/**
 * Pressing an option used this round takes it back; a one-pick rule replaces the round's pick in its own window only (as
 * Blood Tithe picks at several), and a rule allowing several drops none, leaving the count to the authority.
 */
export function armyChoicePress(
  limits: readonly FrozenChoiceLimit[] | undefined,
  choice: BattleChoice,
  allUses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  label: string,
  rolled?: boolean,
): ArmyChoicePress {
  const rule = combatChoiceRule(choice.rule)
  const limit = choiceLimitOf(limits, rule)
  const selection = limit?.selection
  const uses = armyChoiceUsesOf(allUses, rule)
  const thisRound = uses.filter((use) => use.round === clock.now.round && use.completed === undefined)
  const labelOf = (use: ArmyChoiceUse) => savedBattleChoice(choice, [use.option])[0]!
  if (!selection) return { change: pressedChoiceChange(choice, uses.filter((use) => use.round === clock.now.round).map(labelOf), label) }
  // A part of a pick made of parts is chosen or rolled on its own, as Code Chivalric's Deed and Quality.
  const how = (choicePartOf(selection, label)?.roll ?? selection.roll) ? { rolled: Boolean(rolled) } : {}
  if (limit && !selection.stacks && !limit.allActive && limit.addedBy?.length)
    return setPress(limits, limit, choice, allUses, thisRound, clock, label, how)
  const keepsAll = Boolean(selection.stacks || selection.choose > 1 || limit?.addedBy?.length)
  const inWindow = inChoiceWindow(selection, clock)
  const keeps = (use: ArmyChoiceUse) =>
    keepsAll || !inWindow(use) || (selection.roll !== undefined && rolled === true && use.rolled === true)
  const pressed = thisRound.find((use) => labelOf(use) === label)
  // Uses are listed in the order the battle holds them, as `alongside` keeps them.
  const stays = pressed ? thisRound.filter((use) => use !== pressed) : thisRound.filter(keeps)
  const alongside = stays.map(labelOf)
  const option = pressed ? null : label
  const change = { option, ...(alongside.length ? { alongside } : {}), ...(option === null ? {} : how) }
  if (option === null) return { change }
  const added: ArmyChoiceUse = { ...rule, option, ...clock.now, ...how }
  const removed = thisRound.filter((use) => !stays.includes(use))
  const blocked = choiceChangeBlocks(limit, uses, clock, { removed, added: [added] }).get(option)
  return { change, ...(blocked ? { blocked } : {}) }
}

/**
 * The datasheet has no Choose / Rolled switch, so the press is chosen unless the window's pick came rolled; null for a rule
 * with no frozen limits.
 */
export function datasheetArmyPress(
  limits: readonly FrozenChoiceLimit[] | undefined,
  choice: BattleChoice,
  allUses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  label: string,
): ArmyChoicePress | null {
  const rule = combatChoiceRule(choice.rule)
  const limit = choiceLimitOf(limits, rule)
  if (!limit || (!limit.selection && !limit.allActive)) return null
  const { selection } = limit
  if (!selection || armyPickFixed(limit, choice)) return { change: { option: null }, blocked: 'always-active' }
  const part = choicePartOf(selection, label)
  const inWindow = inChoiceWindow(selection, clock)
  const picked = armyChoiceUsesOf(allUses, rule).find(
    (use) => use.completed === undefined && inWindow(use) && (!part || inPart(part, use.option)),
  )
  return armyChoicePress(limits, choice, allUses, clock, label, picked?.rolled === true)
}

/**
 * Kept so by another rule, as Paragons of Terror, or from the start; a rule whose picks made every option active still
 * presses, so the latest can be taken back.
 */
export function armyPickFixed(limit: FrozenChoiceLimit, choice: BattleChoice) {
  const starts = new Set(savedBattleChoice(choice, limit.selection?.starts ?? []))
  return !limit.selection || Boolean(limit.allActive) || choice.options.every(({ label }) => starts.has(label))
}

/**
 * For a rule another adds a pick of, as Nurgle's Gift with Final Ingredient, whose round's uses are the whole active set;
 * taking off an option the rule still holds would leave it active, so it is blocked.
 */
function setPress(
  limits: readonly FrozenChoiceLimit[] | undefined,
  limit: FrozenChoiceLimit,
  choice: BattleChoice,
  allUses: readonly ArmyChoiceUse[],
  thisRound: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  label: string,
  how: { rolled?: boolean },
): ArmyChoicePress {
  const rule = combatChoiceRule(choice.rule)
  const labelOf = (option: string) => savedBattleChoice(choice, [option])[0]!
  const activeIn = (uses: readonly ArmyChoiceUse[]) => armyChoiceStanding(limits, rule, uses, clock, []).active.map(labelOf)
  const active = activeIn(allUses)
  const others = active.filter((option) => option !== label)
  const option = active.includes(label) ? null : label
  const change = { option, ...(others.length ? { alongside: others } : {}), ...(option === null ? {} : how) }
  const kept = (use: ArmyChoiceUse) => others.includes(labelOf(use.option))
  const carry = carriedOver(limit, () => armyChoiceUsesOf(allUses, rule), clock)
  const carried = others
    .filter((other) => !thisRound.some((use) => labelOf(use.option) === other))
    .map((other): ArmyChoiceUse => ({ ...rule, option: other, ...clock.now, ...(carry(other) ? { carried: true } : {}) }))
  if (option === null) {
    const after = [...allUses.filter((use) => !thisRound.includes(use)), ...thisRound.filter(kept), ...carried]
    return activeIn(after).includes(label) ? { change, blocked: 'locked' } : { change }
  }
  const added: ArmyChoiceUse = { ...rule, option, ...clock.now, ...how }
  const removed = thisRound.filter((use) => !kept(use))
  const blocked = choiceChangeBlocks(limit, armyChoiceUsesOf(allUses, rule), clock, { removed, added: [added, ...carried] }).get(option)
  return { change, ...(blocked ? { blocked } : {}) }
}

/** Chosen and rolled options never mix at one moment, so the Choose / Rolled switch follows the window's pick. */
export function momentPickRolled(
  allUses: readonly ArmyChoiceUse[],
  rule: ChoiceRuleLookup,
  selection: ChoiceSelection,
  clock: ChoiceClock,
) {
  const inWindow = inChoiceWindow(selection, clock)
  const use = armyChoiceUsesOf(allUses, rule).find((each) => each.completed === undefined && inWindow(each))
  return use ? { rolled: use.rolled } : null
}

/**
 * Null when a pick is open or the rule may pick any round, 0 when no round is left; only words for the player, as a pick
 * outside these rounds may be one recorded late.
 */
export function nextPickRound(selection: ChoiceSelection, round: number) {
  const rounds = selection.at.map((moment) => ('rounds' in moment ? moment.rounds : undefined))
  if (rounds.some((only) => !only || only.includes(round))) return null
  const later = rounds.flatMap((only) => only?.filter((each) => each > round) ?? [])
  return later.length ? Math.min(...later) : 0
}

/**
 * The latest use not yet completed, of `part` alone where only that part holds, sent as its own option with `rolled`
 * unchanged, as validation requires.
 */
export function armyChoiceCompletion(allUses: readonly ArmyChoiceUse[], rule: ChoiceRuleLookup, part?: ChoicePart) {
  const use = armyChoiceUsesOf(allUses, rule).findLast((each) => each.completed === undefined && (!part || inPart(part, each.option)))
  if (!use) return null
  return {
    option: use.option,
    corrects: { round: use.round, option: use.option, completes: true as const },
    ...(use.rolled === undefined ? {} : { rolled: use.rolled }),
  }
}
