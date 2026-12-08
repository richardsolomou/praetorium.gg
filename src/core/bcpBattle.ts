import { z } from 'zod'
import { applyEntry, type Command, emptyBattle, importedCommandRefusal, isGameSize, type PlayerId, type Roster } from './battle'

/** Best Coast Pairings' id for Warhammer 40,000, the one game system an import reads. */
export const BCP_40K = 'WGMSzfKFYA'
/** What an opponent who has not linked their account sits as; their real name never comes across. */
export const BCP_GUEST_NAME = 'BCP opponent'

const BCP_ID = /^[A-Za-z0-9_-]{1,64}$/
const BCP_HOSTS = new Set(['www.bestcoastpairings.com', 'bestcoastpairings.com'])

/** The BCP user id a profile link names, as `https://www.bestcoastpairings.com/user/<id>`; null for anything else. */
export function parseBcpProfileUrl(input: string): string | null {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || !BCP_HOSTS.has(url.hostname.toLowerCase()) || url.port || url.username || url.password) return null
  const [, section, id, ...rest] = url.pathname.replace(/\/$/, '').split('/')
  return section === 'user' && id && !rest.length && BCP_ID.test(id) ? id : null
}

const text = z.string().max(500)
const bcpId = z.string().regex(BCP_ID)
const seat = z.object({ id: text, faction: text.nullish(), user: z.object({ id: bcpId }).nullish() })
const game = z.object({ points: z.number().nullish() })

/** The part of a BCP event an import reads. */
export const bcpEventSchema = z.object({
  id: bcpId,
  name: text.nullish(),
  eventDate: text.nullish(),
  pointsValue: z.number().nullish(),
  numberOfRounds: z.number().int().nullish(),
  gameSystemId: text.nullish(),
  doublesEvent: z.boolean().nullish(),
  teamEvent: z.boolean().nullish(),
})

/** One table of one round of a BCP event; each side's `user` is the account its player signed in with. */
export const bcpPairingSchema = z.object({
  id: bcpId,
  round: z.number().int(),
  isDone: z.boolean().nullish(),
  updated_at: text.nullish(),
  player1: seat.nullish(),
  player2: seat.nullish(),
  player1Game: game.nullish(),
  player2Game: game.nullish(),
})

export const bcpBattleSchema = z.object({ event: bcpEventSchema, pairing: bcpPairingSchema })

export type BcpEvent = z.infer<typeof bcpEventSchema>
export type BcpPairing = z.infer<typeof bcpPairingSchema>

/** Whether an event's games can come across: a 40k event of one player a side, with rounds. */
export const bcpEventImportable = (event: BcpEvent) =>
  event.gameSystemId === BCP_40K && !event.doublesEvent && !event.teamEvent && (event.numberOfRounds ?? 0) >= 1

/** The event's points limit when it is a battle size this app plays; never one made up for it. */
export const bcpLimit = (event: BcpEvent) =>
  typeof event.pointsValue === 'number' && isGameSize(event.pointsValue) ? event.pointsValue : null

/** The importer's side of a table and the opponent's, when the importer sat at it. */
function sidesOf(pairing: BcpPairing, bcpUserId: string) {
  const first = pairing.player1?.user?.id === bcpUserId
  if (!first && pairing.player2?.user?.id !== bcpUserId) return null
  return first
    ? { own: pairing.player1!, opponent: pairing.player2, ownGame: pairing.player1Game, opponentGame: pairing.player2Game }
    : { own: pairing.player2!, opponent: pairing.player1, ownGame: pairing.player2Game, opponentGame: pairing.player1Game }
}

/** The faction BCP names for each side, for building the armies before the import. */
export function bcpFactions(pairing: BcpPairing, bcpUserId: string) {
  const sides = sidesOf(pairing, bcpUserId)
  return { own: sides?.own.faction ?? null, opponent: sides?.opponent?.faction ?? null }
}

/** A score `report-result` takes. */
const reportable = (points: number | null | undefined): points is number =>
  typeof points === 'number' && Number.isInteger(points) && points >= 0 && points <= 999

type BcpImport = {
  sourceId: string
  createdAt: number
  /** The opponent's BCP user id, which the guest seat stands for. */
  opponentId: string
  guestName: string
  commands: Command[]
}

/**
 * A finished BCP table as a manually tracked battle that reports the final scores: BCP records
 * each side's faction and points, and no list, mission, round or command point to replay.
 */
export function bcpPairingImport(
  event: BcpEvent,
  pairing: BcpPairing,
  seats: { bcpUserId: string; userId: PlayerId; guestId: PlayerId },
  armies: { own: Roster; opponent: Roster },
): BcpImport | 'skipped' | 'unfinished' | 'not-a-player' {
  if (!bcpEventImportable(event)) return 'skipped'
  if (!pairing.isDone) return 'unfinished'
  const sides = sidesOf(pairing, seats.bcpUserId)
  if (!sides) return 'not-a-player'
  const opponentId = sides.opponent?.user?.id
  if (!opponentId || opponentId === seats.bcpUserId) return 'skipped'
  const mine = sides.ownGame?.points
  const theirs = sides.opponentGame?.points
  if (!reportable(mine) || !reportable(theirs)) return 'skipped'
  const updated = Date.parse(pairing.updated_at ?? '')
  const createdAt = Number.isFinite(updated) ? updated : Date.parse(event.eventDate ?? '')
  if (!Number.isFinite(createdAt)) return 'skipped'

  const commands: Command[] = [
    {
      kind: 'configure-battle',
      limit: bcpLimit(event),
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: false,
      playerCount: 2,
      clockLimitMinutes: null,
      manual: true,
    },
    { kind: 'attach-roster', roster: armies.own },
    { kind: 'attach-roster', roster: armies.opponent, playerId: seats.guestId },
    // Keyed by this app's seats, which a claimed seat renames; BCP's ids stay with the import record.
    { kind: 'report-result', vp: { [seats.userId]: mine, [seats.guestId]: theirs } },
  ]
  const state = emptyBattle([seats.userId, seats.guestId], [0, 1])
  for (const [at, command] of commands.entries()) {
    if (importedCommandRefusal(state, seats.userId, command)) return 'skipped'
    state.seq = at + 1
    applyEntry(state, { seq: at + 1, by: seats.userId, at: createdAt, command })
  }
  if (state.status !== 'finished') return 'skipped'
  return { sourceId: pairing.id, createdAt, opponentId, guestName: BCP_GUEST_NAME, commands }
}
