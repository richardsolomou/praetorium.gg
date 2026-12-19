import { beforeEach, expect, it, vi } from 'vitest'
import type { NativePushAnswer } from '../contracts/nativeBridge'

const functions = vi.hoisted(() => ({ registerPushDevice: vi.fn(), unregisterPushDevice: vi.fn() }))
const shell = vi.hoisted(() => ({ answer: null as NativePushAnswer | null }))
vi.mock('./functions', () => functions)
vi.mock('./nativeBridge', () => ({ requestNativePush: async () => shell.answer, syncNativeNotices: () => true }))
vi.mock('posthog-js', () => ({ posthog: { capture: () => undefined } }))

const { registerThisDevice } = await import('./pushNotifications')

beforeEach(() => {
  functions.registerPushDevice.mockReset()
  functions.unregisterPushDevice.mockReset().mockResolvedValue(null)
})

it('binds a device that allows notifications to the session', async () => {
  shell.answer = { status: 'granted', token: 'ExponentPushToken[device]', platform: 'ios' }
  await registerThisDevice(false)
  expect(functions.registerPushDevice).toHaveBeenCalledWith({ data: { token: 'ExponentPushToken[device]', platform: 'ios' } })
  expect(functions.unregisterPushDevice).not.toHaveBeenCalled()
})

it('unbinds the session’s device once notifications are turned off, though the shell gives no token', async () => {
  shell.answer = { status: 'denied' }
  await registerThisDevice(false)
  expect(functions.unregisterPushDevice).toHaveBeenCalledWith({ data: {} })
  expect(functions.registerPushDevice).not.toHaveBeenCalled()
})

it('leaves a device that was never asked alone', async () => {
  shell.answer = { status: 'undetermined' }
  await registerThisDevice(false)
  expect(functions.unregisterPushDevice).not.toHaveBeenCalled()
  expect(functions.registerPushDevice).not.toHaveBeenCalled()
})

it('leaves the device bound when the player declines the prompt they asked for', async () => {
  shell.answer = { status: 'denied' }
  await registerThisDevice(true)
  expect(functions.unregisterPushDevice).not.toHaveBeenCalled()
})

it('still answers the launch check when the server cannot be told notifications are off', async () => {
  shell.answer = { status: 'denied' }
  functions.unregisterPushDevice.mockRejectedValue(new Error('offline'))
  await expect(registerThisDevice(false)).resolves.toEqual({ status: 'denied' })
})
