import type { BattleState, Command, PlayerId } from './battle'
import { sameRandomDraw } from './battleSecondaries'
import { commandArmy } from './battleSides'

/** Whether `rebasesOver` could accept this command at all, so the service folds a stale history only for one that might. */
export function mayRebase(command: Command): boolean {
  return (
    (command.kind === 'draw-secondaries' && !command.selected) ||
    command.kind === 'attach-roster' ||
    (command.kind === 'use-army-choice' && command.unitKey === undefined)
  )
}

/**
 * Whether a command worked out against `before` means the same against `after`, so the service may append it at the newer
 * sequence instead of answering stale. Only commands whose meaning can be pinned to a few facts qualify; every other
 * command, and any change to those facts, stays stale.
 */
export function rebasesOver(before: BattleState, after: BattleState, by: PlayerId, command: Command): boolean {
  if (command.kind === 'draw-secondaries') return sameRandomDraw(before, after, by, command)
  if (command.kind === 'attach-roster') return sameRosterSeat(before, after, by, command)
  if (command.kind === 'use-army-choice') return sameArmyPicks(before, after, by, command)
  return false
}

/**
 * An army pick lands as pressed while the other seat records anything else, so the steps of a correction that swaps two
 * picks, sent one after another, aren't cut short by the opponent's write between them. The pick reads the moment, its
 * army's list and its army's uses, so a write to any of those since is a real conflict. A unit's pick reads its unit,
 * which the other side can change, so it never rebases.
 */
function sameArmyPicks(before: BattleState, after: BattleState, by: PlayerId, command: Command): boolean {
  if (before.status !== 'playing' || (command.kind === 'use-army-choice' && command.unitKey !== undefined)) return false
  const facts = (state: BattleState) => {
    const army = commandArmy(state, by, command)
    return (
      army &&
      JSON.stringify([
        army.id,
        army.rosterSeq,
        army.choiceUses,
        state.status,
        state.round,
        state.phase,
        state.activePlayerId,
        state.firstPlayerId,
      ])
    )
  }
  const pressed = facts(before)
  return pressed !== undefined && pressed === facts(after)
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
