import type { BattleState, Command, PlayerId } from './battle'
import { sameRandomDraw } from './battleSecondaries'
import { commandArmy } from './battleSides'
import { missionsOpen } from './battleSeats'

/** Whether `rebasesOver` could accept this command at all, so the service folds a stale history only for one that might. */
export function mayRebase(command: Command): boolean {
  return (command.kind === 'draw-secondaries' && !command.selected) || command.kind === 'attach-roster'
}

/**
 * Whether a command worked out against `before` means the same against `after`, so the service may append it at the newer
 * sequence instead of answering stale. Only commands whose meaning can be pinned to a few facts qualify; every other
 * command, and any change to those facts, stays stale.
 */
export function rebasesOver(before: BattleState, after: BattleState, by: PlayerId, command: Command): boolean {
  if (command.kind === 'draw-secondaries') return sameRandomDraw(before, after, by, command)
  if (command.kind === 'attach-roster')
    return missionsOpen(before) ? sameEmptySeat(before, after, by, command) : sameRosterSeat(before, after, by, command)
  return false
}

/**
 * A roster chosen during setup while the other seat ticked its own checklist still lands as chosen. The attach reads its
 * seat, its side's Force Disposition and Warlord, the settings and every seat's list (a list is chosen against the other
 * side's, and a battle sized by its rosters takes its size from all of them), and clears the first turn and the
 * battlefield, so a write to any of those since is a real conflict: the player chose without seeing it, or the attach
 * would silently undo it. Who sits where comes from the seat rows, not the log, so the sequence never covered it.
 * A list corrected mid-battle meets units and targets the other side keeps changing, so it never rebases.
 */
function sameRosterSeat(before: BattleState, after: BattleState, by: PlayerId, command: Command): boolean {
  if (before.status !== 'setup') return false
  const facts = (state: BattleState) => {
    const seat = commandArmy(state, by, command)
    return (
      seat &&
      JSON.stringify([
        seat,
        state.status,
        state.settings,
        state.players.map((player) => [player.id, player.roster ? player.rosterSeq : null]),
        state.sideDispositions[seat.side] ?? null,
        state.sideWarlords[seat.side] ?? null,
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

/**
 * An army brought into a battle already played, to a seat that has none, still lands as chosen while the other side scores
 * or moves the phase on: nothing recorded since can name its units. It reads who has which list, the settings and each side's
 * Force Disposition and Warlord, so a change to any of those stays stale.
 */
function sameEmptySeat(before: BattleState, after: BattleState, by: PlayerId, command: Command): boolean {
  const facts = (state: BattleState) => {
    const seat = commandArmy(state, by, command)
    return (
      seat &&
      !seat.roster &&
      missionsOpen(state) &&
      JSON.stringify([
        seat.id,
        state.settings,
        state.players.map((player) => [player.id, player.roster ? player.rosterSeq : null]),
        state.sideDispositions,
        state.sideWarlords,
      ])
    )
  }
  const chosen = facts(before)
  return Boolean(chosen) && chosen === facts(after)
}
