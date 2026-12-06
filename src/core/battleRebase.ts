import type { BattleState, Command, PlayerId } from './battle'
import { sameRandomDraw } from './battleSecondaries'
import { commandArmy } from './battleSides'

/**
 * Whether a command worked out against `before` means the same against `after`, so the service may append it at the newer
 * sequence instead of answering stale. Only commands whose meaning can be pinned to a few facts qualify; every other
 * command, and any change to those facts, stays stale.
 */
export function rebasesOver(before: BattleState, after: BattleState, by: PlayerId, command: Command): boolean {
  if (command.kind === 'draw-secondaries') return sameRandomDraw(before, after, by, command)
  if (command.kind === 'attach-roster') return sameRosterSeat(before, after, by, command)
  return false
}

/**
 * A roster chosen while the other seat ticked its own setup still lands as chosen. The attach reads its seat, the
 * settings and who sits where, and clears the first turn and the battlefield, so a write to any of those since is a
 * real conflict: the player chose without seeing it, or the attach would silently undo it.
 */
function sameRosterSeat(before: BattleState, after: BattleState, by: PlayerId, command: Command): boolean {
  const facts = (state: BattleState) => {
    const seat = commandArmy(state, by, command)
    return (
      seat &&
      JSON.stringify([
        seat,
        state.status,
        state.settings,
        state.players.map((player) => [player.id, player.side]),
        state.sealedEventToken,
        state.refereeId,
        state.groupId,
        state.firstPlayerId,
        state.deploymentId,
      ])
    )
  }
  const chosen = facts(before)
  return chosen !== undefined && chosen === facts(after)
}
