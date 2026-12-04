// @vitest-environment happy-dom
import { PostHog, type CaptureResult } from 'posthog-js'
import { act } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { hydrate } from './hydrate'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => vi.restoreAllMocks())

/** A PostHog client that keeps each exception it would send, and sends nothing. */
function recordingPostHog() {
  const exceptions: CaptureResult[] = []
  // A named `init` sets up and returns its own instance, apart from the page's.
  const client = new PostHog().init(
    'phc_hydration_test',
    {
      api_host: 'http://127.0.0.1:9',
      persistence: 'memory',
      autocapture: false,
      capture_pageview: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: true,
      opt_out_useragent_filter: true,
      before_send: (event) => {
        if (event?.event === '$exception') exceptions.push(event)
        return null
      },
    },
    'hydration-test',
  )
  return { client, exceptions }
}

function Greeting({ name }: { name: string }) {
  return <p>Hello {name}</p>
}

it('sends a hydration mismatch to PostHog once, with the component stack that names where it happened', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const { client, exceptions } = recordingPostHog()
  const raised = vi.fn()
  window.addEventListener('error', raised)
  const container = document.createElement('div')
  container.innerHTML = renderToString(<Greeting name="server" />)

  await act(async () => hydrate(container, <Greeting name="browser" />, client))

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
  expect(raised).not.toHaveBeenCalled()
  window.removeEventListener('error', raised)
})
