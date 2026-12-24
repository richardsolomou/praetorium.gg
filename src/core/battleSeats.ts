import type { BattleSettings, PlayerId } from './battle'

export const PLAYERS_PER_BATTLE = 2
const TEAM_BATTLE_PLAYERS = 3

/**
 * How many players a battle seats.
 *
 * Its own settings decide it, and only here, so a third player following the link
 * is refused by the same rule the interface reads rather than by a separate one
 * that could come to disagree.
 */
export function battleCapacity(settings: { teamBattle?: boolean; playerCount?: 2 | 3 | 4; places?: readonly number[] }) {
  if (settings.places) return (settings.places[0]! + settings.places[1]!) as 2 | 3 | 4
  return settings.playerCount ?? (settings.teamBattle ? TEAM_BATTLE_PLAYERS : PLAYERS_PER_BATTLE)
}

/**
 * The places on each side nobody has joined yet, by side.
 *
 * Only a battle that counts its places has any: one whose seats were all filled at creation is full by definition.
 */
export function openPlaces(state: { settings: Pick<BattleSettings, 'places'>; players: readonly { side: number }[] }): [number, number] {
  const places = state.settings.places
  if (!places) return [0, 0]
  return [0, 1].map((side) => Math.max(0, places[side]! - state.players.filter((player) => player.side === side).length)) as [
    number,
    number,
  ]
}

/** A battle still being put together: a place is open or an army is missing. Only setup has drafts. */
export function stillFilling(state: {
  status: string
  settings: Pick<BattleSettings, 'places'>
  players: readonly { side: number; roster: unknown }[]
}) {
  return state.status === 'setup' && (openPlaces(state).some(Boolean) || state.players.some((player) => !player.roster))
}

/** A battle under way that is scored by hand until its armies and missions are in, so its setup still takes answers. */
export const missionsOpen = (state: { status: string; settings: Pick<BattleSettings, 'missionsLater'> }) =>
  state.status === 'playing' && state.settings.missionsLater === true

/** Whether the table can still answer setup: before the battle begins, or while it is scored by hand until its missions are in. */
export const setupOpen = (state: { status: string; settings: Pick<BattleSettings, 'missionsLater'> }) =>
  state.status === 'setup' || missionsOpen(state)

type Seating = { refereeId: PlayerId | null; players: readonly { id: PlayerId; side: number }[] }

/**
 * The seat a battle's referee acts from: the first player on the first side, who opened it. Their commands are logged
 * as that seat's, naming the army they act for as any seat acting for another does, so the fold needs no new actor.
 */
export function refereeSeat(state: Seating, userId: PlayerId): PlayerId | null {
  if (state.refereeId !== userId || state.players.some((player) => player.id === userId)) return null
  return state.players.find((player) => player.side === 0)?.id ?? null
}

/** Who a battle records `userId`'s commands as: their own seat, the opener's seat for its referee, or nobody. */
export function actingSeat(state: Seating, userId: PlayerId): PlayerId | null {
  return state.players.some((player) => player.id === userId) ? userId : refereeSeat(state, userId)
}
