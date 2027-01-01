import { refuse, sameSide } from './battlePrimitives'
import { type Phase, type StratagemWindow, type TurnScope, stratagemTimingRefusal } from './battlePhases'
import { momentOrder } from './battleMoments'
import type { BattleMoment, Refusal, PlayerState, BattleState } from './battle'
import { recordCpChange } from './battleCp'
import type { CombatTarget } from './combatRules'

/** Which way a Stratagem moves units between the table and Strategic Reserves. */
export type ReservesMove = 'to-reserves' | 'from-reserves'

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

export const stratagemRoundAllowed = (stratagem: Pick<Stratagem, 'excludedRounds'>, round: number) =>
  !stratagem.excludedRounds?.includes(round)

/** `turn` and `phase` reset as play moves on. */
function limitReached(state: BattleState, player: PlayerState, stratagem: Stratagem, moment: BattleMoment): boolean {
  if (stratagem.limit === 'unlimited') return false
  // The rule and the card it replaced are one New Orders, whichever key a use was recorded under.
  const uses = player.uses.filter((use) => use.key === stratagem.key || (isNewOrders(stratagem) && isNewOrders(use)))
  if (stratagem.limit === 'battle') return uses.length > 0
  if (stratagem.limit === 'battle-round') return uses.some((use) => use.round === moment.round)
  const thatTurn = uses.filter((use) => use.round === moment.round && sameSide(state, use.turn, moment.turn))
  return stratagem.limit === 'turn' ? thatTurn.length > 0 : thatTurn.some((use) => use.phase === moment.phase)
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

export function stratagemRefusal(
  state: BattleState,
  player: PlayerState,
  stratagem: Stratagem,
  overriddenCost?: number,
  missed?: BattleMoment,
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
  const cost = overriddenCost ?? stratagem.cp
  if (!Number.isInteger(cost) || cost < 0 || cost > STRATAGEM_CP_MAX) return refuse('invalid-amount', 'that is not a possible cost')
  if (player.cp < cost) return refuse('not-enough-cp', 'not enough command points')
  if (missed && fewestCpSince(state, player, missed) < cost)
    return refuse('not-enough-cp', 'that would leave too few command points at a later moment')
  if (limitReached(state, player, stratagem, moment))
    return refuse(
      'stratagem-limit',
      `${stratagem.name} has been used ${stratagem.limit === 'battle' ? 'this' : when} ${stratagem.limit.replace('-', ' ')}`,
    )
  return null
}

export function applyStratagemUse(
  state: BattleState,
  player: PlayerState,
  stratagem: Stratagem,
  seq: number,
  overriddenCost?: number,
  missed?: BattleMoment,
) {
  const spent = overriddenCost ?? stratagem.cp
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
