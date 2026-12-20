// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { accountMethodsQuery, mcpConnectionsQuery, signInOptionsQuery } from '../../queries'
import { AccountSecurity } from './AccountSecurity'

const mocks = vi.hoisted(() => ({ signInOptions: vi.fn() }))
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: ReactNode }) => <a href="/docs">{children}</a>,
}))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  signInOptions: mocks.signInOptions,
}))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
const text = () => document.body.textContent ?? ''
const linkButton = () => [...document.body.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === 'Link')

/** The account screen of a player with a password and Google configured but not linked, as `verifiedNative` was last read. */
async function render(verifiedNative: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(accountMethodsQuery().queryKey, {
    linked: ['credential'],
    availableProviders: ['google'],
    emailDelivery: false,
    emailVerified: true,
  })
  client.setQueryData(mcpConnectionsQuery().queryKey, [])
  client.setQueryData(signInOptionsQuery().queryKey, { providers: ['google'], passwordReset: true, verifiedNative })
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AccountSecurity me={{ email: 'player@example.test', twoFactorEnabled: false }} preferences={null} />
      </QueryClientProvider>,
    ),
  )
}

/** Taps Link and waits until the page has read `signInOptions` and rendered its answer. */
async function tapLink() {
  await act(async () => {
    const reads = mocks.signInOptions.mock.calls.length
    linkButton()!.click()
    await vi.waitFor(() => expect(mocks.signInOptions.mock.calls.length).toBe(reads + 1))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

// A block body: a function `beforeEach` returns is a cleanup Vitest calls after the test, and `mockReset` returns the mock.
beforeEach(() => {
  mocks.signInOptions.mockReset()
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it.each([
  ['an installed app before the verified one', ['github-auth'], 'Update the app to link it.'],
  ['an app on a device that cannot prove itself', ['verified-auth-unsupported'], 'Link it on the website.'],
])('tells %s where to link a provider instead of offering Link', async (_case, capabilities, note) => {
  vi.stubGlobal('PraetoriumNative', { bridgeVersion: 3, capabilities })
  vi.stubGlobal('ReactNativeWebView', { postMessage: vi.fn() })
  await render(true)

  expect(linkButton()).toBeUndefined()
  expect(text()).toContain(note)
})

it('keeps Link for an app that can prove itself while the server does not verify it, and links once it does', async () => {
  const postMessage = vi.fn()
  vi.stubGlobal('PraetoriumNative', { bridgeVersion: 3, capabilities: ['verified-auth'] })
  vi.stubGlobal('ReactNativeWebView', { postMessage })
  mocks.signInOptions.mockResolvedValue({ providers: ['google'], passwordReset: true, verifiedNative: false })
  await render(false)

  await tapLink()
  const paused = text()
  const askedWhilePaused = postMessage.mock.calls.length
  mocks.signInOptions.mockResolvedValue({ providers: ['google'], passwordReset: true, verifiedNative: true })
  await tapLink()

  expect(paused).toContain(
    'Linking a provider isn’t available in this app right now. Try again later, or link it on praetorium.gg in a browser.',
  )
  expect(askedWhilePaused).toBe(0)
  expect(JSON.parse(postMessage.mock.calls[0]![0])).toMatchObject({ protocol: 'verified', action: 'link', provider: 'google' })
  expect(text()).not.toContain('Linking a provider isn’t available')
})

it('offers a retry when an app that can prove itself cannot read whether the server verifies it', async () => {
  const postMessage = vi.fn()
  vi.stubGlobal('PraetoriumNative', { bridgeVersion: 3, capabilities: ['verified-auth'] })
  vi.stubGlobal('ReactNativeWebView', { postMessage })
  mocks.signInOptions.mockRejectedValue(new TypeError('Load failed'))
  await render(true)

  await tapLink()

  expect(text()).toContain('Secure provider linking could not start. Try again.')
  expect(postMessage).not.toHaveBeenCalled()
  expect(linkButton()).toBeDefined()
})
