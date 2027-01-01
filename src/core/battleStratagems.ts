import { z } from 'zod'
import { attachedUnits } from './attachedUnits'
import { refuse, sameSide, sidePlayers } from './battlePrimitives'
import { type Phase, type StratagemWindow, type TurnScope, stratagemTimingRefusal } from './battlePhases'
import { momentOrder } from './battleMoments'
import type { BattleMoment, Refusal, PlayerState, BattleState, UnitState } from './battle'
import { recordCpChange } from './battleCp'
import { combatTargetAdmits, type CombatTarget } from './combatRules'

/** Which way a Stratagem moves units between the table and Strategic Reserves. */
export type ReservesMove = 'to-reserves' | 'from-reserves'

const targetSlotSchema = z.object({
  allowed: z.array(z.array(z.string())),
  excluded: z.array(z.string()),
  attacked: z.literal(true).optional(),
})
export const stratagemTargetPicksSchema = z.array(targetSlotSchema).min(2).max(10)
export type StratagemTargetPicks = z.infer<typeof stratagemTargetPicksSchema>
export type StratagemTargetPick = { unitKey: string; attacked?: true }

export type Stratagem = {
  key: string
  name: string
  cp: number
  limit: StratagemLimit
  phases?: Phase[]
  turn?: TurnScope
  /** Set where its phases fall in different turns; it then decides the timing alone. */
  windows?: StratagemWindow[]
  /** Asked about once it is used (`stratagemReserves`); absent from older pools. */
  reserves?: ReservesMove
  /** One keyword filter per friendly target option; empty when the record gives no readable target. */
  reserveTargets?: CombatTarget[]
  /** Ordered picks on a card with separate requirements for each target. */
  targetPicks?: StratagemTargetPicks
  excludedRounds?: number[]
  /**
   * The detachment that prints it, since an ally's detachment never affects the other ally's army; absent on core stratagems and in older
   * pools.
   */
  detachment?: string
  /** The Detachments of each other ally who brought the same card, named as `detachment` is; absent from older pools. */
  sharedWith?: string[]
}

export const STRATAGEM_LIMITS = ['phase', 'turn', 'battle-round', 'battle', 'unlimited'] as const
export type StratagemLimit = (typeof STRATAGEM_LIMITS)[number]

/** One side's pool holds the core cards and every detachment of both armies in a 2v1. */
export const STRATAGEMS_MAX = 48
export const STRATAGEM_CP_MAX = 6

export const MODIFIED_CORE_STRATAGEMS = ['core.fire-overwatch', 'core.heroic-intervention'] as const
export const STRATAGEM_RULES_PER_UNIT_MAX = 16
export type StratagemRuleTerms = {
  key: (typeof MODIFIED_CORE_STRATAGEMS)[number]
  cp?: { set: number } | { add: number }
  limit?: Exclude<StratagemLimit, 'unlimited'>
  perTarget?: Exclude<StratagemLimit, 'unlimited'>
  armyLimit?: true
  sharedLimit?: true
  otherUses?: 'ignored' | 'uncounted'
  friendly?: { withinInches: number; recipientKeywords?: string[]; excludedKeywords?: string[] }
}
export type FrozenStratagemRule = StratagemRuleTerms & { record: string; ability: string }
export type StratagemRuleUse = { record: string; unitKey: string }

const fieldedRule = (army: Pick<PlayerState, 'id' | 'rosterSeq'>, unit: UnitState, rule: FrozenStratagemRule) => ({
  armyId: army.id,
  rosterSeq: army.rosterSeq,
  unitKey: unit.key,
  unit: unit.name,
  destroyed: unit.destroyed,
  rule,
})
type FieldedStratagemRule = ReturnType<typeof fieldedRule>

export function stratagemRulesFor(state: BattleState, side: number, stratagem: Pick<Stratagem, 'key'>) {
  if (!MODIFIED_CORE_STRATAGEMS.some((key) => key === stratagem.key)) return []
  return sidePlayers(state, side).flatMap((army) =>
    army.units.flatMap((unit) =>
      (unit.stratagemRules ?? []).flatMap((rule) => (rule.key === stratagem.key ? [fieldedRule(army, unit, rule)] : [])),
    ),
  )
}

export function stratagemRuleOf(
  state: BattleState,
  side: number,
  stratagem: Pick<Stratagem, 'key'>,
  armyId: string,
  use: StratagemRuleUse,
) {
  const army = state.players.find((player) => player.id === armyId && player.side === side)
  const unit = army?.units.find((candidate) => candidate.key === use.unitKey)
  const rule = unit?.stratagemRules?.find((candidate) => candidate.key === stratagem.key && candidate.record === use.record)
  return army && unit && rule ? fieldedRule(army, unit, rule) : undefined
}

