// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

const { registerThisDevice, useSession } = vi.hoisted(() => ({
  registerThisDevice: vi.fn(async () => ({ status: 'granted' })),
  useSession: vi.fn(),
}))

vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === 'me' ? { id: 'player-1', impersonatedBy: null } : { available: true, webPushKey: undefined },
  }),
}))
vi.mock('../../queries', () => ({ meQuery: () => ({ queryKey: ['me'] }), notificationSettingsQuery: () => ({ queryKey: ['settings'] }) }))
vi.mock('../../authClient', () => ({ authClient: { useSession } }))
vi.mock('../../nativeBridge', () => ({ supportsNativePush: () => true }))
vi.mock('../../pushNotifications', () => ({ registerThisDevice }))
vi.mock('../../webPush', () => ({ supportsWebPush: () => false, syncThisBrowser: vi.fn() }))
vi.mock('posthog-js', () => ({ posthog: { captureException: vi.fn() } }))

const { NativePushRegistration } = await import('./NativePushRegistration')

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined

async function render(sessionId: string | undefined) {
  useSession.mockReturnValue({ data: sessionId ? { session: { id: sessionId } } : null, isPending: !sessionId })
  root ??= createRoot(document.createElement('div'))
  await act(async () => root?.render(<NativePushRegistration />))
}

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  vi.clearAllMocks()
})

it('binds the device once the session is known, and again when a password change replaces the session', async () => {
  await render(undefined)
  expect(registerThisDevice).not.toHaveBeenCalled()
  await render('session-1')
  await render('session-1')
  expect(registerThisDevice.mock.calls).toEqual([[false]])
  await render('session-2')
  expect(registerThisDevice.mock.calls).toEqual([[false], [false]])
})
