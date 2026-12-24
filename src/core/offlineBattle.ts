import { reduceBattle, commandArmy, undrawnSecondaries, validate, type Command, type LoggedCommand } from './battle'
import { rosterWithoutUnitNotes } from './unitNotes'
import { canonicalJson } from './text'

type Players = { id: string; name: string; side: number; automated: boolean }[]

/** The seats spread into the arguments the battle fold, clock and timeline take. */
export function battleFoldArgs(seats: readonly { id: string; side: number; automated: boolean }[], log: readonly LoggedCommand[]) {
  return [
    seats.map((seat) => seat.id),
    log,
    seats.map((seat) => seat.side),
    seats.filter((seat) => seat.automated).map((seat) => seat.id),
  ] as const
}

/** The log as `viewerId` may read it: only their own alerts and unit notes. `state` is its fold, where the caller has it. */
export function visibleBattleLog(
  players: Players,
  log: readonly LoggedCommand[],
  viewerId: string,
  state = localBattleState(players, log),
): LoggedCommand[] {
  return log.map((entry) => {
    if (entry.command.kind !== 'attach-roster') return entry
    // What the simulator froze of an army stays on the server, which answers it through the battle read.
    const { frozenCombat: _combat, ...roster } = entry.command.roster
    if (commandArmy(state, entry.by, entry.command)?.id === viewerId) return { ...entry, command: { ...entry.command, roster } }
    const command = structuredClone({ ...entry.command, roster })
    delete command.roster.reminders
    delete command.roster.remindersEnabled
    command.roster = rosterWithoutUnitNotes(command.roster)
    return { ...entry, command }
  })
}

/**
 * Whether a device's copy of a command is the one the log holds (`submitBattle`). A list the service fields carries what it
 * froze from its own reads, which the device's queued copy of a connected attach never has: the simulator's freeze, the
 * pick limits (a bundle from before them freezes none), the units a transport splits (likewise) and the player's alerts as the service holds them. Each side also fields the list's waivers and notes from its own copy of the
 * saved list, and a referee's copy drops the notes on one side only, so those never count either. A lost attach answer
 * then replays as the command it landed as, and the device takes the service's list, as the answer would have given it,
 * while a list whose units, picks or points changed still differs. Freezing the replay again instead would read today's
 * catalogue and alerts, which can drift from what the stored command froze.
 */
export function sameLoggedCommand(logged: Command, replayed: Command) {
  return canonicalJson(withoutServiceFreeze(logged)) === canonicalJson(withoutServiceFreeze(replayed))
}

function withoutServiceFreeze(command: Command) {
  if (command.kind !== 'attach-roster') return command
  const { frozenCombat: _combat, reminders: _reminders, remindersEnabled: _enabled, ...roster } = rosterWithoutUnitNotes(command.roster)
  if (!roster.built) return { ...command, roster }
  const { waivedRules: _waived, choiceLimits: _limits, ...built } = roster.built
  const units = built.units.map(({ splitsUnit: _splits, ...unit }) => unit)
  return { ...command, roster: { ...roster, built: { ...built, units } } }
}

export function localBattleState(players: Players, log: readonly LoggedCommand[]) {
  return reduceBattle(...battleFoldArgs(players, log))
}

export function resolveLocalDraw(
  players: Players,
  log: readonly LoggedCommand[],
  viewerId: string,
  command: Command,
  randomIndex: (limit: number) => number,
): Command {
  if (command.kind !== 'draw-secondary' && command.kind !== 'draw-secondaries' && command.kind !== 'use-new-orders') return command
  if (command.kind === 'draw-secondaries' && command.selected) return command
  const state = localBattleState(players, log)
  const player = commandArmy(state, viewerId, command)
  if (!player?.secondaryDeck)
    throw new Error('This player’s private deck is unavailable on this device. Reconnect or continue on their device.')
  const available = undrawnSecondaries(player)
  if (!available.length) return command
  if (command.kind === 'draw-secondary' || command.kind === 'use-new-orders')
    return { ...command, secondary: available[randomIndex(available.length)]! }
  const secondaries = command.secondaries.slice(0, available.length).map(() => available.splice(randomIndex(available.length), 1)[0]!)
  return { ...command, secondaries }
}

export function appendLocalCommand(
  players: Players,
  log: readonly LoggedCommand[],
  viewerId: string,
  command: Command,
  at: number,
): LoggedCommand[] {
  const state = localBattleState(players, log)
  const refusal = validate(state, viewerId, command)
  if (refusal) throw new Error(refusal)
  return [...log, { seq: state.seq + 1, by: viewerId, command, at: Math.max(at, log.at(-1)?.at ?? 0) }]
}
