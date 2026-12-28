import type { BattleOutcome } from '../../../core/standings'
import type { Battle } from './battle'
import { readerSides } from './BattleCard'
import { sideWon } from '../../battleStage'
import { formatList } from '../../text'

export type BattleLine = {
  /** "You beat Sam", or null where `versus` is the reader's only opponent and the result says it all. */
  text: string | null
  /** The reader's side first, else the winner's. */
  score: string | null
  /** The reader's own result. */
  outcome: BattleOutcome | null
}

/**
 * One battle said in a line and a score; `versus` names who the line already belongs to, who is then left out. One nobody has
 * touched for long is not `current`, so it isn't said to be going on now.
 */
export function battleLine(battle: Battle, viewerId?: string, versus?: string, current = true): BattleLine {
  const [ours, theirs] = readerSides(battle, viewerId)
  const names = (side: typeof ours) =>
    formatList((side?.seats ?? []).map(({ player }) => (viewerId && player.id === viewerId ? 'You' : player.name))) || 'Open seat'
  const reader = Boolean(ours?.seats.some(({ player }) => player.id === viewerId))
  const alone = reader && ours!.seats.length === 1 && theirs?.seats.length === 1 && theirs.seats[0]!.player.id === versus
  if (battle.status === 'setup')
    return {
      text: alone ? (current ? 'Setting up a battle' : 'A battle never started') : `${names(ours)} vs ${names(theirs)}, setting up`,
      score: null,
      outcome: null,
    }
  const score = `${ours?.score ?? 0}–${theirs?.score ?? 0}`
  if (battle.status === 'playing')
    return { text: alone ? (current ? 'Playing now' : 'Not finished') : `${names(ours)} vs ${names(theirs)}`, score, outcome: null }
  const won = ours && sideWon(battle, ours.index)
  const lost = theirs && sideWon(battle, theirs.index)
  const outcome = !reader ? null : won ? 'won' : lost ? 'lost' : 'drawn'
  if (alone) return { text: null, score, outcome }
  if (!won && !lost) return { text: `${names(ours)} drew with ${names(theirs)}`, score, outcome }
  return won || reader
    ? { text: `${names(ours)} ${won ? 'beat' : 'lost to'} ${names(theirs)}`, score, outcome }
    : { text: `${names(theirs)} beat ${names(ours)}`, score: `${theirs?.score ?? 0}–${ours?.score ?? 0}`, outcome }
}
