// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CONNECTION_LOST_MESSAGE } from '../../networkErrors'
import { signInOptionsQuery } from '../../queries'
import { SignInPage } from './SignInPage'

const mocks = vi.hoisted(() => ({ capture: vi.fn(), signInOptions: vi.fn() }))
vi.mock('posthog-js', () => ({ posthog: { capture: mocks.capture } }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  signInOptions: mocks.signInOptions,
}))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
const alerts = () => [...document.body.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent).join(' ')
const button = (name: string) =>
  [...document.body.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === name) as HTMLButtonElement

async function render({ verifiedNative = false, ...props }: { error?: string; join?: boolean; verifiedNative?: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(signInOptionsQuery().queryKey, { providers: ['google'], passwordReset: true, verifiedNative })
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

const capturedWaiters = new Map<string, () => void>()
/** Settles once the page captures `event`, the last thing each sign-in attempt does. */
const captured = (event: string) => new Promise<void>((resolve) => capturedWaiters.set(event, resolve))

const type = (id: string, value: string) => {
  const input = document.getElementById(id) as HTMLInputElement
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

type ProviderStart = { drop?: () => void; settled?: boolean; aborted?: boolean; reached: Promise<void> }
let pendingStart: ProviderStart | undefined

/**
 * Answers the real auth client's requests: a provider start stays pending until dropped or aborted, an email sign-in
 * is refused, and a reset request for an email is accepted. `reached` settles once the provider start reaches fetch.
 */
function stubAuthRequests() {
  let reached!: () => void
  const start: ProviderStart = { reached: new Promise((resolve) => (reached = resolve)) }
  pendingStart = start
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (url.includes('/sign-in/social'))
        return new Promise<Response>((_, reject) => {
          start.drop = () => {
            start.settled = true
            reject(new TypeError('Load failed'))
          }
          reached()
          init?.signal?.addEventListener('abort', () => {
            start.settled = start.aborted = true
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
      if (url.includes('/request-password-reset')) {
        const { email } = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as { email?: string }
        return Promise.resolve(
          email
            ? new Response(JSON.stringify({ status: true }), { headers: { 'content-type': 'application/json' } })
            : new Response(JSON.stringify({ message: 'Email is required' }), {
                status: 400,
                headers: { 'content-type': 'application/json' },
              }),
        )
      }
      return Promise.reject(new Error(`Unexpected request to ${url}`))
    }),
  )
  return start
}

beforeEach(() => {
  mocks.capture.mockReset()
  mocks.signInOptions.mockReset()
  mocks.capture.mockImplementation((event: string) => capturedWaiters.get(event)?.())
})

afterEach(async () => {
  // Settles a start a test left pending, so the auth client's reload hold does not outlive it.
  const start = pendingStart
  pendingStart = undefined
  if (start?.drop && !start.settled)
    await act(async () => {
      const failed = captured('account_authentication_failed')
      start.drop!()
      await failed
    })
  capturedWaiters.clear()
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

it.each([
  ['an installed app before the verified one', ['github-auth'], 'Update the app to continue with a provider.'],
  ['an app on a device that cannot prove itself', ['verified-auth-unsupported'], 'Provider sign-in isn’t available in this app.'],
])('offers %s passwords instead of a provider', async (_case, capabilities, note) => {
  vi.stubGlobal('PraetoriumNative', { bridgeVersion: 3, capabilities })
  vi.stubGlobal('ReactNativeWebView', { postMessage: vi.fn() })
  await render({})

  expect(button('Continue with Google')).toBeUndefined()
  expect(document.body.textContent).toContain(
    `${note} Sign in with your password. No password? Choose Forgot password?, or create one in your account on praetorium.gg in a browser.`,
  )
})

it('stops pointing to Forgot password? once the player switches to the sign-up form, which has none', async () => {
  await render({ error: 'account_not_linked' })

  await act(async () => button('I need an account').click())

  expect(button('Forgot password?')).toBeUndefined()
  expect(alerts()).not.toContain('Forgot password?')
})

it('keeps the email form usable while a provider sign-in starts', async () => {
  const start = stubAuthRequests()
  await render({})

  await act(async () => {
    button('Continue with Google').click()
    await start.reached
  })

  expect([button('Continue with Google').disabled, button('Sign in').disabled, button('Forgot password?').disabled]).toEqual([
    true,
    false,
    false,
  ])
})

it('asks a shell that can prove itself to sign in over https once the server verifies it', async () => {
  const postMessage = vi.fn()
  vi.stubGlobal('PraetoriumNative', { bridgeVersion: 3, capabilities: ['verified-auth'] })
  vi.stubGlobal('ReactNativeWebView', { postMessage })
  mocks.signInOptions.mockResolvedValue({ providers: ['google'], passwordReset: true, verifiedNative: true })
  await render({ verifiedNative: true })

  await act(async () => {
    const started = captured('account_authentication_started')
    button('Continue with Google').click()
    await started
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalled())
  })

  expect(JSON.parse(postMessage.mock.calls[0]![0])).toEqual({
    version: 3,
    type: 'native-auth',
    protocol: 'verified',
    action: 'sign-in',
    provider: 'google',
    next: '/',
    requestSignUp: false,
  })
})

it('keeps the providers for an app that can prove itself while the server does not verify it, and signs in once it does', async () => {
  const postMessage = vi.fn()
  vi.stubGlobal('PraetoriumNative', { bridgeVersion: 3, capabilities: ['verified-auth'] })
  vi.stubGlobal('ReactNativeWebView', { postMessage })
  mocks.signInOptions.mockResolvedValue({ providers: ['google'], passwordReset: true, verifiedNative: false })
  await render({ verifiedNative: false })

  await act(async () => {
    button('Continue with Google').click()
    await vi.waitFor(() => expect(mocks.signInOptions).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const paused = alerts()
  const askedWhilePaused = postMessage.mock.calls.length

  mocks.signInOptions.mockResolvedValue({ providers: ['google'], passwordReset: true, verifiedNative: true })
  await act(async () => {
    button('Continue with Google').click()
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalled())
  })

  expect(paused).toContain('Provider sign-in isn’t available in this app right now. Try again later, or sign in with your password.')
  expect(askedWhilePaused).toBe(0)
  expect(JSON.parse(postMessage.mock.calls[0]![0])).toMatchObject({ protocol: 'verified', provider: 'google' })
})

it('offers a retry when a shell that can prove itself cannot read whether the server verifies it', async () => {
  const postMessage = vi.fn()
  vi.stubGlobal('PraetoriumNative', { bridgeVersion: 3, capabilities: ['verified-auth'] })
  vi.stubGlobal('ReactNativeWebView', { postMessage })
  mocks.signInOptions.mockRejectedValue(new TypeError('Load failed'))
  await render({ verifiedNative: true })

  await act(async () => {
    button('Continue with Google').click()
    await vi.waitFor(() => expect(mocks.signInOptions).toHaveBeenCalled())
    // React renders the failure once this act ends; the macrotask lets the rejected read reach the page first.
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  expect(alerts()).toContain(CONNECTION_LOST_MESSAGE)
  expect(postMessage).not.toHaveBeenCalled()
  expect(button('Continue with Google').disabled).toBe(false)
})

it('asks the shell for nothing when the player turns to their password while the server is still answering', async () => {
  stubAuthRequests()
  const postMessage = vi.fn()
  vi.stubGlobal('PraetoriumNative', { bridgeVersion: 3, capabilities: ['verified-auth'] })
  vi.stubGlobal('ReactNativeWebView', { postMessage })
  let answer!: (options: { providers: string[]; passwordReset: boolean; verifiedNative: boolean }) => void
  mocks.signInOptions.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  await render({})

  await act(async () => {
    button('Continue with Google').click()
    await vi.waitFor(() => expect(mocks.signInOptions).toHaveBeenCalled())
  })
  await act(async () => type('email', 'player@example.com'))
  await act(async () => {
    const requested = captured('password_reset_requested')
    button('Forgot password?').click()
    await requested
  })
  await act(async () => {
    answer({ providers: ['google'], passwordReset: true, verifiedNative: true })
    await vi.waitFor(() => expect(button('Continue with Google').disabled).toBe(false))
  })

  expect(postMessage).not.toHaveBeenCalled()
})

it('says the connection dropped when a provider sign-in never reaches the server', async () => {
  const start = stubAuthRequests()
  await render({})
  await act(async () => {
    button('Continue with Google').click()
    await start.reached
  })

  await act(async () => {
    const failed = captured('account_authentication_failed')
    start.drop!()
    await failed
  })

  expect(alerts()).toContain(CONNECTION_LOST_MESSAGE)
  expect(button('Continue with Google').disabled).toBe(false)
  expect(mocks.capture).toHaveBeenCalledWith(
    'account_authentication_failed',
    expect.objectContaining({ method: 'google', reason: 'network' }),
  )
})

it.each([
  { action: 'Sign in', shows: 'Invalid email or password', event: 'account_authentication_failed' },
  { action: 'Forgot password?', shows: 'If that account exists, a reset link has been sent.', event: 'password_reset_requested' },
])('abandons a pending provider sign-in when the player chooses $action instead', async ({ action, shows, event }) => {
  const start = stubAuthRequests()
  await render({})
  await act(async () => {
    button('Continue with Google').click()
    await start.reached
  })

  await act(async () => {
    type('email', 'player@example.test')
    type('password', 'a-long-enough-password')
  })
  await act(async () => {
    const answered = captured(event)
    button(action).click()
    await answered
  })

  expect(document.body.textContent).toContain(shows)
  expect(start.aborted).toBe(true)
  expect(alerts()).not.toContain(CONNECTION_LOST_MESSAGE)
  expect(mocks.capture).not.toHaveBeenCalledWith('account_authentication_failed', expect.objectContaining({ method: 'google' }))
})
