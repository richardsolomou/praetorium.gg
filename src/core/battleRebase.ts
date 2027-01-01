import type { BattleState, Command, PlayerId } from './battle'
import { sameRandomDraw } from './battleSecondaries'
import { commandArmy } from './battleSides'
import { missionsOpen } from './battleSeats'

/** Lets the service fold a stale history only for a command `rebasesOver` might accept. */
export function mayRebase(command: Command, since: readonly Command[]): boolean {
  return (
    (command.kind === 'draw-secondaries' && !command.selected) ||
    command.kind === 'attach-roster' ||
    isTick(command) ||
    onlyTicksSince(command, since)
  )
}

const isTick = (command: Command) => command.kind === 'set-setup-checked' && (command.tick !== undefined || command.missions === true)

/**
 * Both players tick units off while they deploy, and nothing else reads a tick, so it makes no other choice stale; an undo would take
 * back one its sender never saw.
 */
const onlyTicksSince = (command: Command, since: readonly Command[]) => command.kind !== 'undo' && since.length > 0 && since.every(isTick)

/** Only a command whose meaning can be pinned to a few unchanged facts may be appended at the newer sequence; every other stays stale. */
export function rebasesOver(
  before: BattleState,
  after: BattleState,
  by: PlayerId,
  command: Command,
  since: readonly Command[] = [],
): boolean {
  if (onlyTicksSince(command, since)) return true
  if (isTick(command)) return sameLists(before, after)
  if (command.kind === 'draw-secondaries') return sameRandomDraw(before, after, by, command)
  if (command.kind === 'attach-roster')
    return missionsOpen(before) ? sameEmptySeat(before, after, by, command) : sameRosterSeat(before, after, by, command)
  return false
}

/** A tick stands for the lists it was made for; a seat whose list was taken away keeps the sequence it came at. */
function sameLists(before: BattleState, after: BattleState): boolean {
  const lists = ({ players }: BattleState) => JSON.stringify(players.map((player) => [player.id, player.roster ? player.rosterSeq : null]))
  return after.status === 'setup' && lists(before) === lists(after)
}

/**
 * Setup only: the attach reads its seat, its side's Force Disposition and Warlord, the settings and every seat's list, and clears the
 * first turn and battlefield, so a write to any of those is a real conflict; seats themselves come from the seat rows, outside the
 * sequence.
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
        state.firstPlayerId,
        state.deploymentId,
      ])
    )
  }
  const chosen = facts(before)
  return chosen !== undefined && chosen === facts(after)
}

/**
 * For a seat without an army in play: nothing recorded since can name its units, so only who has which list, the settings and each side's
 * Force Disposition and Warlord matter.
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
