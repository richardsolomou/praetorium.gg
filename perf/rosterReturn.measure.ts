import { expect, test, type Browser, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { addUnit, followLink, seededRoster, signUp } from '../e2e/account'
import { NATIVE_BRIDGE_SCRIPT } from '../mobile/src/nativeActions'
import { startTrace } from './trace'

const rosterName = 'Roster return fixture'
const unit = 'Necron Warriors'
const tab = (page: Page, name: string) => page.locator('[data-native-app-tabs]').getByRole('link', { name, exact: true })
const builder = (page: Page) => page.locator('[data-roster-builder]')
const variants = ['covered', 'without-cover', 'snapshot-missing', 'snapshot-after-parent'] as const
type CoverMode = (typeof variants)[number]

async function fixture(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL })
  try {
    const page = await context.newPage()
    await signUp(page, 'Roster Return Lab')
    await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: rosterName })
    await addUnit(page, unit)
    return { roster: new URL(page.url()).pathname.replace(/\/$/, ''), storageState: await context.storageState() }
  } finally {
    await context.close()
  }
}

async function instrument(page: Page, mode: CoverMode, roster: string) {
  await page.addInitScript(
    ({ mode, roster, nativeBridge }) => {
      const ledgerKey = 'roster-return-lab'
      const absolute = () => performance.timeOrigin + performance.now()
      const describe = (url = location.href) => {
        const path = new URL(url, location.href).pathname.replace(/\/$/, '') || '/'
        return path === roster ? '/rosters/:fixture' : path
      }
      const historyState = (state: Record<string, unknown> | null = history.state) => ({
        index: state?.__TSR_index,
        key: state?.__TSR_key,
        boundary: state?.tabEntry,
        pane: state?.rosterPane === undefined ? undefined : 'set',
      })
      const pending: object[] = []
      const record = (event: string, value: Record<string, unknown> = {}) => {
        const entry = { time: absolute(), event, path: describe(), ...value }
        pending.push(entry)
        if (window.__rosterLabTimingStart !== undefined) performance.mark('roster-lab:' + event)
      }
      const flush = () => {
        const prior = JSON.parse(sessionStorage.getItem(ledgerKey) ?? '[]')
        sessionStorage.setItem(ledgerKey, JSON.stringify([...prior, ...pending.splice(0)]))
      }
      const dom = () => {
        if (document.querySelector('[data-roster-builder]')) return 'builder'
        const heading = document.querySelector('[data-native-app-content] h1, main h1')?.textContent?.trim()
        return heading === 'Rosters'
          ? document.querySelector('[data-roster]')
            ? 'roster-list-with-rows'
            : 'roster-list-heading'
          : (heading ?? 'pending')
      }
      for (const kind of ['pushState', 'replaceState'] as const) {
        const original = history[kind].bind(history)
        history[kind] = (state, unused, url) => {
          original(state, unused, url)
          record(kind, historyState())
        }
      }
      for (const kind of ['go', 'back'] as const) {
        const original = history[kind].bind(history)
        history[kind] = (delta?: number) => {
          record(kind, { delta, ...historyState() })
          original(delta)
        }
      }
      window.addEventListener('popstate', () => record('popstate', historyState()), { capture: true })
      window.addEventListener('pageshow', (event) => record('pageshow', { persisted: event.persisted, ...historyState() }))
      window.addEventListener('pagehide', (event) => {
        record('pagehide', { persisted: event.persisted })
        flush()
      })
      record('document', { navigation: performance.getEntriesByType('navigation')[0]?.toJSON().type })
      let cover: string | null = null
      let coverPending = false
      let expires: ReturnType<typeof setTimeout> | undefined
      let swipe = false
      const installCover = () => {
        cover = dom()
        record('snapshot-installed', { screen: cover })
        expires = setTimeout(() => {
          cover = null
          record('snapshot-timeout')
        }, 2_000)
      }
      window.ReactNativeWebView = {
        postMessage(json) {
          const message = JSON.parse(json)
          if (message.type === 'native-open-window') {
            record('native-open-window', { to: describe(message.url) })
            flush()
            // The hosted app's applicationNavigationScript injects location.assign into the current WebView.
            setTimeout(() => location.assign(message.url), 0)
          } else if (message.type === 'native-back-gesture') {
            swipe = message.enabled
            record('swipe-gate', { enabled: swipe })
          } else if (message.type === 'native-screen-cover') {
            record(message.covered ? 'cover-on' : 'cover-off', { screen: dom() })
            clearTimeout(expires)
            coverPending = false
            cover = null
            if (message.covered && mode === 'covered') installCover()
            if (message.covered && mode === 'snapshot-after-parent') coverPending = true
          }
        },
      }
      // Run the real bridge's _blank click capture and advertise the iOS capability independently.
      window.eval(nativeBridge)
      // The lab uses normal browser storage. The bridge only implements window opens, swipe gating and covers.
      window.PraetoriumNative = {
        bridgeVersion: 3,
        capabilities: mode === 'without-cover' ? ['back-gesture'] : ['back-gesture', 'screen-cover'],
      }
      let lastDom: string | undefined
      let lastVisible: string | undefined
      let lastPaint = 0
      const sample = () => {
        const screen = dom()
        if (screen !== lastDom) {
          lastDom = screen
          record('frame', { screen })
          lastPaint = absolute()
        }
        // Model a late or unsuccessful native snapshot separately from lack of capability.
        if (coverPending && screen.startsWith('roster-list')) {
          coverPending = false
          installCover()
        }
        const visible = cover ?? screen
        if (visible !== lastVisible) {
          lastVisible = visible
          record('visible-frame', { screen: visible })
        }
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
      window.addEventListener(
        'click',
        (event) => {
          const node = event.target instanceof Element ? event.target.closest('a') : null
          if (!node) return
          const destination = describe(node.href)
          const target = node.getAttribute('target')
          queueMicrotask(() => record('link-click', { destination, target, prevented: event.defaultPrevented }))
        },
        true,
      )
      document.addEventListener(
        'click',
        (event) => {
          const node = event.target instanceof Element ? event.target.closest('a') : null
          if (!node?.closest('[data-native-app-tabs]')) return
          const destination = describe(node.href)
          if (destination !== window.__rosterLabTarget || window.__rosterLabTimingStart !== undefined) return
          window.__rosterLabTimingStart = absolute()
          record('return-tap', { destination, ...historyState() })
        },
        true,
      )
      window.__rosterLab = {
        record,
        setTarget: (target: string) => {
          window.__rosterLabTarget = target
        },
        read: () => {
          flush()
          return JSON.parse(sessionStorage.getItem(ledgerKey) ?? '[]')
        },
        state: () => ({ ...historyState(), swipe, lastPaint, timeOrigin: performance.timeOrigin }),
      }
    },
    { mode, roster, nativeBridge: NATIVE_BRIDGE_SCRIPT },
  )
}

declare global {
  interface Window {
    __rosterLabTimingStart?: number
    __rosterLabTarget?: string
    __rosterLab: {
      setTarget(target: string): void
      record(event: string, value: Record<string, unknown>): void
      read(): Array<{ time: number; event: string; path: string; screen?: string }>
      state(): {
        index?: number
        key?: string
        boundary?: number
        pane?: string
        swipe: boolean
        lastPaint: number
        timeOrigin: number
      }
    }
  }
}

async function ready(page: Page) {
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
}

async function openRoster(page: Page, roster: string, startAtList: boolean) {
  await page.goto(startAtList ? '/rosters' : '/')
  await ready(page)
  if (!startAtList) await tab(page, 'Rosters').tap()
  await expect(page.getByRole('heading', { name: 'Rosters', level: 1, exact: true })).toBeVisible()
  const link = page.locator(`[data-roster] a[href="${roster}"], [data-roster] a[href="${roster}/"]`).first()
  await expect(link).toBeVisible()
  try {
    await link.tap()
    await page.waitForURL(new RegExp(`${roster}/?(?:[?#].*)?$`), { timeout: 12_000 })
  } catch (error) {
    console.log(JSON.stringify(await page.evaluate(() => window.__rosterLab.read())))
    throw error
  }
  await expect(builder(page)).toBeVisible()
  await page
    .locator(`[data-unit="${unit}"]`)
    .getByRole('button', { name: new RegExp('^' + unit) })
    .tap()
  const fullSheet = page.locator('a[data-slot="full-datasheet-link"]')
  await expect(fullSheet).toBeVisible()
  const sheet = await fullSheet.getAttribute('href')
  expect(sheet).toMatch(/\/factions\/necrons\/datasheets\/necron-warriors$/)
  return { fullSheet, sheet: sheet! }
}

async function openViaFactions(page: Page, sheet: string, startAtList: boolean) {
  await page.goto(startAtList ? '/factions' : '/')
  await ready(page)
  if (!startAtList) await tab(page, 'Factions').tap()
  const faction = '/factions/necrons'
  const list = faction + '/datasheets'
  const open = (path: string) =>
    followLink(page.locator(`main a[href="${path}"], main a[href="${path}/"]`).first(), new RegExp(`${path}/?$`))
  await open(faction)
  await open(list)
  await open(sheet)
}

async function observeRouter(page: Page, roster: string) {
  await page.evaluate((roster) => {
    type Phase = 'onBeforeNavigate' | 'onLoad' | 'onRendered'
    type Router = {
      subscribe(phase: Phase, notify: (event: { toLocation: { pathname: string } }) => void): void
      options: {
        context: {
          queryClient: {
            getQueryCache(): {
              subscribe(
                fn: (event: { type: string; action?: { type: string }; query: { queryKey: unknown[]; state: { data?: unknown } } }) => void,
              ): void
            }
          }
        }
      }
    }
    const router = (window as unknown as { __TSR_ROUTER__: Router }).__TSR_ROUTER__
    if (!router) throw new Error('TanStack router unavailable')
    for (const phase of ['onBeforeNavigate', 'onLoad', 'onRendered'] as const) {
      router.subscribe(phase, ({ toLocation }) => {
        if (window.__rosterLabTimingStart === undefined) return
        const destination = toLocation.pathname.replace(/\/$/, '')
        window.__rosterLab.record(phase, { destination: destination === roster ? '/rosters/:fixture' : destination })
      })
    }
    const cache = router.options.context.queryClient.getQueryCache()
    cache.subscribe(({ type, action, query }) => {
      if (
        window.__rosterLabTimingStart === undefined ||
        type !== 'updated' ||
        !action ||
        !['fetch', 'success', 'error'].includes(action.type)
      )
        return
      window.__rosterLab.record('query-' + action.type, { query: query.queryKey[0], hasData: query.state.data !== undefined })
    })
  }, roster)
}

test('return from a datasheet to the saved roster or Factions', async ({ browser, baseURL }) => {
  if (!baseURL || !process.env.PLAYWRIGHT_PORT) throw new Error('Point at an isolated lab stack with PLAYWRIGHT_PORT')
  const setup = await fixture(browser, baseURL)
  const results: object[] = []
  const selected = (process.env.PERF_VARIANTS?.split(',') ?? variants) as CoverMode[]
  const flows = process.env.PERF_FLOWS?.split(',') ?? [
    'roster-tab',
    'roster-root',
    'roster-back',
    'factions-tab',
    'factions-root',
    'roster-link-self',
  ]
  for (let round = 0; round < Number(process.env.PERF_ROUNDS ?? 1); round++) {
    for (const flow of flows) {
      for (const mode of selected) {
        if (flow !== 'roster-tab' && (mode === 'snapshot-missing' || mode === 'snapshot-after-parent')) continue
        const context = await browser.newContext({
          baseURL,
          storageState: setup.storageState,
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          deviceScaleFactor: 3,
        })
        try {
          const page = await context.newPage()
          await instrument(page, mode, setup.roster)
          const state = () => page.evaluate(() => window.__rosterLab.state())
          const read = () => page.evaluate(() => window.__rosterLab.read())
          const sheet = '/factions/necrons/datasheets/necron-warriors'
          const inFactions = flow.startsWith('factions')
          const back = flow === 'roster-back'
          const sheetHeading = page.getByRole('heading', { name: unit, level: 1, exact: true })
          let source
          console.log('trial', mode, flow, round)
          if (inFactions) {
            await openViaFactions(page, sheet, flow === 'factions-root')
          } else {
            const { fullSheet } = await openRoster(page, setup.roster, flow === 'roster-root')
            source = await state()
            // Prototype one attribute in the browser so the app's own cross-tab handler sees the link.
            if (flow === 'roster-link-self') await fullSheet.evaluate((link) => link.removeAttribute('target'))
            await fullSheet.tap()
          }
          await expect(sheetHeading).toBeVisible({ timeout: 20_000 })
          await ready(page)
          // Wait for the Factions return memory to point to a fully committed sheet.
          await expect
            .poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('praetorium.native-tab:factions') ?? '{}').href))
            .toBe(sheet)
          const onSheet = await state()
          if (inFactions) {
            await tab(page, 'Home').tap()
            await page.waitForURL((url) => url.pathname === '/')
            await expect(tab(page, 'Home')).toHaveAttribute('aria-current', 'page')
          }
          const dwellMs = Number(process.env.PERF_DWELL_MS ?? 0)
          if (dwellMs) await page.waitForTimeout(dwellMs)
          if (process.env.PERF_WARM_ROSTERS === 'true' && !inFactions && !back) {
            await page.evaluate(async () => {
              const router = (
                window as unknown as {
                  __TSR_ROUTER__: { preloadRoute(options: { to: string }): Promise<unknown> }
                }
              ).__TSR_ROUTER__
              await router.preloadRoute({ to: '/rosters' })
            })
          }
          const cdp = await context.newCDPSession(page)
          if (!back) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.PERF_CPU ?? 4) })
          if (!back) await observeRouter(page, setup.roster)
          const stopTrace = back ? undefined : await startTrace(cdp)
          if (back) {
            // Explicit browser traversal is the committed Back analogue. The actual shell gates its edge recognizer.
            await page.evaluate(() => history.back())
          } else {
            const section = inFactions ? 'Factions' : 'Rosters'
            await page.evaluate((target) => window.__rosterLab.setTarget(target), inFactions ? '/factions' : '/rosters')
            await tab(page, section).tap()
          }
          await expect(inFactions ? sheetHeading : builder(page)).toBeVisible({ timeout: 20_000 })
          await page.evaluate(
            () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))),
          )
          const events = await read()
          const tap = events.find(({ event }) => event === 'return-tap')
          const firstDocument = events[0]!.time
          const returnEvents = tap ? events.filter(({ time }) => time >= tap.time) : []
          const trace = stopTrace ? await stopTrace() : []
          const traceStart = trace.find(({ name }) => name === 'roster-lab:return-tap')
          const paints = traceStart
            ? trace
                .filter(
                  ({ name, pid, tid, ts }) => name === 'Paint' && pid === traceStart.pid && tid === traceStart.tid && ts >= traceStart.ts,
                )
                .map(({ ts }) => Math.round((ts - traceStart.ts) / 1000))
            : []
          const entry = {
            flow,
            mode,
            round,
            source,
            onSheet,
            landed: await state(),
            events: events.map(({ time, ...event }) => ({ ms: Math.round(time - (tap?.time ?? firstDocument)), ...event })),
            paints,
          }
          results.push(entry)
          console.log(
            JSON.stringify({
              flow,
              mode,
              round,
              return: returnEvents
                .filter(({ event }) => ['pushState', 'go', 'popstate', 'visible-frame', 'cover-off'].includes(event))
                .map(({ time, ...event }) => ({ ms: Math.round(time - tap!.time), ...event })),
            }),
          )
        } finally {
          await context.close()
          await writeFile(process.env.PERF_RESULTS ?? '/tmp/roster-return-results.json', JSON.stringify(results, null, 2) + '\n')
        }
      }
    }
  }
})
