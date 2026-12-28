import { expect, it, vi } from 'vitest'
import { flattenAllRosterVariants, onlyThisReleaseServes, rosterVariantsFlattenJob } from './rosterVariantsFlatten'

/** Players still holding variants, in id order, a page of two at a time; a flatten that succeeds takes its player off. */
function grouped(players: string[], fails: (userId: string) => boolean = () => false) {
  const left = new Set(players)
  const flattenRosterVariants = vi.fn(async (userId: string) => {
    if (fails(userId)) throw new Error(`could not flatten ${userId}`)
    left.delete(userId)
    return { lists: userId === 'player-a' ? 2 : 1, tagged: 1, untagged: userId === 'player-c' ? 1 : 0 }
  })
  const usersWithRosterVariants = async (after: string) =>
    [...left]
      .toSorted()
      .filter((userId) => userId > after)
      .slice(0, 2)
  return { left, repository: { usersWithRosterVariants, flattenRosterVariants } }
}

it('flattens every player with variants, a page at a time, until a fresh pass finds nobody left', async () => {
  const { repository } = grouped(['player-a', 'player-b', 'player-c'])
  expect(await flattenAllRosterVariants(repository, () => 7)).toEqual({
    players: 3,
    lists: 4,
    tagged: 3,
    untagged: 1,
    done: true,
    failed: 0,
    error: undefined,
  })
  expect(repository.flattenRosterVariants.mock.calls).toEqual([
    ['player-a', 7],
    ['player-b', 7],
    ['player-c', 7],
  ])
})

it('passes over a player whose flatten fails and tries them again, saying how many still fail', async () => {
  let tries = 0
  const once = grouped(['player-a', 'player-b', 'player-c'], (userId) => userId === 'player-b' && tries++ === 0)
  expect(await flattenAllRosterVariants(once.repository)).toMatchObject({ players: 3, done: true, failed: 0 })
  expect(once.left.size).toBe(0)

  const always = grouped(['player-a', 'player-b', 'player-c'], (userId) => userId === 'player-b')
  const result = await flattenAllRosterVariants(always.repository, Date.now, 3)
  expect(result).toMatchObject({ players: 2, done: false, failed: 1 })
  expect(String(result.error)).toContain('player-b')
  // Each pass still reached the players after the one failing.
  expect(always.repository.flattenRosterVariants.mock.calls.map(([userId]) => userId)).toEqual([
    'player-a',
    'player-b',
    'player-c',
    'player-b',
    'player-b',
  ])
})

it('runs the job once at a time, says when a run finished even with nothing to change, and stops once nobody is left', async () => {
  const { repository } = grouped([])
  const log = vi.fn()
  const report = vi.fn()
  const servesAlone = vi.fn(async () => true)
  const job = rosterVariantsFlattenJob(repository, { servesAlone, log, report })
  await Promise.all([job(), job()])
  expect(log.mock.calls).toEqual([[{ event: 'roster_variants_flattened', players: 0, lists: 0, tagged: 0, untagged: 0, done: true }]])
  await job()
  expect(log).toHaveBeenCalledTimes(1)
  expect(report).not.toHaveBeenCalled()
})

it('reports players still failing on every run, and waits for the older release only until it has gone', async () => {
  const { left, repository } = grouped(['player-a', 'player-b'], (userId) => userId === 'player-b')
  const report = vi.fn()
  const servesAlone = vi.fn(async () => true)
  const job = rosterVariantsFlattenJob(repository, { servesAlone, log: () => {}, report })
  await job()
  await job()
  expect(report.mock.calls.map(([record]) => (record as { event: string; players: number }).players)).toEqual([1, 1])
  expect(report.mock.calls.every(([record]) => (record as { event: string }).event === 'roster_variants_flatten_failed')).toBe(true)
  expect(servesAlone).toHaveBeenCalledTimes(1)
  expect([...left]).toEqual(['player-b'])
})

it('leaves the flatten for a later run while the older release still serves', async () => {
  const { repository } = grouped(['player-a'])
  const report = vi.fn()
  let asked = 0
  const servesAlone = async () => ++asked > 1
  const job = rosterVariantsFlattenJob(repository, { servesAlone, log: () => {}, report })
  await job()
  expect(report).toHaveBeenCalledWith({ event: 'roster_variants_flatten_skipped' }, 'warn')
  expect(repository.flattenRosterVariants).not.toHaveBeenCalled()
  await job()
  expect(repository.flattenRosterVariants).toHaveBeenCalledTimes(1)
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
