import { expect, it } from 'vitest'
import { discordSupporterRoleSync, type DiscordRoleStore } from './discordSupporterRole'

const CONFIG = { token: 'bot-token', guildId: '100', roleId: '200' }
const ROLE_PATH = /^https:\/\/discord\.com\/api\/v10\/guilds\/100\/members\/(\d+)\/roles\/200$/

/**
 * A server as Discord's member role endpoints answer for it: adding or removing a
 * role answers 204 for a member and 404 with Unknown Member for anybody else.
 */
function discordServer(members: string[], roleHolders: string[] = []) {
  const holders = new Set(roleHolders)
  const request = async (input: string, init: RequestInit) => {
    const id = ROLE_PATH.exec(input)?.[1]
    if (!id || new Headers(init.headers).get('authorization') !== 'Bot bot-token') return Response.json({ code: 0 }, { status: 401 })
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

it('fails rather than skipping everyone when the role or server is wrong', async () => {
  const store = memoryStore(['1'])
  const unknownRole = async () => Response.json({ code: 10011, message: 'Unknown Role' }, { status: 404 })
  await expect(discordSupporterRoleSync(CONFIG, store, { request: unknownRole }).sync()).rejects.toThrow('404')
  expect([...store.grants.keys()]).toEqual([])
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
