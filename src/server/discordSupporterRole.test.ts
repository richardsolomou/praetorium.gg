import { expect, it } from 'vitest'
import {
  discordSupporterRoleSync,
  partialDiscordRoleConfig,
  type DiscordRoleStore,
  type DiscordRoleSyncResult,
} from './discordSupporterRole'

const CONFIG = { token: 'bot-token', guildId: '100', roleId: '200' }
const ROLE_PATH = /^https:\/\/discord\.com\/api\/v10\/guilds\/100\/members\/(\d+)\/roles\/200$/

/**
 * A server as Discord's member role endpoints answer for it: adding or removing a
 * role answers 204 for a member, 404 with Unknown User for an ID no Discord account
 * has, and 404 with Unknown Member for anybody else.
 */
function discordServer(members: string[], roleHolders: string[] = [], unknownUsers: string[] = []) {
  const holders = new Set(roleHolders)
  const request = async (input: string, init: RequestInit) => {
    const id = ROLE_PATH.exec(input)?.[1]
    if (!id || new Headers(init.headers).get('authorization') !== 'Bot bot-token') return Response.json({ code: 0 }, { status: 401 })
    if (unknownUsers.includes(id)) return Response.json({ code: 10013, message: 'Unknown User' }, { status: 404 })
    if (!members.includes(id)) return Response.json({ code: 10007, message: 'Unknown Member' }, { status: 404 })
    if (init.method === 'PUT') holders.add(id)
    else if (init.method === 'DELETE') holders.delete(id)
    else return Response.json({ code: 0 }, { status: 405 })
    return new Response(null, { status: 204 })
  }
  return { request, holders }
}

function memoryStore(supporters: string[], granted: string[] = []): DiscordRoleStore & { grants: Map<string, number> } {
  const grants = new Map(granted.map((id) => [id, 0]))
  return {
    grants,
    supporters: async () => supporters,
    granted: async () => [...grants].map(([discordId, grantedAt]) => ({ discordId, grantedAt })),
    recordGrant: async ({ discordId, grantedAt }) => void grants.set(discordId, grantedAt),
    forgetGrant: async ({ discordId, grantedAt }) => {
      if (grants.get(discordId) === grantedAt) grants.delete(discordId)
    },
  }
}

it('gives the role to supporters in the server and remembers it gave it', async () => {
  const server = discordServer(['1', '2'])
  const store = memoryStore(['1', '3'])
  await discordSupporterRoleSync(CONFIG, store, { request: server.request }).sync()
  expect([[...server.holders], [...store.grants.keys()]]).toEqual([['1'], ['1']])
})

it('gives the role to a supporter who joins the server later', async () => {
  const members = ['1']
  const server = discordServer(members)
  const store = memoryStore(['1', '2'])
  const role = discordSupporterRoleSync(CONFIG, store, { request: server.request })
  await role.sync()
  members.push('2')
  await role.sync()
  expect([...server.holders].sort()).toEqual(['1', '2'])
})

it('gives the role back to a supporter who left the server and rejoined', async () => {
  const members = ['1']
  const server = discordServer(members)
  const store = memoryStore(['1'])
  const role = discordSupporterRoleSync(CONFIG, store, { request: server.request })
  await role.sync()
  // Discord drops a member's roles when they leave.
  members.pop()
  server.holders.delete('1')
  await role.sync()
  members.push('1')
  await role.sync()
  expect([...server.holders]).toEqual(['1'])
})

it('waits out a rate limit as long as Discord asks, and still takes back lapsed roles', async () => {
  const server = discordServer(['1', '2'], ['2'])
  const store = memoryStore(['1'], ['2'])
  const waits: number[] = []
  let limited = false
  const request = async (input: string, init: RequestInit) => {
    if (limited) return server.request(input, init)
    limited = true
    return Response.json({ message: 'You are being rate limited.', retry_after: 1.5, global: false }, { status: 429 })
  }
  await discordSupporterRoleSync(CONFIG, store, { request, wait: async (ms) => void waits.push(ms) }).sync()
  expect([waits, [...server.holders], [...store.grants.keys()]]).toEqual([[1500], ['1'], ['1']])
})

it('takes back lapsed roles even when Discord then fails a grant', async () => {
  const server = discordServer(['1', '2'], ['2'])
  const store = memoryStore(['1'], ['2'])
  const request = async (input: string, init: RequestInit) =>
    init.method === 'PUT' ? new Response(null, { status: 500 }) : server.request(input, init)
  await expect(discordSupporterRoleSync(CONFIG, store, { request }).sync()).rejects.toThrow('500')
  expect([[...server.holders], [...store.grants.keys()]]).toEqual([[], []])
})

