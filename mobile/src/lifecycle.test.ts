import { describe, expect, it } from 'vitest'
import { NATIVE_EVENTS } from '../../src/contracts/nativeBridge'
import { appStateChanged, initialAppLifecycle, WEB_RESUME_SCRIPT } from './lifecycle'

describe('app lifecycle', () => {
  it('resumes the web application after a background cycle', () => {
    const backgrounded = appStateChanged(initialAppLifecycle('active'), 'background')

    expect(appStateChanged(backgrounded.lifecycle, 'active')).toEqual({
      lifecycle: { backgrounded: false },
      shouldResumeWebApp: true,
    })
  })

  it('carries a background cycle through the iOS inactive transition', () => {
    const backgrounded = appStateChanged(initialAppLifecycle('background'), 'inactive')

    expect(appStateChanged(backgrounded.lifecycle, 'active').shouldResumeWebApp).toBe(true)
  })

  it('does not reconnect for a foreground-only inactive transition', () => {
    const inactive = appStateChanged(initialAppLifecycle('active'), 'inactive')

    expect(appStateChanged(inactive.lifecycle, 'active').shouldResumeWebApp).toBe(false)
  })

  it('tells the page it is back in the foreground without faking a network change', () => {
    const events: string[] = []
    const target = (name: string) => ({
      dispatchEvent: (event: Event) => {
        events.push(`${name}:${event.type}${event.bubbles ? ' (bubbles)' : ''}`)
        return true
      },
    })
    // oxlint-disable-next-line typescript/no-implied-eval -- Execute the injected script the way the WebView does.
    new Function('window', 'document', WEB_RESUME_SCRIPT)(target('window'), target('document'))

    expect(events).toEqual([`window:${NATIVE_EVENTS.appResume}`, 'document:visibilitychange (bubbles)'])
  })
})
