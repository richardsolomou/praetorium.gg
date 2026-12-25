import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { fetchWithRetry } from './fetch'

const DISCORD_API = 'https://discord.com/api/v10'

/**
 * Discord's 404 codes on a member's role. Unknown User and Unknown Member are about one person, such as a Ko-fi payment
 * naming an ID no account has, or someone not in the server, so the sync skips them. Any other 404, such as Unknown Role
 * (10011) or Unknown Guild (10004), means the configured role or server is wrong, so the sync stops and names the code.
 */
const UNKNOWN_MEMBER = 10007
const UNKNOWN_USER = 10013

/** How often one request may wait out a rate limit, and the longest single wait, before the sync gives up until next time. */
const RATE_LIMIT_ATTEMPTS = 5
const LONGEST_WAIT_MS = 60_000

/** Discord's JSON error code, or null when the body has none. Only the number is kept: never an ID or a token. */
async function errorCode(response: Response) {
  const body: unknown = await response.json().catch(() => null)
  return typeof body === 'object' && body !== null && 'code' in body && typeof body.code === 'number' ? body.code : null
}

const aboutOneMember = (status: number, code: number | null) => status === 404 && (code === UNKNOWN_MEMBER || code === UNKNOWN_USER)

class DiscordRoleError extends Error {
  constructor(status: number, code: number | null, doing: string) {
    super(`Discord answered ${status} with code ${code ?? 'none'} ${doing} the Supporter role`)
    this.name = 'DiscordRoleError'
  }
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

const DISCORD_SETTINGS = ['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'DISCORD_SUPPORTER_ROLE_ID'] as const

/**
 * The names of the Discord settings that are missing when some but not all are set, so a deploy that drops one is
 * reported instead of leaving the sync off without a word. None set is a server that does not sync, and names nothing.
 */
export function partialDiscordRoleConfig(environment: Record<string, string | undefined> = process.env): string[] {
  const missing = DISCORD_SETTINGS.filter((name) => !environment[name]?.trim())
  return missing.length < DISCORD_SETTINGS.length ? missing : []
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

/**
 * What one sync did, in counts alone. `granted` counts members it gave the role to for the first time, `kept` those it
 * gave it to again, and `unreachable` supporters Discord does not know or who are not in the server. A sync stops at its
 * first failure, so a failed one counts what it did before that.
 */
export type DiscordRoleSyncResult = {
  outcome: 'completed' | 'failed'
  granted: number
  kept: number
  removed: number
  unreachable: number
}

/** One sync's event, tied to nobody. */
export const discordRoleSyncEvent = (result: DiscordRoleSyncResult) => ({
  distinctId: randomUUID(),
  event: 'discord_supporter_role_synced',
  properties: { ...result, $process_person_profile: false, $geoip_disable: true },
})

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
    report = () => {},
  }: {
    request?: Request
    now?: () => number
    wait?: (ms: number) => Promise<unknown>
    /** Told what each sync did, a failed one too. */
    report?: (result: DiscordRoleSyncResult) => void
  } = {},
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
    const done = { granted: 0, kept: 0, removed: 0, unreachable: 0 }
    try {
      await syncMembers(done)
    } catch (error) {
      report({ outcome: 'failed', ...done })
      throw error
    }
    report({ outcome: 'completed', ...done })
  }
  const syncMembers = async (done: Omit<DiscordRoleSyncResult, 'outcome'>) => {
    const [supporters, granted] = await Promise.all([store.supporters(now()), store.granted()])
    const wanted = new Set(supporters)
    for (const grant of granted) {
      if (wanted.has(grant.discordId)) continue
      const response = await member(grant.discordId, 'DELETE')
      if (!response.ok) {
        const code = await errorCode(response)
        // A member who left the server has no role to take back.
        if (!aboutOneMember(response.status, code)) throw new DiscordRoleError(response.status, code, 'removing')
      }
      await store.forgetGrant(grant)
      done.removed++
    }
    const holding = new Set(granted.map((grant) => grant.discordId))
    for (const discordId of wanted) {
      const response = await member(discordId, 'PUT')
      if (!response.ok) {
        const code = await errorCode(response)
        // No such account, or not in the server, so there is no member to give the role to yet.
        if (aboutOneMember(response.status, code)) {
          done.unreachable++
          continue
        }
        throw new DiscordRoleError(response.status, code, 'granting')
      }
      await store.recordGrant({ discordId, grantedAt: now() })
      if (holding.has(discordId)) done.kept++
      else done.granted++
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
