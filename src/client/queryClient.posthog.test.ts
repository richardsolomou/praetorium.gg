// @vitest-environment happy-dom
// @vitest-environment-options {"url": "http://127.0.0.1:9/"}
import { posthog, type CaptureResult } from 'posthog-js'
import { expect, it, vi } from 'vitest'
import { HttpStatusError } from './networkErrors'
import { createQueryClient } from './queryClient'
import { startPostHog } from './posthog'

// The build resolves both SDKs to their slim entries (vite.config.ts), which the app's extension classes are made for.
vi.mock('posthog-js', () => import('posthog-js/dist/module.slim.js'))
vi.mock('@posthog/react', () => import('@posthog/react/slim'))

// A production build sets PostHog up as the page loads; its requests go to a closed port, and the test reads events as
// PostHog captures them instead.
vi.mock('../contracts/posthog', async (importOriginal) => {
  const contracts = await importOriginal<typeof import('../contracts/posthog')>()
  return {
    ...contracts,
    bundledPostHog: contracts.postHogEnvironment({ projectToken: 'phc_query_test', host: 'http://127.0.0.1:9' }),
  }
})

it('counts each read that keeps failing once PostHog accepts it, until it loads again', async () => {
  // happy-dom reports itself as automated, which PostHog drops as a bot.
  Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => false })
  await startPostHog()
  // PostHog declines the first failure, as its rate limit does.
  let declined = false
  posthog.set_config({
    before_send: (event) => {
      if (event?.event !== 'query_load_failed' || declined) return event
      declined = true
      return null
    },
  })
  const sent: CaptureResult[] = []
  const stopListening = posthog.on('eventCaptured', (event: CaptureResult) => {
    if (event.event === 'query_load_failed') sent.push(event)
  })
  const client = createQueryClient()
  const read = (roster: string, answer: () => Promise<string>) =>
    client.query({ queryKey: ['roster-access', roster], queryFn: answer, retry: false, staleTime: 0 }).catch(() => {})
  const refused = () => Promise.reject(new HttpStatusError('Roster unavailable', 502))

  await read('first', refused)
  expect(sent).toHaveLength(0)
  await read('first', refused)
  expect(sent).toHaveLength(1)
  await read('first', refused)
  expect(sent).toHaveLength(1)
  // Another roster's read shares the event name but keeps its own streak.
  await read('second', refused)
  expect(sent).toHaveLength(2)
  await read('first', () => Promise.resolve('loaded'))
  await read('first', refused)
  expect(sent).toHaveLength(3)
  await read('second', refused)
  expect(sent).toHaveLength(3)
  stopListening()
  client.clear()

  expect(sent.map(({ properties }) => [properties.query, properties.status])).toEqual([
    ['roster-access', 502],
    ['roster-access', 502],
    ['roster-access', 502],
  ])
})
