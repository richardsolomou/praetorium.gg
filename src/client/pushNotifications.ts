import { posthog } from 'posthog-js'
import { registerPushDevice, unregisterPushDevice } from './functions'
import { requestNativePush, syncNativeNotices } from './nativeBridge'

/**
 * Bind this device to the signed-in session when the operating system allows it. The silent check at launch also
 * unbinds it once the player has turned notifications off in the system settings.
 *
 * `prompt` is only ever true after the player asked for notifications, so the
 * system prompt never appears on its own.
 */
export async function registerThisDevice(prompt: boolean) {
  const answer = await requestNativePush(prompt)
  if (answer?.status === 'granted') {
    await registerPushDevice({ data: { token: answer.token, platform: answer.platform } })
    posthog.capture('push_device_registered', { platform: answer.platform, prompted: prompt })
  } else if (answer?.status === 'denied' && !prompt) {
    // The shell gives no token once notifications are off, so the server forgets whichever device this session
    // registered. Best effort: the operating system already holds notices back, and the next launch tries again.
    await unregisterPushDevice({ data: {} }).catch(() => undefined)
  }
  return answer
}

/**
 * Stop this device receiving the signed-out account's notices, and clear the app's icon badge.
 *
 * Ending the session already stops them on the server; this also forgets a device registered before the server
 * recorded which session registered it. Bounded and never throws, because signing out must not wait on the shell or
 * fail because the server could not be told.
 */
export async function forgetThisDevice() {
  syncNativeNotices([], 0)
  try {
    const answer = await requestNativePush(false, 3_000)
    if (answer?.status === 'granted') {
      await unregisterPushDevice({ data: { token: answer.token } })
      posthog.capture('push_device_unregistered', { platform: answer.platform })
    }
  } catch {
    // The next account to sign in on this device takes its token over anyway.
  }
}
