// @vitest-environment happy-dom
// @vitest-environment-options {"url": "http://127.0.0.1:9/"}
import { posthog, type CaptureResult } from 'posthog-js'
import { act, createElement, Fragment, startTransition, useState, type ComponentType, type ReactNode } from 'react'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { ScreenHydration } from './features/shell/ScreenHydration'
import { FIRST_PAGE_SCRIPT } from './firstPage'
import { pageTranslated } from './pageTranslation'
import { hydrate, startPostHog } from './posthog'
import { noteRouteError } from './routeErrors'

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

/** Loads a page as the browser does, running the head script before any of the application. */
function openPage(path: string) {
  window.history.replaceState(null, '', path)
  delete window.PraetoriumOpenedAt
  // oxlint-disable-next-line typescript/no-implied-eval -- the script ships as inline HTML, so the test runs the same string.
  new Function(FIRST_PAGE_SCRIPT)()
}
beforeEach(() => openPage('/'))

type Shape = { element: 'p' | 'section'; text: string }

function Message({ element, text }: Shape) {
  return createElement(element, null, text)
}

/** The exceptions PostHog captures while `run` runs. */
async function capturedExceptions(run: () => Promise<void>) {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // happy-dom reports itself as automated, which PostHog drops as a bot.
  Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => false })
  const exceptions: CaptureResult[] = []
  const stopListening = posthog.on('eventCaptured', (event: CaptureResult) => {
    if (event.event === '$exception') exceptions.push(event)
  })
  await startPostHog()
  await run()
  stopListening()
  return exceptions
}

it.each<[string, Shape, Shape]>([
  ['text', { element: 'p', text: 'Hello server' }, { element: 'p', text: 'Hello browser' }],
  ['element', { element: 'p', text: 'Hello' }, { element: 'section', text: 'Hello' }],
])('sends a %s mismatch to PostHog once, with the component stack that names where it happened', async (_kind, server, browser) => {
  const raised: string[] = []
  const raise = (event: ErrorEvent) => raised.push(event.message)
  window.addEventListener('error', raise)
  const container = document.createElement('div')
  container.innerHTML = renderToString(<Message {...server} />)

  const exceptions = await capturedExceptions(() => act(async () => void hydrate(container, <Message {...browser} />)))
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

const refusal = new Error('This authorization request has expired.')

/** What PostHog receives when a press opens a screen whose first render throws `refusal`, after `beforePress`. */
async function reportedOnRecovery(beforePress: () => void, Around: ComponentType<{ children: ReactNode }> = Fragment) {
  // React retries a render that threw, and reports the error as recovered only when the retry succeeds.
  const read = vi
    .fn(() => 'This request has expired')
    .mockImplementationOnce(() => {
      throw refusal
    })
  const Consent = () => read()
  function Site() {
    const [opened, setOpened] = useState(false)
    return opened ? <Consent /> : <button onClick={() => startTransition(() => setOpened(true))}>Open</button>
  }
  const site = (
    <Around>
      <Site />
    </Around>
  )
  const container = document.createElement('div')
  container.innerHTML = renderToString(site)
  await act(async () => void hydrate(container, site))
  beforePress()

  const exceptions = await capturedExceptions(() => act(async () => container.querySelector('button')!.click()))

  expect(container.textContent).toBe('This request has expired')
  return exceptions.map((event) => (event.properties.$exception_list as { value: string }[])[1]?.value)
}

it('reports an error React recovers from', async () => {
  expect(await reportedOnRecovery(() => {})).toEqual([refusal.message])
})

it('leaves out the mismatch when the player goes back before React starts on the page', async () => {
  openPage('/rosters/alpha')
  const container = document.createElement('div')
  container.innerHTML = renderToString(<Message element="section" text="Alpha" />)
  window.history.replaceState(null, '', '/rosters')

  const exceptions = await capturedExceptions(() => act(async () => void hydrate(container, <Message element="p" text="Rosters" />)))

  expect(container.textContent).toBe('Rosters')
  expect(exceptions).toEqual([])
})

it('leaves out an error from a page left before it hydrated, and reports one after it hydrated', async () => {
  expect(await reportedOnRecovery(() => window.history.pushState(null, '', '/battles'))).toEqual([])
  expect(await reportedOnRecovery(() => window.history.pushState(null, '', '/rosters'), ScreenHydration)).toEqual([refusal.message])
})

it('leaves out an error a route has already dealt with', async () => {
  expect(await reportedOnRecovery(() => noteRouteError(refusal))).toEqual([])
})

// Last, because a page once translated counts as translated until it is left.
it('leaves out the mismatch on a page the browser translated', async () => {
  const container = document.createElement('div')
  container.innerHTML = renderToString(<Message element="p" text="Good morning" />)
  document.documentElement.classList.add('translated-ltr')
  await vi.waitFor(() => expect(pageTranslated()).toBe(true))
  // React takes the mark off as it redraws the document, before it reports the mismatch.
  document.documentElement.classList.remove('translated-ltr')
  container.firstElementChild!.innerHTML = '<font><font>Bonjour</font></font>'

  const exceptions = await capturedExceptions(() => act(async () => void hydrate(container, <Message element="p" text="Good morning" />)))

  expect(container.textContent).toBe('Good morning')
  expect(exceptions).toEqual([])
})
