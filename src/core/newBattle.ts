import type { BattleState } from './battle'
import type { BattleView } from './battleView'
import { capitalised } from './text'

export type NewBattlePlayers = { opponentId?: string; opponentIds?: string[]; allyId?: string }
export type CreateBattleInput = NewBattlePlayers & {
  limit?: number | null
  missionPackId: string | null
  casual?: boolean
  manual?: boolean
  groupToken?: string
  fixture?: string
}

/** The prefix no account id carries, so a guest seat can never be mistaken for, or claimed by, an account. */
const GUEST_SEAT = 'guest:'

/** Scoped to its battle: the same person in two battles is two unrelated guests. */
export function guestSeatId(battleId: string, at: number) {
  return `${GUEST_SEAT}${battleId}:${at}`
}

export function isGuestSeat(playerId: string) {
  return playerId.startsWith(GUEST_SEAT)
}

/** A guest is also played by the table but stands for a real opponent. */
export function isPracticeSeat(player: { id: string; automated: boolean }) {
  return player.automated && !isGuestSeat(player.id)
}

/** Only an untouched one-on-one draft they started alone; anything further along keeps the setup the table started. */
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

/** Names the seat until it has an army. */
export function playedSeatPlace(seats: PlayedSeats, at: number, creatorSide: number) {
  const seat = seats[at]!
  if (seat.side === creatorSide) return 'ally'
  return seats.findIndex((other) => other.side === seat.side) === at ? 'opponent' : 'second opponent'
}

/** The automated account behind the seat is nobody anyone plays against, so its own name never shows. */
export function playedSeatName(seats: PlayedSeats, at: number, creatorSide: number) {
  return seats[at]!.army || capitalised(playedSeatPlace(seats, at, creatorSide))
}

/** The creator is the first of `players`. */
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
