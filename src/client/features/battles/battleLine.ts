import type { Battle } from './battle'
import { readerSides } from './BattleCard'
import { sideWon } from '../../battleStage'
import { formatList } from '../../text'

/**
 * One battle said in a line, as "You beat Sam 82–61"; `versus` names who the line already belongs to, who is then left out. One
 * nobody has touched for long is not `current`, so it isn't said to be going on now.
 */
export function battleLine(battle: Battle, viewerId?: string, versus?: string, current = true) {
  const [ours, theirs] = readerSides(battle, viewerId)
  const names = (side: typeof ours) =>
    formatList((side?.seats ?? []).map(({ player }) => (viewerId && player.id === viewerId ? 'You' : player.name))) || 'Open seat'
  const reader = Boolean(ours?.seats.some(({ player }) => player.id === viewerId))
  const alone = reader && ours!.seats.length === 1 && theirs?.seats.length === 1 && theirs.seats[0]!.player.id === versus
  if (battle.status === 'setup')
    return alone ? (current ? 'Setting up a battle' : 'A battle never started') : `${names(ours)} vs ${names(theirs)}, setting up`
  const score = `${ours?.score ?? 0}–${theirs?.score ?? 0}`
  if (battle.status === 'playing')
    return alone ? `${current ? 'Playing now' : 'Not finished'}, ${score}` : `${names(ours)} vs ${names(theirs)}, ${score}`
  const won = ours && sideWon(battle, ours.index)
  const lost = theirs && sideWon(battle, theirs.index)
  if (alone) return `${won ? 'You won' : lost ? 'You lost' : 'You drew'} ${score}`
  if (!won && !lost) return `${names(ours)} drew with ${names(theirs)} ${score}`
  return won || reader
    ? `${names(ours)} ${won ? 'beat' : 'lost to'} ${names(theirs)} ${score}`
    : `${names(theirs)} beat ${names(ours)} ${theirs?.score ?? 0}–${ours?.score ?? 0}`
}
