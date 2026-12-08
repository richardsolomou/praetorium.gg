import { randomBytes } from 'node:crypto'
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
/**
 * Finding a player's events stops at this many pages, or once it has spent this many requests,
 * so the rest of the allowance is left to read the events it found.
 */
const DISCOVERY_PAGES = 10
const DISCOVERY_REQUESTS = MAX_REQUESTS / 2

const UNEXPECTED = () => new Response('Best Coast Pairings did not answer as expected. Try again later.', { status: 502 })
const TOO_SLOW = () => new Response('Best Coast Pairings is taking too long. Try again shortly.', { status: 503 })

/** What is left of one import's allowance of BCP requests and time. */
export type BcpBudget = { readonly signal: AbortSignal; readonly deadline: AbortSignal; requests: number }

/** Thrown once a run has spent its requests or its time. */
class BudgetSpent extends Error {}

/**
 * One import's allowance: `MAX_REQUESTS` attempts in all and one `deadline`, which also ends any
 * request, body read or wait between retries still running. `signal` stops it sooner.
 */
export function bcpBudget(signal?: AbortSignal, deadline: AbortSignal = AbortSignal.timeout(MAX_MS)): BcpBudget {
  return { signal: signal ? AbortSignal.any([signal, deadline]) : deadline, deadline, requests: 0 }
}

/**
 * One BCP answer read through `schema`. A 404 is null only where `allowNotFound` says a missing
 * thing is an answer; anywhere else it, like any failure BCP's own, is a bad gateway. No attempt,
 * retries included, goes past the run's `maxRequests`th request.
 */
async function get<T extends z.ZodType>(
  path: string,
  schema: T,
  budget: BcpBudget,
  { allowNotFound = false, maxRequests = MAX_REQUESTS }: { allowNotFound?: boolean; maxRequests?: number } = {},
): Promise<z.infer<T> | null> {
  try {
    const response = await fetchWithRetry(
      `${ENDPOINT}${path}`,
      { headers: HEADERS, signal: budget.signal },
      {
        beforeAttempt: () => {
          if (budget.requests >= maxRequests) throw new BudgetSpent()
          budget.requests++
        },
      },
    )
    if (response.status === 404 && allowNotFound) return null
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
    if (budget.deadline.aborted && budget.signal.reason === budget.deadline.reason) throw new BudgetSpent()
    if (budget.signal.aborted || error instanceof Response || error instanceof BudgetSpent) throw error
    // Retries spent on BCP failing or the network dropping: a bad gateway, never the raw error.
    throw UNEXPECTED()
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
    return await get(`/users/${encodeURIComponent(bcpUserId)}`, user, budget, { allowNotFound: true })
  } catch (error) {
    if (error instanceof BudgetSpent) throw TOO_SLOW()
    throw error
  }
}

/** The name a linked BCP account shows under: its nickname, else its name, else its id. */
export const bcpAccountLabel = (account: BcpUser) =>
  (account.nickname?.trim() || [account.firstName, account.lastName].filter(Boolean).join(' ').trim() || account.id).slice(
    0,
    PROFILE_NAME_MAX_LENGTH,
  )

// Pages and rounds are read item by item, so one entry BCP records oddly skips only itself.
const players = z.object({ data: z.array(z.unknown()), nextKey: z.string().nullish() })
const playerEntry = z.looseObject({ eventId: z.string() })
const pairings = z.object({ active: z.array(z.unknown()) })
const seatUser = z.looseObject({ user: z.looseObject({ id: z.string() }) })
const satAt = (pairing: unknown, bcpUserId: string) =>
  (['player1', 'player2'] as const).some(
    (side) => seatUser.safeParse((pairing as Partial<Record<string, unknown>> | null | undefined)?.[side]).data?.user.id === bcpUserId,
  )

/** What `bcpBattles` reads in place of an event or round BCP failed to answer. */
const FAILED = Symbol('failed')

/**
 * The tables a BCP user sat at in 40k events of one player a side, newest event first, left
 * unparsed past who sat there so one unreadable table skips only itself. `truncated` says the
 * run left events out, having spent its budget or found more than it reads in one run, and
 * keeps what it read until then. An event or round BCP fails to answer is left out alone, and
 * `incomplete` says some were; when BCP answers none of the events it found, the run fails.
 */
