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

/** Flushes React between polls, since a render queued inside an `act` callback only lands when it returns. */
const settle = (check: () => void) =>
  vi.waitFor(async () => {
    await act(async () => {})
    check()
  })

const type = (id: string, value: string) => {
  const input = document.getElementById(id) as HTMLInputElement
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/**
 * Answers the real auth client's requests: a provider start stays pending until dropped or aborted, and an email
 * sign-in is refused.
 */
function stubAuthRequests() {
  const start: { drop?: () => void; aborted?: boolean } = {}
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (url.includes('/sign-in/social'))
        return new Promise<Response>((_, reject) => {
          start.drop = () => reject(new TypeError('Load failed'))
          init?.signal?.addEventListener('abort', () => {
            start.aborted = true
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
      if (url.includes('/sign-in/email'))
        return Promise.resolve(
          new Response(JSON.stringify({ code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          }),
        )
      return Promise.reject(new Error(`Unexpected request to ${url}`))
    }),
  )
  return start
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

it('keeps the email form usable while a provider sign-in starts', async () => {
  const start = stubAuthRequests()
  await render({})

  await act(async () => button('Continue with Google').click())
  await settle(() => expect(start.drop).toBeDefined())

  expect([button('Continue with Google').disabled, button('Sign in').disabled, button('Forgot password?').disabled]).toEqual([
    true,
    false,
    false,
  ])
})

it('says the connection dropped when a provider sign-in never reaches the server', async () => {
  const start = stubAuthRequests()
  await render({})
  await act(async () => button('Continue with Google').click())
  await settle(() => expect(start.drop).toBeDefined())

  await act(async () => start.drop!())

  await settle(() => expect(alerts()).toContain(CONNECTION_LOST_MESSAGE))
  expect(button('Continue with Google').disabled).toBe(false)
  expect(mocks.capture).toHaveBeenCalledWith(
    'account_authentication_failed',
    expect.objectContaining({ method: 'google', reason: 'network' }),
  )
})

it('abandons a pending provider sign-in when the player signs in with email instead', async () => {
  const start = stubAuthRequests()
  await render({})
  await act(async () => button('Continue with Google').click())
  await settle(() => expect(start.drop).toBeDefined())

  await act(async () => {
    type('email', 'player@example.test')
    type('password', 'a-long-enough-password')
  })
  await act(async () => button('Sign in').click())

  await settle(() => expect(alerts()).toContain('Invalid email or password'))
  expect(start.aborted).toBe(true)
  expect(alerts()).not.toContain(CONNECTION_LOST_MESSAGE)
  expect(mocks.capture).not.toHaveBeenCalledWith('account_authentication_failed', expect.objectContaining({ method: 'google' }))
})
