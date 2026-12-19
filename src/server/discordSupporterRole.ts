import { setTimeout as sleep } from 'node:timers/promises'
import { fetchWithRetry } from './fetch'

const DISCORD_API = 'https://discord.com/api/v10'

/** Discord's error code for a user who is not in the server; a wrong server or role answers 404 with another. */
const UNKNOWN_MEMBER = 10007

/** How often one request may wait out a rate limit, and the longest single wait, before the sync gives up until next time. */
const RATE_LIMIT_ATTEMPTS = 5
const LONGEST_WAIT_MS = 60_000

async function notAMember(response: Response) {
  if (response.status !== 404) return false
  const body: unknown = await response.json().catch(() => null)
  return typeof body === 'object' && body !== null && 'code' in body && body.code === UNKNOWN_MEMBER
}

/** How long Discord asks a rate-limited request to wait, from its JSON body or else its Retry-After header. */
async function retryAfterMs(response: Response) {
  const body: unknown = await response.json().catch(() => null)
  const seconds =
    typeof body === 'object' && body !== null && 'retry_after' in body && typeof body.retry_after === 'number'
      ? body.retry_after
      : Number(response.headers.get('retry-after'))
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 1000
}

export type DiscordRoleConfig = { token: string; guildId: string; roleId: string }

/** The bot, server and role the Supporter role sync acts through, or null when any is missing. */
export function discordRoleConfig(environment: Record<string, string | undefined> = process.env): DiscordRoleConfig | null {
  const token = environment.DISCORD_BOT_TOKEN?.trim()
  const guildId = environment.DISCORD_GUILD_ID?.trim()
  const roleId = environment.DISCORD_SUPPORTER_ROLE_ID?.trim()
  return token && guildId && roleId ? { token, guildId, roleId } : null
}

export function partialDiscordRoleConfig(_environment: Record<string, string | undefined> = process.env): string[] {
  return []
}

/** A member the sync gave the role to, and when it last did. */
export type DiscordRoleGrant = { discordId: string; grantedAt: number }

export type DiscordRoleStore = {
  /** Discord user IDs of every public supporter at `now`, by either route. */
  supporters: (now: number) => Promise<string[]>
  /** Members this sync has given the role to and not yet taken it back from. */
  granted: () => Promise<DiscordRoleGrant[]>
  recordGrant: (grant: DiscordRoleGrant) => Promise<void>
  /** Forgets a grant only as it was read, so one another server process renewed since stays. */
  forgetGrant: (grant: DiscordRoleGrant) => Promise<void>
}

type Request = (input: string, init: RequestInit) => Promise<Response>

export type DiscordRoleSync = { configured: boolean; sync: () => Promise<void> }

// Transient failures retry as everywhere else; a 429 comes back so the sync can wait as long as Discord asks.
const discordFetch: Request = (input, init) => fetchWithRetry(input, init, { returnRateLimits: true })

/**
 * Gives the Supporter role to every public supporter in the server, and takes it
 * back from those it gave it to once they stop supporting.
 *
 * It only ever removes the role from a member it granted it to, so a role given by
 * hand to someone who is not a supporter stays. Every sync gives the role to every
 * supporter again, which Discord treats as a no-op for a member who has it, so a
 * supporter who joins, or leaves and rejoins, gets it on the next sync. Removals go
 * first, so a long run of grants cannot hold back a lapsed supporter's removal.
 * Syncs run one at a time per process; those asked for while one runs share one
 * more after it.
 */
export function discordSupporterRoleSync(
  config: DiscordRoleConfig | null,
  store: DiscordRoleStore,
  {
    request = discordFetch,
    now = Date.now,
    wait = (ms: number) => sleep(ms),
  }: { request?: Request; now?: () => number; wait?: (ms: number) => Promise<unknown> } = {},
): DiscordRoleSync {
  let running: Promise<void> | null = null
  let queued: Promise<void> | null = null
  const member = async (discordId: string, method: 'PUT' | 'DELETE') => {
    for (let attempt = 1; ; attempt++) {
      const response = await request(`${DISCORD_API}/guilds/${config!.guildId}/members/${discordId}/roles/${config!.roleId}`, {
        method,
        headers: { authorization: `Bot ${config!.token}`, 'x-audit-log-reason': 'Praetorium supporter sync' },
      })
      if (response.status !== 429) return response
      const delay = await retryAfterMs(response)
      if (attempt >= RATE_LIMIT_ATTEMPTS || delay > LONGEST_WAIT_MS) throw new Error('Discord kept rate limiting the Supporter role sync')
      await wait(delay)
    }
  }
  const once = async () => {
    const [supporters, granted] = await Promise.all([store.supporters(now()), store.granted()])
    const wanted = new Set(supporters)
    for (const grant of granted) {
      if (wanted.has(grant.discordId)) continue
      const response = await member(grant.discordId, 'DELETE')
      // A member who left the server has no role to take back.
      if (!response.ok && !(await notAMember(response))) throw new Error(`Discord answered ${response.status} removing the Supporter role`)
      await store.forgetGrant(grant)
    }
    for (const discordId of wanted) {
      const response = await member(discordId, 'PUT')
      // Not in the server, so there is no member to give the role to yet.
      if (await notAMember(response)) continue
      if (!response.ok) throw new Error(`Discord answered ${response.status} granting the Supporter role`)
      await store.recordGrant({ discordId, grantedAt: now() })
    }
  }
  const sync = (): Promise<void> => {
    if (!config) return Promise.resolve()
    if (!running) {
      running = once().finally(() => {
        running = null
      })
      return running
    }
    // A change during a sync may have come after its reads, so one more follows it.
    queued ??= running
      .catch(() => {})
      .then(() => {
        queued = null
        return sync()
      })
    return queued
  }
  return { configured: config !== null, sync }
}