export async function bcpBattles(bcpUserId: string, budget = bcpBudget()) {
  /** The run spent its requests or its time, so it reads nothing more. */
  let spent = false
  let truncated = false
  /** `undefined` once the budget is spent; anything else BCP failed is thrown. */
  const read = async <T extends z.ZodType>(path: string, schema: T, options?: { allowNotFound?: boolean }) => {
    try {
      return await get(path, schema, budget, options)
    } catch (error) {
      if (!(error instanceof BudgetSpent)) throw error
      spent = truncated = true
      return undefined
    }
  }
  /** As `read`, null for what BCP no longer has, and `FAILED` for a failure of BCP's own, so one broken event or round skips only itself. */
  const readOrSkip = async <T extends z.ZodType>(path: string, schema: T) => {
    try {
      return await read(path, schema, { allowNotFound: true })
    } catch (error) {
      if (budget.signal.aborted || !(error instanceof Response)) throw error
      return FAILED
    }
  }

  const eventIds: string[] = []
  const seenCursors = new Set<string>()
  for (let cursor: string | null | undefined, pages = 0; ; pages++) {
    // Past this the run would have nothing left to read the events with.
    if (pages >= DISCOVERY_PAGES || budget.requests >= DISCOVERY_REQUESTS) {
      truncated = true
      break
    }
    const query = new URLSearchParams({ userId: bcpUserId, limit: String(PAGE), ...(cursor ? { nextKey: cursor } : {}) })
    let page
    try {
      // A missing history is BCP failing, never a player with no games.
      page = await get(`/players?${query}`, players, budget, { maxRequests: DISCOVERY_REQUESTS })
    } catch (error) {
      if (!(error instanceof BudgetSpent)) throw error
      // Retries stop at the discovery allowance too, which ends only the finding; the deadline ends the run.
      truncated = true
      spent = budget.deadline.aborted
      break
    }
    if (!page) break
    for (const entry of page.data) {
      const parsed = playerEntry.safeParse(entry)
      if (parsed.success) eventIds.push(parsed.data.eventId)
    }
    cursor = page.nextKey
    // An empty page is the end of the history, whatever cursor comes with it.
    if (!cursor || page.data.length === 0) break
    // A cursor BCP hands back twice would page forever.
    if (seenCursors.has(cursor)) {
      truncated = true
      break
    }
    seenCursors.add(cursor)
  }

  // BCP lists a player's events oldest first; the newest come in first should the budget run out.
  const battles: { event: BcpEvent; pairing: unknown }[] = []
  const unique = [...new Set(eventIds)].toReversed()
  let eventsSucceeded = 0
  let eventsFailed = 0
  let roundsFailed = 0
  for (const eventId of unique) {
    if (spent) break
    const raw = await readOrSkip(`/events/${encodeURIComponent(eventId)}`, z.unknown())
    if (raw === undefined) break
    if (raw === FAILED) {
      eventsFailed++
      continue
    }
    eventsSucceeded++
    const event = bcpEventSchema.safeParse(raw)
    if (!event.success || !bcpEventImportable(event.data)) continue
    for (let round = 1; round <= event.data.numberOfRounds!; round++) {
      const query = new URLSearchParams({ eventId: event.data.id, round: String(round), pairingType: 'Pairing' })
      const tables = await readOrSkip(`/events/${encodeURIComponent(event.data.id)}/pairings?${query}`, pairings)
      if (tables === undefined) break
      if (tables === FAILED) {
        roundsFailed++
        continue
      }
      for (const pairing of tables?.active ?? []) if (satAt(pairing, bcpUserId)) battles.push({ event: event.data, pairing })
    }
  }
  const incomplete = eventsFailed > 0 || roundsFailed > 0
  // A run that read none of the events it was after brought nothing in, so it says so rather than link an empty history.
  if (eventsSucceeded === 0 && (truncated || incomplete)) throw spent ? TOO_SLOW() : UNEXPECTED()
  return { battles, truncated, incomplete }
}

const CHALLENGE_TTL_MS = 30 * 60_000
const CHALLENGE_MAX = 10_000

/**
 * The code each Praetorium account was last shown to prove a BCP account is theirs, by account.
 * Bounded and held in this process, as `rateLimit` holds its windows: one replica serves the app,
 * and a code lost to a restart only means asking for another.
 */
const challenges = new Map<string, { bcpUserId: string; code: string; expiresAt: number; expectedOwner: string | null }>()

/**
 * The code a player puts in their BCP profile bio to show the account is theirs. It is random,
 * so it says nothing of either account; it lasts `CHALLENGE_TTL_MS`, proves only the BCP account
 * it was shown for, and is the account's only code, so asking for another drops the last. It
 * keeps `expectedOwner`, who held the BCP account when it was shown, and links it only while
 * they still do: a code another process issued before someone linked the account since, and so
 * never dropped, takes nothing from them.
 */
export function issueBcpChallenge(userId: string, bcpUserId: string, expectedOwner: string | null) {
  const now = Date.now()
  const current = challenges.get(userId)
  if (current && current.bcpUserId === bcpUserId && current.expectedOwner === expectedOwner && current.expiresAt > now) return current.code
  if (!current && challenges.size >= CHALLENGE_MAX)
    for (const [key, challenge] of challenges) if (challenge.expiresAt <= now) challenges.delete(key)
  if (!current && challenges.size >= CHALLENGE_MAX)
    throw new Response('Too many players are linking Best Coast Pairings accounts right now. Try again shortly.', { status: 503 })
  const code = `praetorium-${randomBytes(8).toString('hex')}`
  challenges.set(userId, { bcpUserId, code, expiresAt: now + CHALLENGE_TTL_MS, expectedOwner })
  return code
}

/** The unexpired code this account was shown for this BCP account and who held it then, when `bio` shows the code; else null. */
export function matchBcpChallenge(userId: string, bcpUserId: string, bio: string | null | undefined) {
  const challenge = challenges.get(userId)
  if (!challenge || challenge.bcpUserId !== bcpUserId || challenge.expiresAt <= Date.now() || !bio?.includes(challenge.code)) return null
  return { code: challenge.code, expectedOwner: challenge.expectedOwner }
}

/** Drops every code shown for a BCP account, once it is linked, so a code left in its bio proves nothing more. */
export function invalidateBcpChallenges(bcpUserId: string) {
  for (const [key, challenge] of challenges) if (challenge.bcpUserId === bcpUserId) challenges.delete(key)
}

/** Drops every code; for tests. */
export function clearBcpChallenges() {
  challenges.clear()
}
