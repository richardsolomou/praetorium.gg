import type { BattleSettings, PlayerId } from './battle'

export const PLAYERS_PER_BATTLE = 2
const TEAM_BATTLE_PLAYERS = 3

/** The one place capacity is decided, so the interface and the refusal of a third player can't disagree. */
export function battleCapacity(settings: { teamBattle?: boolean; playerCount?: 2 | 3 | 4; places?: readonly number[] }) {
  if (settings.places) return (settings.places[0]! + settings.places[1]!) as 2 | 3 | 4
  return settings.playerCount ?? (settings.teamBattle ? TEAM_BATTLE_PLAYERS : PLAYERS_PER_BATTLE)
}

/** By side; a battle whose seats were all filled at creation has none. */
export function openPlaces(state: { settings: Pick<BattleSettings, 'places'>; players: readonly { side: number }[] }): [number, number] {
  const places = state.settings.places
  if (!places) return [0, 0]
  return [0, 1].map((side) => Math.max(0, places[side]! - state.players.filter((player) => player.side === side).length)) as [
    number,
    number,
  ]
}

/** A place is open or an army is missing. */
export function stillFilling(state: {
  status: string
  settings: Pick<BattleSettings, 'places'>
  players: readonly { side: number; roster: unknown }[]
}) {
  return state.status === 'setup' && (openPlaces(state).some(Boolean) || state.players.some((player) => !player.roster))
}

/** Scored by hand until its armies and missions are in, so its setup still takes answers. */
export const missionsOpen = (state: { status: string; settings: Pick<BattleSettings, 'missionsLater'> }) =>
  state.status === 'playing' && state.settings.missionsLater === true

export const setupOpen = (state: { status: string; settings: Pick<BattleSettings, 'missionsLater'> }) =>
  state.status === 'setup' || missionsOpen(state)

type Seating = { refereeId: PlayerId | null; players: readonly { id: PlayerId; side: number }[] }

/** The battle's opener, whose commands name the army they act for, so the fold needs no new actor. */
export function refereeSeat(state: Seating, userId: PlayerId): PlayerId | null {
  if (state.refereeId !== userId || state.players.some((player) => player.id === userId)) return null
  return state.players.find((player) => player.side === 0)?.id ?? null
}

/** Their own seat, the opener's for its referee, or nobody. */
export function actingSeat(state: Seating, userId: PlayerId): PlayerId | null {
  return state.players.some((player) => player.id === userId) ? userId : refereeSeat(state, userId)
}