it('takes the role back from a member it gave it to once they stop supporting, and leaves roles given by hand', async () => {
  const server = discordServer(['1', '2'], ['1', '2'])
  const store = memoryStore([], ['1'])
  await discordSupporterRoleSync(CONFIG, store, { request: server.request }).sync()
  expect([[...server.holders], [...store.grants.keys()]]).toEqual([['2'], []])
})

it('forgets a grant to a member who has left the server', async () => {
  const store = memoryStore([], ['1'])
  await discordSupporterRoleSync(CONFIG, store, { request: discordServer([]).request }).sync()
  expect([...store.grants.keys()]).toEqual([])
})

it('skips a supporter whose Discord ID no account has and still gives the role to the rest', async () => {
  const server = discordServer(['1'], [], ['9'])
  const store = memoryStore(['9', '1'])
  await discordSupporterRoleSync(CONFIG, store, { request: server.request }).sync()
  expect([[...server.holders], [...store.grants.keys()]]).toEqual([['1'], ['1']])
})

it.each([
  [10011, 'Unknown Role'],
  [10004, 'Unknown Guild'],
])('fails with Discord code %i rather than skipping everyone when the role or server is wrong', async (code, message) => {
  const store = memoryStore(['1'])
  const wrongSetting = async () => Response.json({ code, message }, { status: 404 })
  await expect(discordSupporterRoleSync(CONFIG, store, { request: wrongSetting }).sync()).rejects.toThrow(`code ${code}`)
  expect([...store.grants.keys()]).toEqual([])
})

it('reports what each sync did, telling a first grant from one it only renews', async () => {
  const server = discordServer(['1', '2', '3'], ['2', '3'])
  const store = memoryStore(['1', '2', '4'], ['2', '3'])
  const reported: DiscordRoleSyncResult[] = []
  const role = discordSupporterRoleSync(CONFIG, store, { request: server.request, report: (result) => void reported.push(result) })
  await role.sync()
  await role.sync()
  expect(reported).toEqual([
    { outcome: 'completed', granted: 1, kept: 1, removed: 1, unreachable: 1 },
    { outcome: 'completed', granted: 0, kept: 2, removed: 0, unreachable: 1 },
  ])
})

it('reports a failed sync with what it did before the failure', async () => {
  const server = discordServer(['1', '2'], ['2'])
  const reported: DiscordRoleSyncResult[] = []
  const role = discordSupporterRoleSync(CONFIG, memoryStore(['1'], ['2']), {
    request: async (input, init) => (init.method === 'PUT' ? new Response(null, { status: 500 }) : server.request(input, init)),
    report: (result) => void reported.push(result),
  })
  await expect(role.sync()).rejects.toThrow('500')
  expect(reported).toEqual([{ outcome: 'failed', granted: 0, kept: 0, removed: 1, unreachable: 0 }])
})

it('runs once more after a sync that was already running when a supporter arrived', async () => {
  const server = discordServer(['1', '2'])
  const supporters = ['1']
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const store = { ...memoryStore(supporters), supporters: async () => [...supporters] }
  const request = async (input: string, init: RequestInit) => {
    await held
    return server.request(input, init)
  }
  const role = discordSupporterRoleSync(CONFIG, store, { request })
  const first = role.sync()
  supporters.push('2')
  const second = role.sync()
  release()
  await Promise.all([first, second])
  expect([...server.holders].sort()).toEqual(['1', '2'])
})

it('does nothing without a bot configured', async () => {
  const store = memoryStore(['1'])
  const role = discordSupporterRoleSync(null, store, { request: async () => Promise.reject(new Error('no requests expected')) })
  await role.sync()
  expect([role.configured, [...store.grants.keys()]]).toEqual([false, []])
})

it('names the Discord settings missing only when some of them are set', () => {
  expect([
    partialDiscordRoleConfig({ DISCORD_BOT_TOKEN: 'bot-token', DISCORD_GUILD_ID: ' 100 ', DISCORD_SUPPORTER_ROLE_ID: ' ' }),
    partialDiscordRoleConfig({}),
    partialDiscordRoleConfig({ DISCORD_BOT_TOKEN: 'bot-token', DISCORD_GUILD_ID: '100', DISCORD_SUPPORTER_ROLE_ID: '200' }),
  ]).toEqual([['DISCORD_SUPPORTER_ROLE_ID'], [], []])
})