export function stratagemRuleCost(stratagem: Pick<Stratagem, 'cp'>, rule: FrozenStratagemRule): number {
  if (!rule.cp) return stratagem.cp
  return 'set' in rule.cp ? rule.cp.set : Math.max(0, stratagem.cp + rule.cp.add)
}

export const stratagemRoundAllowed = (stratagem: Pick<Stratagem, 'excludedRounds'>, round: number) =>
  !stratagem.excludedRounds?.includes(round)

/** `turn` and `phase` reset as play moves on. */
function limitReached(state: BattleState, uses: PlayerState['uses'], limit: StratagemLimit, moment: BattleMoment): boolean {
  if (limit === 'unlimited') return false
  if (limit === 'battle') return uses.length > 0
  if (limit === 'battle-round') return uses.some((use) => use.round === moment.round)
  const thatTurn = uses.filter((use) => use.round === moment.round && sameSide(state, use.turn, moment.turn))
  return limit === 'turn' ? thatTurn.length > 0 : thatTurn.some((use) => use.phase === moment.phase)
}

export const isNewOrders = (stratagem: Pick<Stratagem, 'name'>) => stratagem.name.trim().toLocaleLowerCase() === 'new orders'

/**
 * MFM 1.7 dropped the stratagem card that repeated this rule, so it holds for every tactical side, and a pool that still has the card
 * plays it through this.
 */
export const NEW_ORDERS: Stratagem = {
  key: 'new-orders',
  name: 'New Orders',
  cp: 1,
  limit: 'battle',
  phases: ['command'],
  turn: 'your-turn',
}

/** Asked before a card to discard is named. */
export function newOrdersRefusal(state: BattleState, player: PlayerState, cp?: number): Refusal | null {
  if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
  if (player.secondaryMode !== 'tactical') return refuse('not-tactical', 'New Orders requires tactical secondary missions')
  const refusal = stratagemRefusal(state, player, NEW_ORDERS, cp)
  if (refusal) return refusal
  if (!player.secondaries.some((secondary) => player.secondaryStatus[secondary.key] === 'active'))
    return refuse('no-active-secondaries', 'no secondary mission is active')
  if (!player.secondaryDeck?.some((card) => !player.secondaries.some((secondary) => secondary.key === card.key)))
    return refuse('deck-empty', 'no secondary missions remain to draw')
  return null
}

/** The tracker doesn't observe an enemy's attack declaration. The player supplies it with the picked units. */
export function stratagemPicksRefusal(
  stratagem: Pick<Stratagem, 'targetPicks'>,
  units: readonly UnitState[],
  picks: readonly StratagemTargetPick[],
  missed: boolean,
): Refusal | null {
  const { targetPicks } = stratagem
  if (!targetPicks) return null
  const seen = new Set<string>()
  const eligible =
    picks.length === targetPicks.length &&
    targetPicks.every((slot, index) => {
      const pick = picks[index]!
      const [host, ...joined] = attachedUnits(units, pick.unitKey)
      if (!host || seen.has(host.key)) return false
      const members = [host, ...joined].filter((unit) => missed || !unit.destroyed)
      if (!missed && (host.formation !== 'battlefield' || !members.length)) return false
      seen.add(host.key)
      const keywords = members.flatMap((unit) => unit.keywords ?? [])
      return (!slot.attacked || pick.attacked === true) && combatTargetAdmits(slot, keywords)
    })
  return eligible ? null : refuse('stratagem-target-ineligible', 'the selected units do not meet this Stratagem’s target requirements')
}

