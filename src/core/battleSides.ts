import { sidePlayers } from './battlePrimitives'
import { setupOpen } from './battleSeats'
import { teamDisposition, teamDispositionChoices } from './teamDisposition'
import { teamWarlord, teamWarlordChoices } from './teamWarlord'
import type { PlayerId, Command, PlayerState, BattleState } from './battle'

/** Null where the side's lists name no single card and it has not said which it plays, rather than taking one ally's choice for both. */
export function sideDisposition(state: BattleState, side: number): string | null {
  const disposition = teamDisposition(
    sidePlayers(state, side).map((player) => player.roster),
    state.sideDispositions[side] ?? null,
    state.sealedEventToken !== null,
  )
  // Setup refuses to start a battle until each side has said, so this answers only for battles begun before that was asked, with what
  // they were already played on.
  if (disposition || setupOpen(state)) return disposition
  return sideCaptain(state, side).roster?.built?.disposition ?? null
}

export function sideDispositionChoices(state: BattleState, side: number): string[] {
  return teamDispositionChoices(
    sidePlayers(state, side).map((player) => player.roster),
    state.sealedEventToken !== null,
  )
}

/** Null while allies have not said which of their Warlords it is. */
export function sideWarlord(state: BattleState, side: number): PlayerId | null {
  return teamWarlord(sidePlayers(state, side), state.sideWarlords[side] ?? null)
}

export function sideWarlordChoices(state: BattleState, side: number): PlayerId[] {
  return teamWarlordChoices(sidePlayers(state, side))
}

export function sideCaptain(state: BattleState, side: number): PlayerState {
  return state.players.find((player) => player.side === side)!
}

export function namesAnotherArmy(command: Command, actor: PlayerState): boolean {
  return 'playerId' in command && Boolean(command.playerId) && command.playerId !== actor.id
}

function armyCommand(command: Command): boolean {
  return [
    'attach-roster',
    'detach-roster',
    'set-unit',
    'wound-unit',
    'damage-unit',
    'deploy-unit',
    'set-unit-formation',
    'pick-unit-grant',
    'split-unit',
    'use-starting-plan',
    'set-painted',
    // Allies on a side each keep their own army's picks.
    'use-army-choice',
  ].includes(command.kind)
}

export function commandTarget(command: Command, by: PlayerId): PlayerId {
  return 'playerId' in command && command.playerId ? command.playerId : by
}

export function commandArmy(state: BattleState, by: PlayerId, command: Command): PlayerState | undefined {
  const actor = state.players.find((candidate) => candidate.id === by)
  return actor ? targetArmy(state, actor, command) : undefined
}

/** A command without a target keeps the actor-based meaning older log entries rely on. */
export function targetArmy(state: BattleState, actor: PlayerState, command: Command): PlayerState {
  const named = 'playerId' in command && command.playerId ? command.playerId : null
  const target = (named ? state.players.find((candidate) => candidate.id === named) : undefined) ?? actor
  return armyCommand(command) ? target : sideCaptain(state, target.side)
}

/** For the score-cap check, which needs the mission pack and so lives outside core. */
export function scoringTarget(
  state: BattleState,
  by: PlayerId,
  command: Command,
):
  | (Pick<
      PlayerState,
      'side' | 'primary' | 'secondary' | 'primaryByRound' | 'secondaryByRound' | 'finalPrimary' | 'secondaryMode' | 'scored'
    > & {
      disposition: string | null
    })
  | null {
  const actor = state.players.find((candidate) => candidate.id === by)
  if (!actor) return null
  const target = targetArmy(state, actor, command)
  return {
    side: target.side,
    disposition: sideDisposition(state, target.side),
    primary: target.primary,
    secondary: target.secondary,
    primaryByRound: target.primaryByRound,
    finalPrimary: target.finalPrimary,
    secondaryByRound: target.secondaryByRound,
    secondaryMode: target.secondaryMode,
    scored: target.scored,
  }
}
