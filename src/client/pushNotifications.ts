import { posthog } from 'posthog-js'
import { registerPushDevice, unregisterPushDevice } from './functions'
import { requestNativePush, syncNativeNotices } from './nativeBridge'

/**
 * `prompt` is only ever true after the player asked for notifications; the silent launch check also unbinds a device
 * whose notifications were turned off in the system settings.
 */
export async function registerThisDevice(prompt: boolean) {
  const answer = await requestNativePush(prompt)
  if (answer?.status === 'granted') {
    await registerPushDevice({ data: { token: answer.token, platform: answer.platform } })
    posthog.capture('push_device_registered', { platform: answer.platform, prompted: prompt })
  } else if (answer?.status === 'denied' && !prompt) {
    // Best effort: the operating system already holds notices back, and the next launch tries again.
    await unregisterPushDevice({ data: {} }).catch(() => undefined)
  }
  return answer
}

/**
 * Ending the session already stops notices, but this also forgets a device registered before sessions were recorded;
 * bounded and never throws, because signing out must not wait on the shell.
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
