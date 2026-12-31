// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { posthog, type CaptureResult } from 'posthog-js'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import { supportIdentity } from '../../functions'
import { meKey } from '../../queries/queryKeys'
import { SupportIdentity } from './support'

// The build the browser gets, which keeps the method names the stand-in below answers; the full one minifies them.
vi.mock('posthog-js', () => import('posthog-js/dist/module.slim.js'))
vi.mock('../../functions', () => ({ supportIdentity: vi.fn() }))
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const sent: CaptureResult[] = []
posthog.init('phc_test', {
  persistence: 'memory',
  person_profiles: 'identified_only',
  opt_out_useragent_filter: true,
  advanced_disable_flags: true,
  disable_external_dependency_loading: true,
  disable_session_recording: true,
  autocapture: false,
  capture_pageview: false,
  before_send: (event) => {
    if (event) sent.push(event)
    return null
  },
})
;(posthog as unknown as { conversations: unknown }).conversations = {
  isAvailable: () => true,
  reset: () => {},
  _onIdentityChanged: () => {},
}

/** Each test signs in another account, because the proof outlives a render as it outlives a page change. */
async function openAs(id: string) {
  vi.mocked(supportIdentity).mockResolvedValue({ distinctId: id, hash: 'proof' })
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  client.setQueryData(meKey(), { id })
  const root = createRoot(document.createElement('div'))
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <SupportIdentity />
      </QueryClientProvider>,
    ),
  )
  await vi.waitFor(() => expect(posthog.config.identity_distinct_id).toBe(id))
  await act(async () => root.unmount())
}

const aliases = () => sent.filter(({ event }) => event === '$create_alias')

beforeEach(() => {
  posthog.reset()
  sent.length = 0
})

it('moves a browser proven before anything identified it to the account', async () => {
  const visitor = posthog.get_distinct_id()
  await openAs('fresh')

  expect(posthog.get_distinct_id()).toBe('fresh')
  expect(sent.find(({ event }) => event === '$identify')?.properties).toMatchObject({ distinct_id: 'fresh', $anon_distinct_id: visitor })
  expect(aliases()).toEqual([])
})

it('repairs a browser an earlier visit left on its visitor ID', async () => {
  posthog.alias('stuck')
  posthog.identify('stuck')
  expect(posthog.get_distinct_id()).not.toBe('stuck')
  sent.length = 0
  await openAs('stuck')

  expect(posthog.get_distinct_id()).toBe('stuck')
  expect(aliases()).toEqual([])
})

it('never joins two accounts that sign in on the same browser', async () => {
  posthog.identify('first-account')
  sent.length = 0
  await openAs('second-account')

  expect(posthog.get_distinct_id()).toBe('second-account')
  expect(sent.filter(({ properties }) => JSON.stringify(properties).includes('first-account'))).toEqual([])
})