export function stratagemRefusal(
  state: BattleState,
  player: PlayerState,
  stratagem: Stratagem,
  overriddenCost?: number,
  missed?: BattleMoment,
  using?: FieldedStratagemRule,
  queued = false,
): Refusal | null {
  const moment = missed ?? { round: state.round, phase: state.phase, turn: state.activePlayerId ?? '' }
  const when = missed ? 'that' : 'this'
  const timing = stratagemTimingRefusal(stratagem, moment.phase, sameSide(state, moment.turn, player.id))
  if (timing?.refused === 'phase') return refuse('stratagem-wrong-phase', `${stratagem.name} cannot be used in ${when} phase`)
  if (timing?.refused === 'turn')
    return refuse(
      'stratagem-wrong-turn',
      `${stratagem.name} is used on ${timing.turn === 'your-turn' ? 'your' : 'your opponent’s'} turn${stratagem.windows ? ` in ${when} phase` : ''}`,
    )
  if (!stratagemRoundAllowed(stratagem, moment.round))
    return refuse('stratagem-wrong-round', `${stratagem.name} cannot be used in battle round ${moment.round}`)
  const cost = overriddenCost ?? (using ? stratagemRuleCost(stratagem, using.rule) : stratagem.cp)
  if (!Number.isInteger(cost) || cost < 0 || cost > STRATAGEM_CP_MAX) return refuse('invalid-amount', 'that is not a possible cost')
  if (player.cp < cost) return refuse('not-enough-cp', 'not enough command points')
  if (missed && fewestCpSince(state, player, missed) < cost)
    return refuse('not-enough-cp', 'that would leave too few command points at a later moment')
  const rule = using?.rule
  if (using) {
    const spent = spentRuleLimit(state, player, using, moment, queued)
    if (spent)
      return refuse(
        'stratagem-limit',
        `${using.rule.ability} has been used ${spent === 'battle' ? 'this' : when} ${spent.replace('-', ' ')}`,
      )
  }
  // Both exceptions can follow a use in this phase or turn. Only an uncounted use leaves the ordinary allowance available afterwards.
  const bypass = rule?.otherUses && (stratagem.limit === 'phase' || stratagem.limit === 'turn')
  // The rule and the card it replaced are one New Orders, whichever key a use was recorded under.
  const counted = player.uses.filter(
    (use) => use.fromRule?.otherUses !== 'uncounted' && (use.key === stratagem.key || (isNewOrders(stratagem) && isNewOrders(use))),
  )
  if (!bypass && limitReached(state, counted, stratagem.limit, moment))
    return refuse(
      'stratagem-limit',
      `${stratagem.name} has been used ${stratagem.limit === 'battle' ? 'this' : when} ${stratagem.limit.replace('-', ' ')}`,
    )
  return null
}

function spentRuleLimit(
  state: BattleState,
  player: PlayerState,
  { armyId, rosterSeq, unitKey, rule }: FieldedStratagemRule,
  moment: BattleMoment,
  queued: boolean,
) {
  const uses = player.uses.filter(({ fromRule }) => fromRule?.armyId === armyId)
  // The holder keeps its allowance when it joins a unit. Each half from a setup split has its own battle key.
  // A corrected list starts a new set of unit keys; the army's allowance still follows its seat.
  const holderUses = uses.filter(({ seq, fromRule }) => seq > (rosterSeq ?? 0) && fromRule?.unitKey === unitKey)
  // Older devices could queue uses past the new limits. Keep accepting the commands they recorded against this history.
  if (
    rule.limit &&
    (!queued || rule.armyLimit || rule.sharedLimit || rule.friendly) &&
    limitReached(
      state,
      (rule.armyLimit ? uses : holderUses).filter(
        ({ fromRule, key }) =>
          fromRule?.record === rule.record &&
          fromRule.sharedLimit === rule.sharedLimit &&
          // A self-targeted rule can give one allowance across multiple Stratagems, as Predictive Guidance does.
          (rule.sharedLimit || !rule.friendly || key === rule.key),
      ),
      rule.limit,
      moment,
    )
  )
    return rule.limit
  // A rule that targets another unit records the holder alone, so only self-targeted uses identify a target here.
  if (
    !queued &&
    rule.perTarget &&
    !rule.friendly &&
    limitReached(
      state,
      holderUses.filter(({ fromRule, key }) => !fromRule?.friendly && key === rule.key),
      rule.perTarget,
      moment,
    )
  )
    return rule.perTarget
  return undefined
}

export function applyStratagemUse(
  state: BattleState,
  player: PlayerState,
  stratagem: Stratagem,
  seq: number,
  overriddenCost?: number,
  missed?: BattleMoment,
  using?: FieldedStratagemRule,
) {
  const spent = overriddenCost ?? (using ? stratagemRuleCost(stratagem, using.rule) : stratagem.cp)
  player.cp -= spent
  player.cpSpent += spent
  recordCpChange(state, player, -spent, missed)
  const moment = missed ?? { round: state.round, phase: state.phase, turn: state.activePlayerId }
  player.uses.push({
    seq,
    key: stratagem.key,
    name: stratagem.name,
    cp: spent,
    round: moment.round,
    phase: moment.phase,
    turn: moment.turn,
    ...(using && {
      fromRule: {
        armyId: using.armyId,
        record: using.rule.record,
        unitKey: using.unitKey,
        ...(using.rule.otherUses && { otherUses: using.rule.otherUses }),
        ...(using.rule.sharedLimit && { sharedLimit: true as const }),
        ...(using.rule.friendly && { friendly: true as const }),
      },
    }),
  })
}

/** The bound on a missed spend. */
function fewestCpSince(state: BattleState, player: PlayerState, moment: BattleMoment): number {
  const from = momentOrder(state, moment)
  return Object.entries(player.cpByMoment).reduce((fewest, [key, cp]) => {
    const order = Number(key)
    return order < from ? fewest : Math.min(fewest, order === from ? cp.last : cp.fewest)
  }, player.cp)
}
