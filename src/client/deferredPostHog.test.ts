// @vitest-environment happy-dom
import type { PostHog } from 'posthog-js'
import { expect, it, vi } from 'vitest'
import { connectPostHog, posthog } from './deferredPostHog'

vi.mock('../contracts/posthog', async (importOriginal) => {
  const contracts = await importOriginal<typeof import('../contracts/posthog')>()
  return { ...contracts, bundledPostHog: contracts.postHogEnvironment({ projectToken: 'phc_test', host: 'http://127.0.0.1:9' }) }
})

it('replays the calls made before the SDK arrived in order, each on the page it came from', () => {
  const calls: unknown[][] = []
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      void calls.push([name, ...args])
  window.history.replaceState(null, '', '/rosters?gclid=ad')
  expect(posthog.capture('roster_opened', { units: 3 })).toMatchObject({ event: 'roster_opened' })
  posthog.identify('player')
  window.history.replaceState(null, '', '/battles')
  posthog.capture('battle_opened')

  connectPostHog({ capture: record('capture'), identify: record('identify') } as unknown as PostHog)

  expect(calls).toEqual([
    [
      'capture',
      'roster_opened',
      { $current_url: `${window.location.origin}/rosters`, $pathname: '/rosters', units: 3 },
      { timestamp: expect.any(Date) },
    ],
    ['identify', 'player'],
    ['capture', 'battle_opened', {}, { timestamp: expect.any(Date) }],
  ])
  posthog.capture('now')
  expect(calls.at(-1)).toEqual(['capture', 'now'])
})
