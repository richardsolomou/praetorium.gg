import { expect, it, vi } from 'vitest'
import { noticeRosterPointsChanges } from './rosterPointsNotices'

const priced = vi.hoisted(() => [] as string[])
/** Each rules version's prices revision now: `older` was corrected since its lists were marked, `steady` was not. */
const prices: Record<string, string> = { current: 'current-prices', older: 'older-corrected', steady: 'steady-prices', next: 'next-prices' }
vi.mock('./app', () => ({
  app: () => ({
    factionIndexFor: async () => ({
      revision: 'r1',
      factions: [
        { isDefault: true, edition: { id: 'current', status: 'released' } },
        { isDefault: false, edition: { id: 'older', status: 'released' } },
        { isDefault: false, edition: { id: 'steady', status: 'released' } },
        { isDefault: false, edition: { id: 'next', status: 'preview' } },
      ],
    }),
    pricesRevision: (catalogueId: string) => prices[catalogueId.split('~')[0]!] ?? prices.current!,
  }),
}))
vi.mock('./rosterPersistence', () => ({ rosterFromRow: (row: { id: string; catalogueId: string }) => ({ ...row, updatedAt: 1 }) }))
vi.mock('./rosterPrices', () => ({
  cachedRosterAssessmentsFor: async (rosters: { catalogueId: string }[]) => {
    priced.push(...rosters.map((roster) => roster.catalogueId))
    return rosters.map(() => ({ points: 1_000 }))
  },
}))

it('reprices a list on an earlier rules version only once a correction moved its prices revision past its mark', async () => {
  const rows = [
    { id: 'current', catalogueId: 'marines', userId: 'u', name: 'Current' },
    { id: 'older', catalogueId: 'older~marines', userId: 'u', name: 'Older' },
    { id: 'steady', catalogueId: 'steady~marines', userId: 'u', name: 'Steady' },
    { id: 'next', catalogueId: 'next~marines', userId: 'u', name: 'Next' },
  ]
  const marks = [
    { rosterId: 'older', revision: 'older-before' },
    { rosterId: 'steady', revision: 'steady-prices' },
  ]
  const stored: { rosterId: string; revision: string }[] = []
  const repository = {
    pushRosters: async () => ({ rosters: rows, marks, next: null }),
    replaceRosterPointsMarks: async (_revision: string, replaced: { rosterId: string; revision: string }[]) => {
      stored.push(...replaced.map(({ rosterId, revision }) => ({ rosterId, revision })))
      return []
    },
  }
  await noticeRosterPointsChanges(repository as never, { notify: () => {} })
  expect({ priced, stored }).toEqual({
    priced: ['marines', 'older~marines', 'next~marines'],
    stored: [
      { rosterId: 'current', revision: 'current-prices' },
      { rosterId: 'older', revision: 'older-corrected' },
      { rosterId: 'next', revision: 'next-prices' },
    ],
  })
})
