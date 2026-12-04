// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CONNECTION_LOST_MESSAGE } from '../../networkErrors'
import { signInOptionsQuery } from '../../queries'
import { SignInPage } from './SignInPage'

const mocks = vi.hoisted(() => ({ social: vi.fn(), capture: vi.fn() }))
vi.mock('../../authClient', () => ({ authClient: { signIn: { social: mocks.social } }, authRedirectUrl: () => null }))
vi.mock('posthog-js', () => ({ posthog: { capture: mocks.capture } }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
const alerts = () => [...document.body.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent)

async function render(props: { error?: string }) {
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

beforeEach(() => {
  mocks.social.mockReset()
  mocks.capture.mockReset()
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
})

it('offers a password reset to someone whose email already has an account', async () => {
  await render({ error: 'account_not_linked' })

  expect(alerts().join(' ')).toContain('Forgot password?')
})

it('says the connection dropped when a provider sign-in never reaches the server', async () => {
  mocks.social.mockRejectedValue(new TypeError('Load failed'))
  await render({})

  const google = [...document.body.querySelectorAll('button')].find((button) => button.textContent?.includes('Continue with Google'))
  await act(async () => google!.click())

  expect(alerts()).toContain(CONNECTION_LOST_MESSAGE)
  expect(mocks.capture).toHaveBeenCalledWith(
    'account_authentication_failed',
    expect.objectContaining({ method: 'google', reason: 'network' }),
  )
})
