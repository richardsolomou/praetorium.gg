import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { BCP_ID, type BcpEvent, bcpEventImportable, bcpEventSchema } from '../core/bcpBattle'
import { PROFILE_NAME_MAX_LENGTH } from '../core/profileName'
import { fetchWithRetry } from './fetch'
import type { ExternalLinkState } from './productOperator/battles'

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
/**
 * A table it can read at all: an id and a first seat, whoever sat there; one without counts as BCP
 * recording it oddly rather than as an answer, so a round of nothing else answered nothing.
 */
const tableShape = z.looseObject({
  id: z.string().regex(BCP_ID),
  player1: z.looseObject({ user: z.looseObject({ id: z.string().regex(BCP_ID) }).nullish() }),
  player2: z.looseObject({ user: z.looseObject({ id: z.string().regex(BCP_ID) }).nullish() }).nullish(),
})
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
 * keeps what it read until then. An event, round, table or registration BCP fails to answer or
 * records oddly is left out alone, and `incomplete` says some were; when BCP answers none of the
 * events it found readably, none of the rounds of the 40k events it read with a table it can read
 * or none at all, or none of the registrations, the run fails. An event or round BCP no longer has
 * is left out alone too, but reads as nothing answered.
 */
export async function bcpBattles(bcpUserId: string, budget = bcpBudget()) {
  /** The run spent its requests or its time, so it reads nothing more. */
  let spent = false
  let truncated = false
  /**
   * One event or round: `undefined` once the budget is spent, null for what BCP no longer has, and
   * `FAILED` for a failure of BCP's own, so one broken event or round skips only itself.
   */
  const readOrSkip = async <T extends z.ZodType>(path: string, schema: T) => {
    try {
      return await get(path, schema, budget, { allowNotFound: true })
    } catch (error) {
      if (error instanceof BudgetSpent) {
        spent = truncated = true
        return undefined
      }
      if (budget.signal.aborted || !(error instanceof Response)) throw error
      return FAILED
    }
  }

  const eventIds: string[] = []
  let incomplete = false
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
      else incomplete = true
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
  // A history of registrations BCP recorded none of readably is BCP failing, never a player with no games.
  if (eventIds.length === 0 && incomplete) throw UNEXPECTED()

  // BCP lists a player's events oldest first; the newest come in first should the budget run out.
  const battles: { event: BcpEvent; pairing: unknown }[] = []
  const unique = [...new Set(eventIds)].toReversed()
  let eventRead = false
  /** The 40k events whose rounds the run asked for, and whether BCP answered any of those rounds. */
  let eligibleEvents = 0
  let roundRead = false
  for (const eventId of unique) {
    if (spent) break
    // An event BCP answers but records oddly, `null` included, fails like one it refuses; only a 404 is gone.
    const event = await readOrSkip(`/events/${encodeURIComponent(eventId)}`, bcpEventSchema)
    if (event === undefined) break
    if (event === FAILED) {
      incomplete = true
      continue
    }
    if (event === null) continue
    eventRead = true
    if (!bcpEventImportable(event)) continue
    eligibleEvents++
    for (let round = 1; round <= event.numberOfRounds!; round++) {
      const query = new URLSearchParams({ eventId: event.id, round: String(round), pairingType: 'Pairing' })
      const tables = await readOrSkip(`/events/${encodeURIComponent(event.id)}/pairings?${query}`, pairings)
      if (tables === undefined) break
      if (tables === FAILED) {
        incomplete = true
        continue
      }
      if (tables === null) continue
      let usableRows = 0
      for (const pairing of tables.active) {
        if (!tableShape.safeParse(pairing).success) {
          incomplete = true
          continue
        }
        usableRows++
        if (satAt(pairing, bcpUserId)) battles.push({ event, pairing })
      }
      // A round of nothing but tables it cannot read answered nothing; an empty round is an answer.
      if (tables.active.length === 0 || usableRows > 0) roundRead = true
    }
  }
  // A run that read none of the events it was after, or none of the rounds of its 40k events, brought
  // nothing in, so it says so rather than link an empty history.
  if ((!eventRead || (eligibleEvents > 0 && !roundRead)) && (truncated || incomplete)) throw spent ? TOO_SLOW() : UNEXPECTED()
  return { battles, truncated, incomplete }
}

const CHALLENGE_TTL_MS = 30 * 60_000
const CHALLENGE_MAX = 10_000

/**
 * The code each Praetorium account was last shown to prove a BCP account is theirs, by account.
 * Bounded and held in this process, as `rateLimit` holds its windows: one replica serves the app,
 * and a code lost to a restart only means asking for another.
 */
const challenges = new Map<string, { bcpUserId: string; code: string; expiresAt: number; expectedLink: ExternalLinkState }>()

const sameLink = (a: ExternalLinkState, b: ExternalLinkState) =>
  a.revision === b.revision && a.owner === b.owner && a.userPlayerId === b.userPlayerId && a.userRevision === b.userRevision

/**
 * The code a player puts in their BCP profile bio to show the account is theirs. It is random,
 * so it says nothing of either account; it lasts `CHALLENGE_TTL_MS`, proves only the BCP account
 * it was shown for, and is the account's only code, so asking for another drops the last. It
 * keeps `expectedLink`, the BCP account's link revision and holder and the player's own linked
 * account and its revision when it was shown, and links it only while all of that holds: a code
 * another process issued before either link changed since, and so never dropped, moves nothing,
 * even once either account is back with whoever held it.
 */
export function issueBcpChallenge(userId: string, bcpUserId: string, expectedLink: ExternalLinkState) {
  const now = Date.now()
  const current = challenges.get(userId)
  if (current && current.bcpUserId === bcpUserId && sameLink(current.expectedLink, expectedLink) && current.expiresAt > now)
    return current.code
  if (!current && challenges.size >= CHALLENGE_MAX)
    for (const [key, challenge] of challenges) if (challenge.expiresAt <= now) challenges.delete(key)
  if (!current && challenges.size >= CHALLENGE_MAX)
    throw new Response('Too many players are linking Best Coast Pairings accounts right now. Try again shortly.', { status: 503 })
  const code = `praetorium-${randomBytes(8).toString('hex')}`
  challenges.set(userId, { bcpUserId, code, expiresAt: now + CHALLENGE_TTL_MS, expectedLink })
  return code
}

/** The unexpired code this account was shown for this BCP account and the link state then, when `bio` shows the code; else null. */
export function matchBcpChallenge(userId: string, bcpUserId: string, bio: string | null | undefined) {
  const challenge = challenges.get(userId)
  if (!challenge || challenge.bcpUserId !== bcpUserId || challenge.expiresAt <= Date.now() || !bio?.includes(challenge.code)) return null
  return { code: challenge.code, expectedLink: challenge.expectedLink }
}

/**
 * Drops the code `code` shown to this account, once a link refused it. Another player's code bound
 * to the same link state is theirs and may still hold, and a code this player was shown since is kept.
 */
export function discardBcpChallenge(userId: string, code: string) {
  if (challenges.get(userId)?.code === code) challenges.delete(userId)
}

/**
 * Drops every code shown for a BCP account at or before link revision `through`, once a link moved
 * the account past it, so a code left in its bio proves nothing more. A code shown since, bound to
 * the account's newer revision, is kept.
 */
export function invalidateBcpChallenges(bcpUserId: string, through: string) {
  for (const [key, challenge] of challenges)
    if (challenge.bcpUserId === bcpUserId && BigInt(challenge.expectedLink.revision) <= BigInt(through)) challenges.delete(key)
}

/** Drops every code; for tests. */
export function clearBcpChallenges() {
  challenges.clear()
}
