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
 * What pressing `label` of the army's `choice` sends now, `rolled` or chosen where the rule has a dice alternative, or
 * unsaid where `rolled` is left out, and why its limits block it. Pressing an option used this round takes it back. A rule fielded without limits presses as it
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
  // A part of a pick made of parts is chosen or rolled on its own, as Code Chivalric's Deed and Quality.
  const how = (choicePartOf(selection, label)?.roll ?? selection.roll) && rolled !== undefined ? { rolled } : {}
  if (limit && !selection.stacks && !limit.allActive && limit.addedBy?.length)
    return setPress(limits, limit, choice, allUses, thisRound, clock, label, how)
  const keepsAll = Boolean(selection.stacks || selection.choose > 1 || limit?.addedBy?.length)
  const inWindow = inChoiceWindow(selection, clock)
  // A rolled press keeps the window's other rolled options, and an unsaid one, as the datasheet's, its other unsaid ones.
  const keeps = (use: ArmyChoiceUse) =>
    keepsAll ||
    !inWindow(use) ||
    (selection.roll !== undefined && (rolled === true ? use.rolled === true : rolled === undefined && use.rolled === undefined))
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
 * What pressing `label` of the army's `choice` on a unit's datasheet sends, and why the limits block it, as the panel
 * presses it (`armyChoicePress`), or null for a rule its list froze no limits for. The datasheet has no Choose / Rolled
 * switch, so the press comes as the window's pick of the rule, or of the option's part, came, as the panel's switch
 * follows that pick, and leaves `rolled` unsaid where the window has no pick yet: the limits never hold an unsaid pick to
 * `choose`, so a player who rolled two options can record both here, and it spends only where a roll spends too.
 */
export function datasheetArmyPress(
  limits: readonly FrozenChoiceLimit[] | undefined,
  choice: BattleChoice,
  allUses: readonly ArmyChoiceUse[],
  clock: ChoiceClock,
  label: string,
): ArmyChoicePress | null {
  const rule = choice.rule.name
  const limit = choiceLimitOf(limits, rule)
  if (!limit || (!limit.selection && !limit.allActive)) return null
  const { selection } = limit
  if (!selection || armyPickFixed(limit, choice)) return { change: { option: null }, blocked: 'always-active' }
  const part = choicePartOf(selection, label)
  const inWindow = inChoiceWindow(selection, clock)
  const picked = armyChoiceUsesOf(allUses, rule).find(
    (use) => use.completed === undefined && inWindow(use) && (!part || inPart(part, use.option)),
  )
  return armyChoicePress(limits, choice, allUses, clock, label, picked?.rolled)
}

/**
 * Whether every option of the army's rule stays active with nothing to press: kept so by another rule, as Paragons of
 * Terror keeps every Dread ability, or by this one from the start. A rule whose picks made every option active still
 * presses, so the latest can be taken back.
 */
export function armyPickFixed(limit: FrozenChoiceLimit, choice: BattleChoice) {
  const starts = new Set(savedBattleChoice(choice, limit.selection?.starts ?? []))
  return !limit.selection || Boolean(limit.allActive) || choice.options.every(({ label }) => starts.has(label))
}

/**
 * A press of a rule that doesn't stack where another adds a pick of it, as Nurgle's Gift with Final Ingredient, whose
 * round's uses are the whole active set: it puts one option on or takes it off, keeping every other active option beside
 * it, where one an earlier round picked carries over (`carriedOver`), and is checked as the battle checks it. Taking off
 * an option the rule still holds, as round 1's Gift for the battle, leaves it active, so it is blocked as held.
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
  const rule = choice.rule.name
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
    .map((other): ArmyChoiceUse => ({ rule, option: other, ...clock.now, ...(carry(other) ? { carried: true } : {}) }))
  if (option === null) {
    const after = [...allUses.filter((use) => !thisRound.includes(use)), ...thisRound.filter(kept), ...carried]
    return activeIn(after).includes(label) ? { change, blocked: 'locked' } : { change }
  }
  const added: ArmyChoiceUse = { rule, option, ...clock.now, ...how }
  const removed = thisRound.filter((use) => !kept(use))
  const blocked = choiceChangeBlocks(limit, armyChoiceUsesOf(allUses, rule), clock, { removed, added: [added, ...carried] }).get(option)
  return { change, ...(blocked ? { blocked } : {}) }
}

/**
 * How the army's pick of a rule in the pick window now open came, where it has one: rolled, chosen, or unsaid. Chosen and
 * rolled options never mix at one moment, so the Choose / Rolled switch follows the window's pick through its phases.
 */
export function momentPickRolled(allUses: readonly ArmyChoiceUse[], rule: string, selection: ChoiceSelection, clock: ChoiceClock) {
  const inWindow = inChoiceWindow(selection, clock)
  const use = armyChoiceUsesOf(allUses, rule).find((each) => each.completed === undefined && inWindow(each))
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
 * round: its latest use not yet completed, of `part` alone where only a part of the pick holds until then, as Code
 * Chivalric's Deed, named as its own option with its `rolled` unchanged, as validation requires.
 */
export function armyChoiceCompletion(allUses: readonly ArmyChoiceUse[], rule: string, part?: ChoicePart) {
  const use = armyChoiceUsesOf(allUses, rule).findLast((each) => each.completed === undefined && (!part || inPart(part, each.option)))
  if (!use) return null
  return {
    option: use.option,
    corrects: { round: use.round, option: use.option, completes: true as const },
    ...(use.rolled === undefined ? {} : { rolled: use.rolled }),
  }
}
