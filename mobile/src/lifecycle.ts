import type { AppStateStatus } from 'react-native'
import { NATIVE_EVENTS } from '../../src/contracts/nativeBridge'

type AppLifecycle = { backgrounded: boolean }

/**
 * The realtime client reconnects on the event, and `visibilitychange` bubbles as the browser's own does so `window`
 * focus listeners such as TanStack Query's hear it.
 */
export const WEB_RESUME_SCRIPT = `window.dispatchEvent(new Event('${NATIVE_EVENTS.appResume}'));
document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
true;`

export function initialAppLifecycle(status: string | null | undefined): AppLifecycle {
  return { backgrounded: status === 'background' }
}

export function appStateChanged(lifecycle: AppLifecycle, status: AppStateStatus) {
  const backgrounded = lifecycle.backgrounded || status === 'background'
  const shouldResumeWebApp = status === 'active' && backgrounded
  return {
    lifecycle: { backgrounded: shouldResumeWebApp ? false : backgrounded },
    shouldResumeWebApp,
  }
}
