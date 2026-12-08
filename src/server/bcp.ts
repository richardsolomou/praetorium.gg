import { createHash } from 'node:crypto'
import { z } from 'zod'
import { type BcpEvent, bcpEventImportable, bcpEventSchema } from '../core/bcpBattle'
import { PROFILE_NAME_MAX_LENGTH } from '../core/profileName'
import { fetchWithRetry } from './fetch'

/** BCP publishes no API; this is the one its own web app reads, which answers public events without signing in. */
const ENDPOINT = 'https://newprod-api.bestcoastpairings.com/v1'
const HEADERS = { 'client-id': 'web-app', env: 'bcp' }
const PAGE = 50
/** What one import may ask BCP for, retries included, so a long history ends the run with the newest events in rather than holding the server. */
const MAX_REQUESTS = 60
const MAX_MS = 25_000

const UNEXPECTED = () => new Response('Best Coast Pairings did not answer as expected. Try again later.', { status: 502 })

/** What is left of one import's allowance of BCP requests and time. */
export type BcpBudget = { readonly signal: AbortSignal; readonly deadline: AbortSignal; requests: number }

/** Thrown once a run has spent its requests or its time. */
class BudgetSpent extends Error {}

/**
 * One import's allowance: `MAX_REQUESTS` attempts in all and one deadline `ms` away, which also
 * ends any request, body read or wait between retries still running. `signal` stops it sooner.
 */
export function bcpBudget(signal?: AbortSignal, ms = MAX_MS): BcpBudget {
  const deadline = AbortSignal.timeout(ms)
  return { signal: signal ? AbortSignal.any([signal, deadline]) : deadline, deadline, requests: 0 }
}

async function get<T extends z.ZodType>(path: string, schema: T, budget: BcpBudget): Promise<z.infer<T> | null> {
  try {
    const response = await fetchWithRetry(
      `${ENDPOINT}${path}`,
      { headers: HEADERS, signal: budget.signal },
      {
        beforeAttempt: () => {
          if (budget.requests >= MAX_REQUESTS) throw new BudgetSpent()
          budget.requests++
        },
      },
    )
    if (response.status === 404) return null
    if (!response.ok) throw UNEXPECTED()
    const body: unknown = await response.json().catch((error: unknown) => {
      // A body cut off by the deadline is the deadline's, not an answer BCP got wrong.
      if (budget.signal.aborted) throw error
      return null
    })
    const data = schema.safeParse(body)
    if (!data.success) throw UNEXPECTED()
    return data.data
  } catch (error) {
    // The run's own deadline, rather than whoever called it, cut this request short.
    throw budget.deadline.aborted && budget.signal.reason === budget.deadline.reason ? new BudgetSpent() : error
  }
}

const user = z.object({
  id: z.string(),
  bio: z.string().nullish(),
  nickname: z.string().nullish(),
  firstName: z.string().nullish(),
  lastName: z.string().nullish(),
})
export type BcpUser = z.infer<typeof user>

/** A BCP user by id; null when BCP has none. */
export async function bcpUser(bcpUserId: string, budget = bcpBudget()) {
  try {
    return await get(`/users/${encodeURIComponent(bcpUserId)}`, user, budget)
  } catch (error) {
    if (error instanceof BudgetSpent) throw new Response('Best Coast Pairings is taking too long. Try again shortly.', { status: 503 })
    throw error
  }
}

/** The name a linked BCP account shows under: its nickname, else its name, else its id. */
export const bcpAccountLabel = (account: BcpUser) =>
  (account.nickname?.trim() || [account.firstName, account.lastName].filter(Boolean).join(' ').trim() || account.id).slice(
    0,
    PROFILE_NAME_MAX_LENGTH,
  )

const players = z.object({ data: z.array(z.object({ eventId: z.string() })), nextKey: z.string().nullish() })
/** Read loosely, so a table BCP records oddly still comes across to be counted as left out. */
const sideUser = z.looseObject({ user: z.looseObject({ id: z.string() }).nullish() }).nullish()
const pairings = z.object({ active: z.array(z.looseObject({ player1: sideUser, player2: sideUser })) })

/**
 * The tables a BCP user sat at in 40k events of one player a side, newest event first, left
 * unparsed past who sat there so one unreadable table skips only itself. `truncated` says the
 * run spent its budget before reading every event, and keeps what it read until then.
 */
export async function bcpBattles(bcpUserId: string, budget = bcpBudget()) {
  let truncated = false
  const read = async <T extends z.ZodType>(path: string, schema: T) => {
    try {
      return await get(path, schema, budget)
    } catch (error) {
      if (!(error instanceof BudgetSpent)) throw error
      truncated = true
      return undefined
    }
  }

  const eventIds: string[] = []
  const seenCursors = new Set<string>()
  for (let cursor: string | null | undefined; ;) {
    const query = new URLSearchParams({ userId: bcpUserId, limit: String(PAGE), ...(cursor ? { nextKey: cursor } : {}) })
    const page = await read(`/players?${query}`, players)
    if (!page) break
    eventIds.push(...page.data.map((entry) => entry.eventId))
    cursor = page.nextKey
    // A cursor BCP hands back twice would page forever.
    if (!cursor || seenCursors.has(cursor)) break
    seenCursors.add(cursor)
  }

  // BCP lists a player's events oldest first; the newest come in first should the budget run out.
  const battles: { event: BcpEvent; pairing: unknown }[] = []
  for (const eventId of [...new Set(eventIds)].toReversed()) {
    if (truncated) break
    const raw = await read(`/events/${encodeURIComponent(eventId)}`, z.unknown())
    if (raw === undefined) break
    const event = bcpEventSchema.safeParse(raw)
    if (!event.success || !bcpEventImportable(event.data)) continue
    for (let round = 1; round <= event.data.numberOfRounds!; round++) {
      const query = new URLSearchParams({ eventId: event.data.id, round: String(round), pairingType: 'Pairing' })
      const tables = await read(`/events/${encodeURIComponent(event.data.id)}/pairings?${query}`, pairings)
      if (tables === undefined) break
      for (const pairing of tables?.active ?? [])
        if (pairing.player1?.user?.id === bcpUserId || pairing.player2?.user?.id === bcpUserId) battles.push({ event: event.data, pairing })
    }
  }
  return { battles, truncated }
}

/**
 * The code a player puts in their BCP profile bio to show the account is theirs.
 *
 * It is bound to the Praetorium account and the BCP user id, so a code shown to one
 * player proves nothing about anyone else's games.
 */
export function bcpCode(userId: string, bcpUserId: string) {
  return `praetorium-${createHash('sha256').update(`${userId}:${bcpUserId}`).digest('hex').slice(0, 10)}`
}
