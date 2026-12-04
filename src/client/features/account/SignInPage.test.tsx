// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CONNECTION_LOST_MESSAGE } from '../../networkErrors'
import { signInOptionsQuery } from '../../queries'
import { SignInPage } from './SignInPage'

const mocks = vi.hoisted(() => ({ capture: vi.fn() }))
vi.mock('posthog-js', () => ({ posthog: { capture: mocks.capture } }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
const alerts = () => [...document.body.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent).join(' ')
const button = (name: string) =>
  [...document.body.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === name) as HTMLButtonElement

async function render(props: { error?: string; join?: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(signInOptionsQuery().queryKey, { providers: ['google'], passwordReset: true })
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <SignInPage {...props} />
      </QueryClientProvider>,
    ),
  )
}

beforeEach(() => mocks.capture.mockReset())

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it.each([{ join: false }, { join: true }])(
  'offers a password reset to someone whose email already has an account (%o)',
  async ({ join }) => {
    await render({ error: 'account_not_linked', join })

    expect(alerts()).toContain('Forgot password?')
    expect(button('Forgot password?')).toBeDefined()
  },
)

it('stops pointing to Forgot password? once the player switches to the sign-up form, which has none', async () => {
  await render({ error: 'account_not_linked' })

  await act(async () => button('I need an account').click())

  expect(button('Forgot password?')).toBeUndefined()
  expect(alerts()).not.toContain('Forgot password?')
})

it('keeps the email form usable while a provider sign-in starts, and says the connection dropped when it never reaches the server', async () => {
  let dropConnection: (() => void) | undefined
  // The real auth client, so the engine's rejection travels through it as it does in a browser.
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : input.toString()
      return url.includes('/sign-in/social')
        ? new Promise<Response>((_, reject) => (dropConnection = () => reject(new TypeError('Load failed'))))
        : Promise.reject(new Error(`Unexpected request to ${url}`))
    }),
  )
  await render({})

  await act(async () => {
    button('Continue with Google').click()
    await vi.waitFor(() => expect(dropConnection).toBeDefined())
  })
  expect([button('Continue with Google').disabled, button('Sign in').disabled, button('Forgot password?').disabled]).toEqual([
    true,
    false,
    false,
  ])

  await act(async () => {
    dropConnection!()
    await vi.waitFor(() => expect(alerts()).toContain(CONNECTION_LOST_MESSAGE))
  })

  expect(button('Continue with Google').disabled).toBe(false)
  expect(mocks.capture).toHaveBeenCalledWith(
    'account_authentication_failed',
    expect.objectContaining({ method: 'google', reason: 'network' }),
  )
})
