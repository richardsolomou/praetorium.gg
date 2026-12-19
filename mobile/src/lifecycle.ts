import type { AppStateStatus } from 'react-native'
import { NATIVE_EVENTS } from '../../src/contracts/nativeBridge'

type AppLifecycle = { backgrounded: boolean }

/**
 * Tells the page the app is back in the foreground, after the system may have dropped its connections without closing
 * them. The realtime client reconnects on the event. The `visibilitychange` bubbles like the browser's own, so focus
 * listeners on `window` hear it too, such as TanStack Query's, which refetches the screen in view.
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
