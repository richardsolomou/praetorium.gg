// @vitest-environment happy-dom
import { posthog, type CaptureResult } from 'posthog-js'
import { act } from 'react'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { hydrate } from './posthog'

// The build resolves both SDKs to their slim entries (vite.config.ts), which the app's extension classes are made for.
vi.mock('posthog-js', () => import('posthog-js/dist/module.slim.js'))
vi.mock('@posthog/react', () => import('@posthog/react/slim'))

// A production build carries a project token, which sets PostHog up as the page loads. Its requests go to `/t` on the
// test page's own origin, where nothing answers, and the test reads events as PostHog captures them instead.
vi.mock('../contracts/posthog', async (importOriginal) => {
  const contracts = await importOriginal<typeof import('../contracts/posthog')>()
  return {
    ...contracts,
    bundledPostHog: contracts.postHogEnvironment({ projectToken: 'phc_hydration_test', host: 'http://127.0.0.1:9' }),
  }
})

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Greeting({ name }: { name: string }) {
  return <p>Hello {name}</p>
}

it('sends a hydration mismatch to PostHog once, with the component stack that names where it happened', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // happy-dom reports itself as automated, which PostHog drops as a bot.
  Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => false })
  const exceptions: CaptureResult[] = []
  posthog.on('eventCaptured', (event: CaptureResult) => {
    if (event.event === '$exception') exceptions.push(event)
  })
  const raised: string[] = []
  window.addEventListener('error', (event) => raised.push(event.message))
  const container = document.createElement('div')
  container.innerHTML = renderToString(<Greeting name="server" />)

  await act(async () => hydrate(container, <Greeting name="browser" />))

  expect(container.textContent).toBe('Hello browser')
  expect(exceptions).toHaveLength(1)
  const [thrown, componentStack] = exceptions[0]!.properties.$exception_list as {
    type: string
    stacktrace?: { frames: { function: string }[] }
  }[]
  expect(thrown?.type).toBe('Error')
  expect(componentStack?.type).toBe('React ErrorBoundary Error')
  expect(componentStack?.stacktrace?.frames.map((frame) => frame.function)).toContain('Greeting')
  // React's default reporting raises the error on `window`, which exception autocapture would send a second time.
  expect(raised.filter((message) => message.includes('Hydration'))).toEqual([])
})
