import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RepositoryPort } from './productRepository'

type Stored = Parameters<RepositoryPort['importBattle']>[0]

/** The product data an import reaches, kept in memory: linked accounts and the battles imported, by source table. */
const { store, current } = vi.hoisted(() => ({
  store: {
    links: new Map<string, { source: string; playerId: string; name: string }>(),
    battles: new Map<string, unknown>(),
  },
  current: {} as { service?: unknown },
}))
vi.mock('./app', () => ({
  app: () => ({
    repository: {
      externalAccountsByUser: async (userId: string) => [...store.links].filter(([owner]) => owner === userId).map(([, link]) => link),
      linkExternalAccount: async ({ userId, ...link }: { source: string; playerId: string; userId: string; name: string }) => {
        store.links.set(userId, link)
        return 0
      },
    },
    catalogue: () => ({ factions: [{ id: 'sm', name: 'Imperium - Space Marines', references: [] }], index: { revision: 'rev' } }),
    catalogueTranslations: () => new Map(),
    service: current.service,
  }),
}))

import { reduceBattle } from '../core/battle'
import { BCP_40K } from '../core/bcpBattle'
import { guestSeatId } from '../core/newBattle'
import { bcpCode } from './bcp'
import { importBcpHistory } from './bcpAccountImport'
import { PraetoriumService } from './service'

current.service = new PraetoriumService(
  {
    // A table another import already brought in seats this player there; any other is created.
    importBattle: async (battle: Stored) => {
      if (store.battles.has(battle.imported.sourceId)) return 'claimed'
      store.battles.set(battle.imported.sourceId, battle)
      return 'imported'
    },
  } as unknown as RepositoryPort,
  () => 0,
  () => 0,
)

const PROFILE = 'https://www.bestcoastpairings.com/user/bcp-me'
const event = { id: 'event1', eventDate: '2026-04-11T09:00:00.000Z', pointsValue: 2000, numberOfRounds: 1, gameSystemId: BCP_40K }
const table = (id: string) => ({
  id,
  isDone: true,
  updated_at: '2026-04-11T15:30:00.000Z',
  player1: { faction: 'Space Marines', user: { id: 'bcp-me' } },
  player2: { faction: 'Mystery Legion', user: { id: 'bcp-them' } },
  player1Game: { points: 72 },
  player2Game: { points: 60 },
})
const verified = { id: 'bcp-me', nickname: 'Warboss', bio: `GT regular ${bcpCode('player-1', 'bcp-me')}` }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** BCP as the import reads it: `profile` answers the user's page, and each event holds one table per id in `tables`. */
function bcp({ profile = () => json(verified), tables = ['pairing1'] }: { profile?: () => Response; tables?: string[] } = {}) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input))
    asked.push(url.pathname)
    if (url.pathname.startsWith('/v1/users/')) return profile()
    if (url.pathname === '/v1/players') return json({ data: tables.map((id) => ({ eventId: `event-${id}` })) })
    const [, , , eventId, pairings] = url.pathname.split('/')
    const id = eventId!.replace('event-', '')
    return pairings ? json({ active: [table(id)] }) : json({ ...event, id: eventId })
  })
  return asked
}

async function imported(profileUrl?: string) {
  const result = await importBcpHistory('player-1', profileUrl)
  if (result.outcome !== 'imported') throw new Error(result.outcome)
  return { ...result, outcomes: await Promise.all(result.outcomes), counts: await result.counts }
}

beforeEach(() => {
  store.links.clear()
  store.battles.clear()
})
afterEach(() => vi.unstubAllGlobals())

it('finds no account a profile link names that BCP does not have', async () => {
  bcp({ profile: () => new Response(null, { status: 404 }) })
  expect(await importBcpHistory('player-1', PROFILE)).toEqual({ outcome: 'not-found' })
})

it('leaves an account whose bio lacks this player’s code unlinked, and reads none of its games', async () => {
  const asked = bcp({ profile: () => json({ ...verified, bio: bcpCode('someone-else', 'bcp-me') }) })
  expect(await importBcpHistory('player-1', PROFILE)).toEqual({ outcome: 'unverified' })
  expect([store.links.size, asked.filter((path) => path !== '/v1/users/bcp-me')]).toEqual([0, []])
})

it('links a verified account and imports its games with both scores on this app’s seats', async () => {
  bcp()
  const result = await imported(PROFILE)
  expect(result).toMatchObject({ accountName: 'Warboss', truncated: false, counts: { imported: 1 } })
  expect(store.links.get('player-1')).toEqual({ source: 'bcp', playerId: 'bcp-me', name: 'Warboss' })
  const battle = store.battles.get('pairing1') as Stored
  expect(battle).toMatchObject({
    userId: 'player-1',
    guestNames: ['BCP opponent'],
    imported: { source: 'bcp', players: ['bcp-me', 'bcp-them'] },
  })
  const guest = guestSeatId(battle.id, 0)
  const state = reduceBattle(
    ['player-1', guest],
    battle.initialCommands.map((command, at) => ({ seq: at + 1, by: 'player-1', at: battle.now, command })),
    [0, 1],
  )
  expect(state.players.map((player) => [player.id, player.primary, player.roster?.name])).toEqual([
    ['player-1', 72, 'Space Marines'],
    [guest, 60, 'Mystery Legion'],
  ])
})

it('imports again from the linked account without its profile, so a profile BCP cannot answer stops nothing', async () => {
  store.links.set('player-1', { source: 'bcp', playerId: 'bcp-me', name: 'Warboss' })
  bcp({ profile: () => new Response(null, { status: 500 }) })
  const result = await imported()
  expect(result).toMatchObject({ accountName: 'Warboss', counts: { imported: 1 } })
  expect(store.links.get('player-1')).toEqual({ source: 'bcp', playerId: 'bcp-me', name: 'Warboss' })
})

it('joins the battle an opponent’s import created first, and carries on with the next game', async () => {
  store.links.set('player-1', { source: 'bcp', playerId: 'bcp-me', name: 'Warboss' })
  store.battles.set('raced', {})
  bcp({ tables: ['later', 'raced'] })
  const result = await imported()
  // Events come in newest first, and BCP lists them oldest first.
  expect([result.outcomes, result.counts]).toEqual([
    ['joined', 'imported'],
    { imported: 1, joined: 1, alreadyImported: 0, unfinished: 0, skipped: 0 },
  ])
})
