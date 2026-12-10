import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { catalogueChanges } from '../../core/catalogueChanges'
import type { CatalogueHistoryEntry } from '../../core/catalogueHistory'
import { user } from '../../db/authSchema'
import { freshDatabase } from '../../db/testDatabase'
import { AccountRepository } from '../accountRepository'
import { clearRosterUpdates, savedRosterChangedIds } from './rosters'

const state = vi.hoisted(() => ({
  history: [] as CatalogueHistoryEntry[],
  saved: new Map<string, unknown[]>(),
  accounts: null as AccountRepository | null,
}))
vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder }
})
vi.mock('../rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
vi.mock('../playerSession', () => ({
  requireUserId: async () => 'player',
  forSignedIn: async (_signedOut: unknown, work: (userId: string) => unknown) => work('player'),
}))
vi.mock('../app', () => ({
  app: () => ({
    catalogueHistoryFor: async () => state.history,
    // The stored mark, read and written through the real repository.
    repository: {
      rosterUpdatesSeenAt: (userId: string) => state.accounts!.rosterUpdatesSeenAt(userId),
      clearRosterUpdates: (userId: string, at: number) => state.accounts!.clearRosterUpdates(userId, at),
    },
    service: { rosterService: { savedRosters: async (userId: string) => state.saved.get(userId) ?? [] } },
  }),
}))

const squadPriced = (recordedAt: number, from: number, to: number): CatalogueHistoryEntry => ({
  from: 'earlier',
  revisions: {},
  recordedAt,
  changes: catalogueChanges(
    { datasheets: [{ catalogueId: 'cat', faction: 'Test', id: 'squad', name: 'Squad', points: from, costs: [] }], detachments: [] },
    { datasheets: [{ catalogueId: 'cat', faction: 'Test', id: 'squad', name: 'Squad', points: to, costs: [] }], detachments: [] },
  ),
})
const list = (id: string, updatedAt: number) => ({
  id,
  catalogueId: 'cat',
  detachmentIds: [],
  limit: 1_000,
  picks: [{ entryId: 'squad' }],
  updatedAt,
  waivedRules: [],
})
const changed = savedRosterChangedIds as unknown as () => Promise<string[]>
const gotIt = clearRosterUpdates as unknown as (request: { data: { ids: string[] } }) => Promise<string[]>

describe.skipIf(!process.env.DATABASE_URL)('the data update notice', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
    state.accounts = new AccountRepository(fresh.database)
    const now = new Date()
    await fresh.database
      .insert(user)
      .values(
        ['player', 'other'].map((id) => ({
          id,
          name: id,
          email: `${id}@example.com`,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        })),
      )
  })
  afterAll(() => fresh?.close())

  it('clears only what it showed, never moves back, and comes back for the next update that changes a list', async () => {
    const accounts = state.accounts!
    state.saved.set('player', [list('early', 100), list('middle', 250), list('late', 500)])
    state.history = [squadPriced(200, 70, 80)]
    const shown = await changed()
    // Recorded while the notice sat open, it changes a list the notice did not show.
    state.history = [...state.history, squadPriced(300, 80, 90)]
    const unseen = await gotIt({ data: { ids: shown } })
    const keptAt = await accounts.rosterUpdatesSeenAt('player')
    const left = await gotIt({ data: { ids: unseen } })
    const cleared = await changed()
    // It puts the early list back at the points it was saved with, so counted from its save, not the clear, it reads unchanged.
    state.history = [...state.history, squadPriced(400, 90, 70)]
    const nextUpdate = await changed()
    await accounts.clearRosterUpdates('player', 200)

    expect({
      shown,
      unseen,
      keptAt,
      left,
      cleared,
      nextUpdate,
      seenAt: await accounts.rosterUpdatesSeenAt('player'),
      otherSeenAt: await accounts.rosterUpdatesSeenAt('other'),
    }).toEqual({
      shown: ['early'],
      unseen: ['early', 'middle'],
      keptAt: null,
      left: [],
      cleared: [],
      nextUpdate: ['early', 'middle'],
      seenAt: 300,
      otherSeenAt: null,
    })
  })
})
