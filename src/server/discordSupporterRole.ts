import { fetchWithRetry } from './fetch'

const DISCORD_API = 'https://discord.com/api/v10'

/** Discord's error code for a user who is not in the server; a wrong server or role answers 404 with another. */
const UNKNOWN_MEMBER = 10007

async function notAMember(response: Response) {
  if (response.status !== 404) return false
  const body: unknown = await response.json().catch(() => null)
  return typeof body === 'object' && body !== null && 'code' in body && body.code === UNKNOWN_MEMBER
}

export type DiscordRoleConfig = { token: string; guildId: string; roleId: string }

/** The bot, server and role the Supporter role sync acts through, or null when any is missing. */
export function discordRoleConfig(environment: Record<string, string | undefined> = process.env): DiscordRoleConfig | null {
  const token = environment.DISCORD_BOT_TOKEN?.trim()
  const guildId = environment.DISCORD_GUILD_ID?.trim()
  const roleId = environment.DISCORD_SUPPORTER_ROLE_ID?.trim()
  return token && guildId && roleId ? { token, guildId, roleId } : null
}

export type DiscordRoleStore = {
  /** Discord user IDs of every public supporter at `now`, by either route. */
  supporters: (now: number) => Promise<string[]>
  /** Discord user IDs this sync has given the role to and not yet taken it back from. */
  granted: () => Promise<string[]>
  recordGrant: (discordId: string) => Promise<void>
  forgetGrant: (discordId: string) => Promise<void>
}

type Request = (input: string, init: RequestInit) => Promise<Response>

export type DiscordRoleSync = { configured: boolean; sync: () => Promise<void> }

/**
 * Gives the Supporter role to every public supporter in the server, and takes it
 * back from those it gave it to once they stop supporting.
 *
 * It only ever removes the role from a member it granted it to, so a role given by
 * hand to someone who is not a supporter stays. A supporter who has not joined the
 * server yet is skipped and tried again on the next sync. Syncs run one at a time
 * per process; those asked for while one runs share one more after it.
 */
export function discordSupporterRoleSync(
  config: DiscordRoleConfig | null,
  store: DiscordRoleStore,
  { request = fetchWithRetry, now = Date.now }: { request?: Request; now?: () => number } = {},
): DiscordRoleSync {
  let running: Promise<void> | null = null
  let queued: Promise<void> | null = null
  const member = (discordId: string, method: 'PUT' | 'DELETE') =>
    request(`${DISCORD_API}/guilds/${config!.guildId}/members/${discordId}/roles/${config!.roleId}`, {
      method,
      headers: { authorization: `Bot ${config!.token}`, 'x-audit-log-reason': 'Praetorium supporter sync' },
    })
  const once = async () => {
    const [supporters, granted] = await Promise.all([store.supporters(now()), store.granted()])
    const wanted = new Set(supporters)
    const held = new Set(granted)
    for (const discordId of wanted) {
      if (held.has(discordId)) continue
      const response = await member(discordId, 'PUT')
      // Not in the server, so there is no member to give the role to yet.
      if (await notAMember(response)) continue
      if (!response.ok) throw new Error(`Discord answered ${response.status} granting the Supporter role`)
      await store.recordGrant(discordId)
    }
    for (const discordId of held) {
      if (wanted.has(discordId)) continue
      const response = await member(discordId, 'DELETE')
      // A member who left the server has no role to take back.
      if (!response.ok && !(await notAMember(response))) throw new Error(`Discord answered ${response.status} removing the Supporter role`)
      await store.forgetGrant(discordId)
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
