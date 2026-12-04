// @vitest-environment happy-dom
import { PostHogProvider } from '@posthog/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { PostHogIdentity } from '../../postHogIdentity'
import { meKey, supportIdentityKey } from '../../queries/queryKeys'
import { SupportIdentity } from './support'

type SessionState = { data: { user: { id: string } } | null; isPending: boolean }

const useSession = vi.hoisted(() => {
  // The SDK reads its remote config over the network as it starts; nothing here should leave the process.
  vi.stubGlobal('fetch', async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }))
  return vi.fn<() => SessionState>()
})
vi.mock('../../authClient', () => ({ authClient: { useSession } }))
vi.mock('../../functions', () => ({ supportIdentity: vi.fn() }))
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Every event the SDK would have sent, kept here instead of sent. */
const sent: { event: string; properties: Record<string, unknown> }[] = []
const aliasedFrom = () => sent.filter(({ event }) => event === '$create_alias').map(({ properties }) => properties.distinct_id)
/** The account Support would read conversations as; the SDK keeps it in its config without a getter. */
const supportAccount = () => ('identity_distinct_id' in posthog.config ? posthog.config.identity_distinct_id : undefined)

beforeAll(() => {
  posthog.init('test-token', {
    api_host: 'https://posthog.test',
    persistence: 'memory',
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    // happy-dom's user agent reads as a bot, whose events the SDK drops before `before_send` sees them.
    opt_out_useragent_filter: true,
    before_send: (event) => {
      sent.push(event)
      return null
    },
  })
})

beforeEach(() => {
  posthog.reset()
  posthog.clearIdentity()
  sent.length = 0
})

/** Renders the identity components as AppShell does, with the account and its Support proof already answered. */
async function renderShell(account: string) {
  const client = new QueryClient()
  client.setQueryData(meKey(), { id: account })
  client.setQueryData(supportIdentityKey(account), { distinctId: account, hash: 'hash' })
  const root = createRoot(document.createElement('div'))
  const render = (session: SessionState) => {
    useSession.mockReturnValue(session)
    return act(async () =>
      root.render(
        <PostHogProvider client={posthog}>
          <QueryClientProvider client={client}>
            <PostHogIdentity />
            <SupportIdentity />
          </QueryClientProvider>
        </PostHogProvider>,
      ),
    )
  }
  return { render, unmount: () => act(async () => root.unmount()) }
}

// Each test proves its own account: `SupportIdentity` remembers the one it proved for as long as the page lives.
it('proves the account to Support without merging the person the browser was before, when the session answers last', async () => {
  // As after an administrator's view-as ends: the browser is still the administrator when the account and proof arrive.
  posthog.identify('administrator')
  const shell = await renderShell('player')

  await shell.render({ data: null, isPending: true })
  await shell.render({ data: { user: { id: 'player' } }, isPending: false })

  expect(aliasedFrom()).not.toContain('administrator')
  expect(supportAccount()).toBe('player')
  await shell.unmount()
})

it('proves a returning account before its session answers', async () => {
  posthog.identify('returning')
  posthog.clearIdentity()
  const shell = await renderShell('returning')

  await shell.render({ data: null, isPending: true })

  expect(supportAccount()).toBe('returning')
  await shell.unmount()
})

it('proves an account whose browser an earlier version aliased before identifying it', async () => {
  // Earlier versions could prove Support before identifying, and `identify` then keeps the browser's anonymous distinct
  // id behind the alias, so only `$user_id` says the browser is the account.
  posthog.setIdentity('aliased', 'hash')
  posthog.identify('aliased')
  posthog.clearIdentity()
  const shell = await renderShell('aliased')

  await shell.render({ data: null, isPending: true })

  expect(supportAccount()).toBe('aliased')
  await shell.unmount()
})
