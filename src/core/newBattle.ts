import type { BattleState } from './battle'
import type { BattleView } from './battleView'
import { capitalised } from './text'

export type NewBattlePlayers = { opponentId?: string; opponentIds?: string[]; allyId?: string }
export type CreateBattleInput = NewBattlePlayers & {
  limit?: number | null
  missionPackId: string | null
  casual?: boolean
  manual?: boolean
  /** The group whose table the battle counts on, when it is started from the group between its members. */
  groupToken?: string
  /** The fixture of that group's league this battle plays. */
  fixture?: string
}

/** The prefix no account id carries, so a guest seat can never be mistaken for, or claimed by, an account. */
const GUEST_SEAT = 'guest:'

/** A guest's seat, scoped to its battle: the same person in two battles is two unrelated guests. */
export function guestSeatId(battleId: string, at: number) {
  return `${GUEST_SEAT}${battleId}:${at}`
}

export function isGuestSeat(playerId: string) {
  return playerId.startsWith(GUEST_SEAT)
}

/** A seat nobody signs in to that stands for no real opponent; a guest is also played by the table but is a real one. */
export function isPracticeSeat(player: { id: string; automated: boolean }) {
  return player.automated && !isGuestSeat(player.id)
}

/**
 * Whether the viewer can skip setup with the sample armies: a one-on-one draft they started alone, which nobody else has
 * joined and nobody has sized or chosen an army for, so seating a practice opponent and fielding both armies sets it up
 * whole. Anything further along keeps the setup the table started.
 */
export function mayQuickStartPractice(view: BattleView) {
  const { settings } = view
  return (
    view.status === 'setup' &&
    view.viewerId === view.creatorId &&
    !view.refereeing &&
    !view.referee &&
    view.sealedEventToken === null &&
    settings.playerCount === 2 &&
    !settings.teamBattle &&
    !settings.manual &&
    settings.limit === null &&
    settings.places?.[0] === 1 &&
    settings.places[1] === 1 &&
    view.players.every((player) => !player.roster && (player.isViewer || isPracticeSeat(player)))
  )
}

type PlayedSeats = readonly { side: number; army: string | null | undefined }[]

/** Where a seat its creator plays sits beside them, which names it until it has an army. */
export function playedSeatPlace(seats: PlayedSeats, at: number, creatorSide: number) {
  const seat = seats[at]!
  if (seat.side === creatorSide) return 'ally'
  return seats.findIndex((other) => other.side === seat.side) === at ? 'opponent' : 'second opponent'
}

/**
 * What a battle calls a seat its creator plays for themselves: the army it brings, or where it sits beside them
 * until it has one. The automated account behind it is nobody anyone plays against, so its own name never shows.
 */
export function playedSeatName(seats: PlayedSeats, at: number, creatorSide: number) {
  return seats[at]!.army || capitalised(playedSeatPlace(seats, at, creatorSide))
}

/** What a battle calls each seat its creator plays, the first of `players`, as the battle stands in `state`. */
export function playedSeatNames(players: readonly { id: string; automated?: boolean }[], state: Pick<BattleState, 'players'>) {
  const automated = new Set(players.filter((player) => player.automated).map((player) => player.id))
  const creatorSide = state.players.find((player) => player.id === players[0]?.id)?.side ?? 0
  const seats = state.players.map((player) => ({ side: player.side, army: player.roster?.name }))
  return new Map(
    state.players.flatMap((player, at) =>
      isPracticeSeat({ id: player.id, automated: automated.has(player.id) }) ? [[player.id, playedSeatName(seats, at, creatorSide)]] : [],
    ),
  )
}

export function newBattleSeats(input?: string | NewBattlePlayers) {
  const opponentIds = typeof input === 'string' ? [input] : (input?.opponentIds ?? (input?.opponentId ? [input.opponentId] : []))
  const allyIds = typeof input === 'object' && input.allyId ? [input.allyId] : []
  return { allyIds, opponentIds, invited: [...allyIds, ...opponentIds] }
}
