import { hash } from 'node:crypto'
import { z } from 'zod'
import { fetchWithRetry } from './fetch'

/**
 * BattleBase publishes no API; this is the one its own web app reads, which answers public battles without signing in,
 * and `BATTLEBASE_URL` points a local stack at a stand-in.
 */
const endpoint = () => process.env.BATTLEBASE_URL || 'https://www.battlebase.app/graphql'
const PAGE = 50
/** Enough for a very active player's whole history, and a bound on what one import asks BattleBase for. */
const MAX_BATTLES = 500

const BATTLE_FIELDS =
  'id createdAt isFinished createdBy { id username isTestOpponent } opponent { id username isTestOpponent } eventsJson battleSetupJson'

const player = z.object({ id: z.string(), username: z.string(), tagline: z.string().nullable() })

/** BattleBase answers 403 to every app but its own, so trying again cannot help. */
const REFUSED = 'BattleBase no longer lets other apps read its lists and games.'

async function query<T extends z.ZodType>(
  schema: T,
  document: string,
  variables: Record<string, unknown>,
  signal?: AbortSignal,
  refused = REFUSED,
): Promise<z.infer<T>> {
  const response = await fetchWithRetry(endpoint(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: document, variables }),
    signal,
  })
  if (response.status === 403) {
    await response.body?.cancel()
    throw new Response(refused, { status: 403 })
  }
  const body = response.ok ? z.object({ data: z.unknown() }).safeParse(await response.json().catch(() => null)) : null
  const data = body?.success ? schema.safeParse(body.data.data) : null
  if (!data?.success) throw new Response('BattleBase did not answer as expected. Try again later.', { status: 502 })
  return data.data
}

/** The id stays theirs when they rename. */
export async function battlebasePlayer(by: { username: string } | { id: string }, signal?: AbortSignal) {
  const { user } = await query(
    z.object({ user: player.nullable() }),
    'username' in by
      ? 'query Player($username: String!) { user(username: $username) { id username tagline } }'
      : 'query Player($id: ID!) { user(id: $id) { id username tagline } }',
    by,
    signal,
  )
  return user
}

/** Newest first, left unparsed so one unreadable battle skips only itself. */
export async function battlebaseBattles(id: string) {
  const battles: { id: string }[] = []
  for (let before: string | undefined; battles.length < MAX_BATTLES;) {
    const page = await battlebaseBattlePage(id, PAGE, before)
    battles.push(...page)
    if (page.length < PAGE) break
    before = page.at(-1)!.id
  }
  return battles.slice(0, MAX_BATTLES)
}

export async function battlebaseBattlePage(id: string, limit: number, before?: string, signal?: AbortSignal) {
  const { user } = await query(
    z.object({ user: z.object({ battles: z.array(z.looseObject({ id: z.string() })) }).nullable() }),
    `query Battles($id: ID!, $last: Int, $before: ID) { user(id: $id) { battles(last: $last, before: $before) { ${BATTLE_FIELDS} } } }`,
    { id, last: limit, before },
    signal,
  )
  return (user?.battles ?? []).slice(0, limit)
}

/** Newest first; null when no player has that name. */
export async function battlebaseRosters(username: string) {
  const { user } = await query(
    z.object({
      user: z
        .object({ rosters: z.array(z.object({ id: z.string(), data: z.string(), updatedAt: z.string().nullish() })).max(500) })
        .nullable(),
    }),
    'query Rosters($username: String!) { user(username: $username) { rosters { id data updatedAt } } }',
    { username },
    undefined,
    `${REFUSED} Copy the list from BattleBase as text and paste it under Paste.`,
  )
  return user?.rosters.toSorted((left, right) => (right.updatedAt ?? '').localeCompare(left.updatedAt ?? '')) ?? null
}

/**
 * Bound to the Praetorium account and the BattleBase name, so a code shown to one player proves nothing about anyone
 * else's battles.
 */
export function battlebaseCode(userId: string, username: string) {
  return `praetorium-${hash('sha256', `${userId}:${username.toLowerCase()}`).slice(0, 10)}`
}
