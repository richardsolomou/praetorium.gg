import { beforeEach, expect, it, vi } from 'vitest'
import {
  adminLeaderboardChecks,
  adminLeaderboardExclusions,
  heldCollectionPhotos,
  rankBattleAsAdmin,
  rankPlayerAsAdmin,
  reviewBattleAsAdmin,
} from './admin'

vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder }
})
vi.mock('../rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
const { requireAdmin, adminLeaderboardService } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  adminLeaderboardService: { checks: vi.fn(), exclusions: vi.fn(), rankBattle: vi.fn(), rankPlayer: vi.fn(), reviewBattle: vi.fn() },
}))
vi.mock('../playerSession', () => ({ requireAdmin }))
beforeEach(() => void requireAdmin.mockResolvedValue('admin'))
vi.mock('../app', () => ({
  app: () => ({
    service: { adminLeaderboardService },
    collectionPhotos: { held: async () => [{ id: 'photo', entryId: 'warriors' }] },
    // As without the tree: the simulator's shelves hold only what VS Data defines, and the collection files every datasheet.
    collectionUnitsFor: async () => [
      { catalogueId: 'necrons', name: 'Necrons', units: [{ id: 'warriors', slug: 'necron-warriors', name: 'Necron Warriors' }] },
    ],
    combatUnitsFor: async () => [
      {
        catalogueId: 'necrons',
        name: 'Necrons',
        units: [{ id: 'vs-only-scarabs', slug: 'canoptek-scarab-swarms', name: 'Canoptek Scarab Swarms', vs: { pick: 'scarabs' } }],
      },
    ],
  }),
}))

it('names a held photo’s datasheet as the collection files it', async () => {
  const held = heldCollectionPhotos as unknown as () => Promise<unknown>
  expect(await held()).toEqual([
    {
      id: 'photo',
      entryId: 'warriors',
      name: 'Necron Warriors',
      sheet: { catalogueId: 'necrons', slug: 'necron-warriors', faction: 'Necrons' },
    },
  ])
})

it('refuses anyone but an administrator what is kept off the leaderboard, before reading or changing it', async () => {
  requireAdmin.mockRejectedValue(new Response('admin access required', { status: 403 }))
  const calls = [
    [adminLeaderboardChecks, { page: 0 }],
    [adminLeaderboardExclusions, undefined],
    [rankBattleAsAdmin, { battle: 'token', counts: false }],
    [reviewBattleAsAdmin, { battle: 'token', reasons: ['short-game'] }],
    [rankPlayerAsAdmin, { userId: 'player', counts: true }],
  ] as unknown as [(input: { data: unknown }) => Promise<unknown>, unknown][]
  for (const [call, data] of calls) await expect(call({ data })).rejects.toMatchObject({ status: 403 })
  for (const work of Object.values(adminLeaderboardService)) expect(work).not.toHaveBeenCalled()
})
