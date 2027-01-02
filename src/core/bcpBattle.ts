import { z } from 'zod'
import { applyEntry, type Command, emptyBattle, importedCommandRefusal, type PlayerId, type Roster } from './battle'
import { isGameSize } from './battleFormat'
import { reportedVp } from './commands'

/** Best Coast Pairings' id for Warhammer 40,000. */
export const BCP_40K = 'WGMSzfKFYA'
/** An unlinked opponent's real name never comes across. */
export const BCP_GUEST_NAME = 'BCP opponent'

export const BCP_ID = /^[A-Za-z0-9_-]{1,64}$/
const BCP_HOSTS = new Set(['www.bestcoastpairings.com', 'bestcoastpairings.com'])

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
export const bcpId = z.string().regex(BCP_ID)
const seat = z.object({ faction: text.nullish(), user: z.object({ id: bcpId }).nullish() })
const game = z.object({ points: z.number().nullish() })

export const bcpEventSchema = z.object({
  id: bcpId,
  // Dates are read by `validTimestamp`, so one BCP records oddly falls back to the next rather than refusing the rest.
  eventDate: z.unknown().optional(),
  pointsValue: z.number().nullish(),
  numberOfRounds: z.number().int().nullish(),
  gameSystemId: text.nullish(),
  doublesEvent: z.boolean().nullish(),
  teamEvent: z.boolean().nullish(),
})

/** One table of one round of a BCP event; each side's `user` is the account its player signed in with. */
const bcpPairingSchema = z.object({
  id: bcpId,
  isDone: z.boolean().nullish(),
  created_at: z.unknown().optional(),
  updated_at: z.unknown().optional(),
  player1: seat.nullish(),
  player2: seat.nullish(),
  player1Game: game.nullish(),
  player2Game: game.nullish(),
})

export type BcpEvent = z.infer<typeof bcpEventSchema>

export const bcpEventImportable = (event: BcpEvent) =>
  event.gameSystemId === BCP_40K && !event.doublesEvent && !event.teamEvent && (event.numberOfRounds ?? 0) >= 1

/** Never a battle size made up for the event. */
const bcpLimit = (event: BcpEvent) => (typeof event.pointsValue === 'number' && isGameSize(event.pointsValue) ? event.pointsValue : null)

const isoTimestamp = z.union([z.iso.datetime({ offset: true }), z.iso.date()])

/**
 * `Date.parse` alone reads `"0"` as 2000 and rolls 31 February into March, so format and calendar day are checked first;
 * stored times never come before 1970.
 */
function validTimestamp(raw: unknown) {
  const value = isoTimestamp.safeParse(raw)
  if (!value.success) return null
  const [year, month, day] = value.data.slice(0, 10).split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  const ms = Date.parse(value.data)
  return Number.isSafeInteger(ms) && ms >= 0 ? ms : null
}

/** A finished BCP table seen from the importer's side, with what an import keeps of it. */
export type BcpTable = {
  sourceId: string
  createdAt: number
  opponentId: string
  ownFaction: string | null
  opponentFaction: string | null
  myPoints: number
  theirPoints: number
  limit: number | null
}

/** Another pair's table is `not-a-player`; a bye or a score `report-result` cannot take is `skipped`. */
export function bcpTable(event: BcpEvent, raw: unknown, bcpUserId: string): BcpTable | 'skipped' | 'unfinished' | 'not-a-player' {
  if (!bcpEventImportable(event)) return 'skipped'
  const parsed = bcpPairingSchema.safeParse(raw)
  if (!parsed.success) return 'skipped'
  const pairing = parsed.data
  const first = pairing.player1?.user?.id === bcpUserId
  if (!first && pairing.player2?.user?.id !== bcpUserId) return 'not-a-player'
  if (!pairing.isDone) return 'unfinished'
  const [own, opponent, ownGame, opponentGame] = first
    ? [pairing.player1, pairing.player2, pairing.player1Game, pairing.player2Game]
    : [pairing.player2, pairing.player1, pairing.player2Game, pairing.player1Game]
  const opponentId = opponent?.user?.id
  if (!opponentId || opponentId === bcpUserId) return 'skipped'
  const mine = reportedVp.safeParse(ownGame?.points)
  const theirs = reportedVp.safeParse(opponentGame?.points)
  if (!mine.success || !theirs.success) return 'skipped'
  // `updated_at` moves past the day when an organiser corrects a score later.
  const createdAt = validTimestamp(pairing.created_at) ?? validTimestamp(pairing.updated_at) ?? validTimestamp(event.eventDate)
  if (createdAt === null) return 'skipped'
  return {
    sourceId: pairing.id,
    createdAt,
    opponentId,
    ownFaction: own?.faction ?? null,
    opponentFaction: opponent?.faction ?? null,
    myPoints: mine.data,
    theirPoints: theirs.data,
    limit: bcpLimit(event),
  }
}

/** BCP records only factions and points, so the battle is manually tracked with the final scores reported. */
export function bcpTableCommands(
  table: BcpTable,
  seats: { userId: PlayerId; guestId: PlayerId },
  armies: { own: Roster; opponent: Roster },
): Command[] | 'skipped' {
  const commands: Command[] = [
    {
      kind: 'configure-battle',
      limit: table.limit,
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
    // A claimed seat renames these keys, so they are this app's seats; BCP's ids stay with the import record.
    { kind: 'report-result', vp: { [seats.userId]: table.myPoints, [seats.guestId]: table.theirPoints } },
  ]
  const state = emptyBattle([seats.userId, seats.guestId], [0, 1])
  for (const [at, command] of commands.entries()) {
    if (importedCommandRefusal(state, seats.userId, command)) return 'skipped'
    state.seq = at + 1
    applyEntry(state, { seq: at + 1, by: seats.userId, at: table.createdAt, command })
  }
  return state.status === 'finished' ? commands : 'skipped'
}
