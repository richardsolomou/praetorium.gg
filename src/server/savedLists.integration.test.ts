import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { DiscoverList } from '../core/rosterTrending'
import { savedLists } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import { AccountRepository } from './accountRepository'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { saveList, savedListKeys, savedListsPage } from './savedLists'
import { PraetoriumService } from './service'

// Saved lists read the application's repository and service. Here both run against a fresh database; only tournament
// lists, which live in files the importer writes, and telemetry stand in.
const { instance } = vi.hoisted(() => ({ instance: {} as Record<string, unknown> }))
vi.mock('./app', () => ({ app: () => instance }))

/** The status and words of a refusal the server throws as a `Response`. */
const refusal = (pending: Promise<unknown>) =>
  pending.then(
    () => null,
    async (thrown: Response) => ({ status: thrown.status, text: await thrown.text() }),
  )

describe.skipIf(!process.env.DATABASE_URL)('saved lists', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let operator: ProductOperator
  const shownTournamentLists = new Set<string>()
  beforeAll(async () => {
    fresh = await freshDatabase()
    operator = new ProductOperator(fresh.database)
    const repository = new ProductRepository(new AccountRepository(fresh.database), operator)
    Object.assign(instance, {
      repository,
      service: new PraetoriumService(
        repository,
        () => Date.now(),
        () => 0,
      ),
      winningLists: { list: async (id: string) => (shownTournamentLists.has(id) ? { list: { id } } : null) },
      battleFactionsFor: async () => [],
      telemetry: { posthog: { capture: () => undefined } },
    })
  })
  afterAll(() => fresh?.close())

  /** A roster of `userId`'s, as its owner saved it. */
  async function roster(userId: string, visibility: 'private' | 'public') {
    const id = randomUUID()
    await operator.saveRoster({
      id,
      userId,
      name: 'Saved list proof',
      catalogueId: 'catalogue-proof',
      detachmentId: null,
      disposition: null,
      limit: 1_000,
      picks: '[]',
      prep: null,
      tags: '[]',
      waivedRules: '[]',
      optionalRules: '[]',
      borrowedDetachmentId: null,
      visibility,
      source: 'editable',
      now: Date.now(),
    })
    return { source: 'community' as const, id }
  }

  /** Saves lists whose source never existed, as stored rows, so a test can choose when each was saved. */
  async function storeSaves(userId: string, saves: { id: string; at: number }[]) {
    await fresh.database.insert(savedLists).values(
      saves.map(({ id, at }) => {
        const listKey = `community:${id}`
        return {
          key: JSON.stringify([userId, listKey]),
          userId,
          listKey,
          list: JSON.stringify({ source: 'community', id }),
          savedAt: BigInt(at),
        }
      }),
    )
  }

  it('pages through lists saved in one instant without repeating or skipping one', async () => {
    const userId = randomUUID()
    const at = Date.now()
    const ids = Array.from({ length: 30 }, (_, index) => `gone-${String(index).padStart(2, '0')}`)
    // Two newer saves first, then 28 from one instant, so the first page ends partway through the tie.
    await storeSaves(userId, [
      ...ids.slice(0, 2).map((id, index) => ({ id, at: at + 2 - index })),
      ...ids.slice(2).map((id) => ({ id, at })),
    ])

    const first = await savedListsPage(userId, null)
    expect(first.nextCursor).toEqual({ at, key: 'community:gone-23' })
    const second = await savedListsPage(userId, first.nextCursor)
    expect(second.nextCursor).toBeNull()
    expect([...first.rows, ...second.rows].map(({ key }) => key)).toEqual(ids.map((id) => `community:${id}`))
  })

  it('shows a list as unavailable, with what was saved, once its source is deleted, made private or hidden', async () => {
    const [owner, reader] = [randomUUID(), randomUUID()]
    const madePrivate = await roster(owner, 'public')
    const deleted = await roster(owner, 'public')
    const hidden: DiscoverList = { source: 'tournament', id: randomUUID().replaceAll('-', '') }
    shownTournamentLists.add(hidden.id)
    for (const list of [hidden, deleted, madePrivate]) await saveList(reader, list)

    expect(await operator.setRosterVisibility(madePrivate.id, owner, 'private', Date.now())).toBe(true)
    await operator.deleteRoster(deleted.id, owner)
    shownTournamentLists.delete(hidden.id)

    // The three saves can share an instant, so the rows are compared in key order.
    const byKey = <Row extends { key: string }>(rows: Row[]) => rows.toSorted((left, right) => (left.key < right.key ? -1 : 1))
    expect(byKey((await savedListsPage(reader, null)).rows)).toEqual(
      byKey([madePrivate, deleted, hidden].map((saved) => ({ source: 'unavailable', key: `${saved.source}:${saved.id}`, saved }))),
    )
  })

  it('refuses to save a list the player cannot open, or a roster of their own', async () => {
    const [owner, reader] = [randomUUID(), randomUUID()]
    const closed = await roster(owner, 'private')
    expect(await refusal(saveList(reader, closed))).toEqual({ status: 404, text: 'That list is no longer available.' })
    expect(await refusal(saveList(owner, await roster(owner, 'public')))).toEqual({
      status: 409,
      text: 'Your own rosters are already under Mine.',
    })
    expect(await savedListKeys(reader)).toEqual([])
    expect(await savedListKeys(owner)).toEqual([])
  })

  it('keeps at most 500 saved lists', async () => {
    const [owner, reader] = [randomUUID(), randomUUID()]
    await storeSaves(
      reader,
      Array.from({ length: 499 }, (_, index) => ({ id: `gone-${index}`, at: index })),
    )
    const last = await roster(owner, 'public')
    const over = await roster(owner, 'public')
    expect(await refusal(saveList(reader, last))).toBeNull()
    expect(await refusal(saveList(reader, over))).toEqual({
      status: 409,
      text: 'You can keep up to 500 saved lists. Remove one first.',
    })
    // Saving one already kept stays a no-op at the cap rather than a refusal.
    expect(await refusal(saveList(reader, last))).toBeNull()
    expect(await savedListKeys(reader)).toHaveLength(500)
  })
})
