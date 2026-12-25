export { type AwardTrigger, cardsDue, cardsDueFromTheirTurn, type DueCard, dueNow, momentsPassed } from '../core/scoring'

/**
 * Null when this turn's draw is accounted for; `asked` counts requests still in flight, without which a draw of one is
 * asked for again before the first arrives.
 */
export function nextDraw<T extends { key: string }>(
  drawnThisTurn: number,
  drawTarget: number,
  asked: ReadonlySet<string>,
  held: readonly { key: string }[],
  deck: readonly T[],
): T | null {
  const outstanding = [...asked].filter((key) => !held.some((card) => card.key === key)).length
  if (drawnThisTurn + outstanding >= drawTarget) return null
  return deck.find((card) => !asked.has(card.key) && !held.some((entry) => entry.key === card.key)) ?? null
}

/** A tactical card is done once it pays, while a fixed one scores as often as the card allows. */
export function finishesOnScore(category: 'primary' | 'secondary', mode: 'fixed' | 'tactical', scored: number) {
  return category === 'secondary' && mode === 'tactical' && scored > 0
}

export function scoredThisRound(round: { primary: number; secondary: number }, category: 'primary' | 'secondary') {
  return category === 'primary' ? round.primary : round.secondary
}

/** What the opponent's turn owed is settled before this turn's hand is dealt, since both prompts are modal. */
export function turnPrompt(owed: number, drawing: boolean): 'owed' | 'draw' | null {
  if (owed > 0) return 'owed'
  return drawing ? 'draw' : null
}

type CapRoom = { scope: 'round' | 'battle'; cap: number; room: number }

/**
 * Null when the mission states no ceiling; a tie is reported as the round, which the player can do something about next
 * round.
 */
export function capRoom(caps: { round: number | null; game: number | null }, banked: { round: number; game: number }): CapRoom | null {
  const stated: CapRoom[] = []
  if (caps.round !== null) stated.push({ scope: 'round', cap: caps.round, room: Math.max(0, caps.round - banked.round) })
  if (caps.game !== null) stated.push({ scope: 'battle', cap: caps.game, room: Math.max(0, caps.game - banked.game) })
  return stated.reduce<CapRoom | null>((tightest, entry) => (tightest && tightest.room <= entry.room ? tightest : entry), null)
}

/**
 * The allowance is shared by every card due, and a pool too small for all is spent in the order given, which is the
 * order the player reads them in.
 */
export function settleAgainstCaps<T extends { category: 'primary' | 'secondary' }>(
  claims: readonly { card: T; claimed: number; finalClaimed?: number }[],
  room: { primary: number; secondary: number },
  /**
   * A pack caps what one fixed secondary may bank all battle, clamped here because the server would refuse the whole
   * settlement.
   */
  cardRoom: (card: T) => number = () => Infinity,
  finalPrimaryRoom = Infinity,
): { card: T; claimed: number; scoring: number; finalScoring?: number }[] {
  const left = { ...room }
  return claims.map(({ card, claimed, finalClaimed = 0 }) => {
    const ordinary = Math.max(
      0,
      Math.min(claimed - finalClaimed, left[card.category], cardRoom(card), card.category === 'primary' ? finalPrimaryRoom : Infinity),
    )
    const finalScoring = card.category === 'primary' ? Math.max(0, Math.min(finalClaimed, finalPrimaryRoom - ordinary)) : 0
    const scoring = ordinary + finalScoring
    left[card.category] -= ordinary
    if (card.category === 'primary') finalPrimaryRoom -= scoring
    return { card, claimed, scoring, ...(finalClaimed ? { finalScoring } : {}) }
  })
}
