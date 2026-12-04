// @vitest-environment happy-dom
// @vitest-environment-options {"url": "http://127.0.0.1:9/"}
import { posthog, type CaptureResult } from 'posthog-js'
import { act, createElement } from 'react'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { hydrate } from './posthog'

// The build resolves both SDKs to their slim entries (vite.config.ts), which the app's extension classes are made for.
vi.mock('posthog-js', () => import('posthog-js/dist/module.slim.js'))
vi.mock('@posthog/react', () => import('@posthog/react/slim'))

// A production build carries a project token, which sets PostHog up as the page loads. Its requests go to `/t` on the
// test page's own origin, a closed port, and the test reads events as PostHog captures them instead.
vi.mock('../contracts/posthog', async (importOriginal) => {
  const contracts = await importOriginal<typeof import('../contracts/posthog')>()
  return {
    ...contracts,
    bundledPostHog: contracts.postHogEnvironment({ projectToken: 'phc_hydration_test', host: 'http://127.0.0.1:9' }),
  }
})

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Shape = { element: 'p' | 'section'; text: string }

function Message({ element, text }: Shape) {
  return createElement(element, null, text)
}

it.each<[string, Shape, Shape]>([
  ['text', { element: 'p', text: 'Hello server' }, { element: 'p', text: 'Hello browser' }],
  ['element', { element: 'p', text: 'Hello' }, { element: 'section', text: 'Hello' }],
])('sends a %s mismatch to PostHog once, with the component stack that names where it happened', async (_kind, server, browser) => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // happy-dom reports itself as automated, which PostHog drops as a bot.
  Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => false })
  const exceptions: CaptureResult[] = []
  const stopListening = posthog.on('eventCaptured', (event: CaptureResult) => {
    if (event.event === '$exception') exceptions.push(event)
  })
  const raised: string[] = []
  const raise = (event: ErrorEvent) => raised.push(event.message)
  window.addEventListener('error', raise)
  const container = document.createElement('div')
  container.innerHTML = renderToString(<Message {...server} />)

  await act(async () => hydrate(container, <Message {...browser} />))
  stopListening()
  window.removeEventListener('error', raise)

  expect(container.innerHTML).toBe(renderToStaticMarkup(<Message {...browser} />))
  expect(exceptions).toHaveLength(1)
  const [thrown, componentStack] = exceptions[0]!.properties.$exception_list as {
    type: string
    stacktrace?: { frames: { function: string }[] }
  }[]
  expect(thrown?.type).toBe('Error')
  expect(componentStack?.type).toBe('React ErrorBoundary Error')
  expect(componentStack?.stacktrace?.frames.map((frame) => frame.function)).toContain('Message')
  // React's default reporting raises the error on `window`, which exception autocapture would send a second time.
  expect(raised.filter((message) => message.includes('Hydration'))).toEqual([])
})
