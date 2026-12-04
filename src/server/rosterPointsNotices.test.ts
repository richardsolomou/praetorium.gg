import { expect, it, vi } from 'vitest'
import { noticeRosterPointsChanges } from './rosterPointsNotices'

const priced = vi.hoisted(() => [] as string[])
vi.mock('./app', () => ({
  app: () => ({ factionIndexFor: async () => ({ revision: 'r1' }), loadsOnDemand: (id: string) => id.startsWith('older~') }),
}))
vi.mock('./rosterPersistence', () => ({ rosterFromRow: (row: { id: string; catalogueId: string }) => row }))
vi.mock('./rosterPrices', () => ({
  cachedRosterAssessmentsFor: async (rosters: { catalogueId: string }[]) => {
    priced.push(...rosters.map((roster) => roster.catalogueId))
    return rosters.map(() => ({ points: null }))
  },
}))

it('leaves lists on an earlier rules version unpriced', async () => {
  const rows = [
    { id: 'current', catalogueId: 'marines', userId: 'u' },
    { id: 'older', catalogueId: 'older~marines', userId: 'u' },
  ]
  const repository = { pushRosters: async () => ({ rosters: rows, next: null }), replaceRosterPointsMarks: async () => [] }
  await noticeRosterPointsChanges(repository as never, { notify: () => {} } as never)
  expect(priced).toEqual(['marines'])
})
