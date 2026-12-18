import { expect, it, vi } from 'vitest'
import { homeGroups } from '../functions'

const mocks = vi.hoisted(() => ({
  homeGroups: vi.fn(async () => []),
  factions: [{ id: 'necrons', slug: 'necrons', displayName: 'Necrons', icon: null }],
}))
vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder, createServerOnlyFn: (work: unknown) => work, createIsomorphicFn: builder }
})
vi.mock('../rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
vi.mock('../app', () => ({
  app: () => ({ service: { groupResultsService: { homeGroups: mocks.homeGroups } }, battleFactionsFor: async () => mocks.factions }),
}))
vi.mock('../playerSession', async (original) => ({
  ...(await original<typeof import('../playerSession')>()),
  requireUserId: async () => 'player-1',
}))

it('sums up the reader’s groups with the armies the catalogue names, so a group’s line can show them', async () => {
  await (homeGroups as unknown as (input: { data: unknown }) => Promise<unknown>)({ data: { tokens: ['group'] } })
  expect(mocks.homeGroups).toHaveBeenCalledWith(['group'], 'player-1', mocks.factions)
})
