import { expect, it, vi } from 'vitest'
import { flattenAllRosterVariants, onlyThisReleaseServes } from './rosterVariantsFlatten'

it('flattens every player with variants, a page at a time, and adds up what each changed', async () => {
  const pages: Record<string, string[]> = { '': ['player-a', 'player-b'], 'player-b': ['player-c'], 'player-c': [] }
  const flattenRosterVariants = vi.fn(async (userId: string) => ({
    lists: userId === 'player-a' ? 2 : 1,
    tagged: 1,
    untagged: userId === 'player-c' ? 1 : 0,
  }))
  const usersWithRosterVariants = async (after: string) => pages[after] ?? []
  expect(await flattenAllRosterVariants({ usersWithRosterVariants, flattenRosterVariants }, () => 7)).toEqual({
    players: 3,
    lists: 4,
    tagged: 3,
    untagged: 1,
  })
  expect(flattenRosterVariants.mock.calls).toEqual([
    ['player-a', 7],
    ['player-b', 7],
    ['player-c', 7],
  ])
})

it('waits for this release to answer several times in a row and for the old one’s last requests, and gives up when it never does', async () => {
  let now = 0
  const pause = async (ms: number) => {
    now += ms
  }
  const answering = (revisions: string[]) =>
    vi.fn(async () => new Response(null, { headers: { 'x-praetorium-revision': revisions.shift() ?? 'new' } })) as unknown as typeof fetch
  const serves = (request: typeof fetch) =>
    onlyThisReleaseServes({ address: 'https://praetorium.test', revision: 'new', request, pause, clock: () => now })

  const request = answering(['old', 'new', 'new', 'old'])
  expect(await serves(request)).toBe(true)
  // The old release answering again starts the count over.
  expect(request).toHaveBeenCalledTimes(9)
  expect(now).toBe(9 * 2_000 + 2 * 60_000)
  now = 0
  expect(await serves(answering(Array.from({ length: 1_000 }, () => 'old')))).toBe(false)
})
