import { randomUUID } from 'node:crypto'
import { type AddressInfo, createServer, type Socket } from 'node:net'
import { Redis } from 'ioredis'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { rosterDiscoveryQuerySchema } from '../core/rosterDiscovery'
import { freshDatabase } from '../db/testDatabase'
import { ProductOperator } from './productOperator'
import { SharedCache, sharedCacheAt } from './sharedCache'

const discover = rosterDiscoveryQuerySchema.parse({ catalogueIds: null, detachmentIds: null, before: null, limit: 10 })

let fresh: Awaited<ReturnType<typeof freshDatabase>>
beforeAll(async () => {
  fresh = await freshDatabase()
})
afterAll(() => fresh?.close())

const publicRoster = (userId: string) => ({
  id: randomUUID(),
  userId,
  name: 'Shared answer proof',
  catalogueId: 'catalogue-proof',
  detachmentId: null,
  disposition: null,
  limit: 1_000,
  picks: '[]',
  prep: null,
  tags: '[]',
  waivedRules: '[]',
  visibility: 'public' as const,
  source: 'editable' as const,
  now: Date.now(),
})

it.skipIf(!process.env.DATABASE_URL || !process.env.VALKEY_URL)('reads a list made public on the first read after its save', async () => {
  const cache = new SharedCache(new Redis(process.env.VALKEY_URL!, { keyPrefix: `${randomUUID()}:` }))
  const operator = new ProductOperator(fresh.database, () => {}, cache)
  await operator.discoverRosters(discover)
  const roster = publicRoster(randomUUID())
  await operator.saveRoster(roster)
  const { rows } = await operator.discoverRosters(discover)
  cache.close()
  expect(rows.map(({ id }) => id)).toContain(roster.id)
})

it.skipIf(!process.env.DATABASE_URL)('answers from the database while Valkey is unreachable', async () => {
  const cache = sharedCacheAt('redis://127.0.0.1:1')
  const operator = new ProductOperator(fresh.database, () => {}, cache)
  const roster = publicRoster(randomUUID())
  await operator.saveRoster(roster)
  const { rows } = await operator.discoverRosters(discover)
  cache.close()
  expect(rows.map(({ id }) => id)).toContain(roster.id)
})

it.skipIf(!process.env.DATABASE_URL || !process.env.VALKEY_URL)(
  'reads the public battle feed past a cached page from before a battle when asked to',
  async () => {
    const cache = new SharedCache(new Redis(process.env.VALKEY_URL!, { keyPrefix: `${randomUUID()}:` }))
    const cached = new ProductOperator(fresh.database, () => {}, cache)
    // Another replica's write, whose invalidation has not reached this cache yet.
    const elsewhere = new ProductOperator(fresh.database)
    const feed = { scope: 'public' as const, viewerId: null, limit: 500 }
    await cached.battleFeed(feed)
    const battleId = randomUUID()
    const userId = randomUUID()
    await elsewhere.createBattle({ id: battleId, token: randomUUID(), userId, opponentIds: [randomUUID()], now: Date.now() })
    await elsewhere.submit({ battleId, userId, expectedSeq: 0, command: { kind: 'set-setup-step', step: 1 }, now: Date.now() })
    const listed = async (shared: boolean) => (await cached.battleFeed(feed, shared)).battles.some((row) => row.battle.id === battleId)
    const found = { shared: await listed(true), fresh: await listed(false) }
    cache.close()
    expect(found).toEqual({ shared: false, fresh: true })
  },
)

it.skipIf(!process.env.VALKEY_URL)('uses the answer Valkey gave while a build held the thread', async () => {
  const cache = sharedCacheAt(process.env.VALKEY_URL!, `${randomUUID()}:`)
  let computed = 0
  const read = () => cache.read('feed', ['battles'], 60, async () => `answer ${++computed}`)
  // Stored on the connection the next read uses, so before it.
  await read()
  const held = read()
  setImmediate(() => {
    const until = performance.now() + 1_200
    while (performance.now() < until);
  })

  expect(await held).toBe('answer 1')
  cache.close()
})

it('neither reads nor writes wait on a Valkey that accepts a connection and says nothing', async () => {
  const sockets = new Set<Socket>()
  const silent = createServer((socket) => void sockets.add(socket.on('error', () => {})))
  await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve))
  const cache = sharedCacheAt(`redis://127.0.0.1:${(silent.address() as AddressInfo).port}`)
  const started = performance.now()

  expect(await cache.read('feed', ['battles'], 60, async () => 'computed')).toBe('computed')
  await cache.invalidate(['battles'])
  // The first connection's wait, once; the write after it is refused at once.
  expect(performance.now() - started).toBeLessThan(4_000)
  cache.close()
  for (const socket of sockets) socket.destroy()
  await new Promise((resolve) => silent.close(resolve))
})
