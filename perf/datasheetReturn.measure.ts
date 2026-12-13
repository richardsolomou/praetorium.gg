import { test, expect, type Browser, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { signUp, followLink } from '../e2e/account'
import { startTrace, traceReturn } from './trace'

const variants = ['covered', 'timer', 'preview', 'preview-timer', 'undrawn', 'undrawn-light-detail', 'history-reuse', 'covered-aged']
const referenceKeys = ['faction-index', 'faction', 'faction-datasheets', 'datasheet-slug', 'reference-changes']
const tab = (page: Page, name: string) => page.locator('[data-native-app-tabs]').getByRole('link', { name, exact: true })
const mainLink = (page: Page, href: string) => page.locator(`main a[href="${href}"]`).first()

async function fixture(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL })
  try {
    const page = await context.newPage()
    await signUp(page, 'Datasheet Return Lab')
    await page.goto('/factions')
    const faction = await page.locator('[data-faction="Aeldari"] a[href^="/factions/"]').first().getAttribute('href')
    if (!faction) throw new Error('Missing fixture faction')
    const list = `${faction}/datasheets`
    await page.goto(list)
    const links = page.locator(`main a[href^="${list}/"]`)
    const name = process.env.PERF_DATASHEET ?? 'Wraithknight'
    const datasheet = await links.getByText(name, { exact: true }).first().evaluate((node) => node.closest('a')?.getAttribute('href'))
    if (!datasheet) throw new Error('Missing fixture datasheet')
    return { faction, list, datasheet, name, listRows: await links.count(), storageState: await context.storageState() }
  } finally {
    await context.close()
  }
}

async function observeReturn(page: Page, routes: string[], variant: string, coreKeys: string[], sheetIndex: number) {
  await page.evaluate(({ routes, variant, coreKeys, sheetIndex }) => {
    type LoaderContext = { preload: boolean; location: { pathname: string } }
    type Loader = (input: LoaderContext) => unknown
    type Query = { queryKey: unknown[]; state: { data?: unknown; dataUpdatedAt: number; fetchStatus: string } }
    type Router = {
      subscribe(event: string, fn: (event: { toLocation: { pathname: string } }) => void): void
      routesById: Record<string, { options: { loader?: Loader } }>
      options: { context: { queryClient: {
        getQueryCache(): {
          getAll(): Query[]
          subscribe(fn: (event: { type: string; query: Query; action?: { type: string } }) => void): void
        }
        setQueryData(key: unknown[], data: unknown, options: { updatedAt: number }): void
      } } }
    }
    const w = window as unknown as {
      __TSR_ROUTER__: Router
      returnResult?: Promise<unknown>
    }
    const router = w.__TSR_ROUTER__
    const client = router.options.context.queryClient
    const cache = client.getQueryCache()
    performance.setResourceTimingBufferSize(4_000)
    performance.clearResourceTimings()
    const normalize = (href: string) => href.replace(/\/$/, '') || '/'
    const roles = ['index', 'faction', 'list', 'sheet']
    const roleOf = (href: string) => roles[routes.indexOf(normalize(href))]
    const mark = (phase: string) => performance.mark(`datasheet-research:${phase}`)
    let clicked = 0
    let snapshot: unknown
    let rowCount = 0
    const queries: { key: string; action: string; at: number; hadData: boolean }[] = []
    const covers: { covered: boolean; at: number }[] = []
    const loaders: { role: string; preload: boolean; start: number; end: number }[] = []
    const nativeBridge = window.ReactNativeWebView!
    const send = nativeBridge.postMessage
    nativeBridge.postMessage = (message) => {
      const action = JSON.parse(message)
      if (clicked && action.type === 'native-screen-cover') {
        covers.push({ covered: action.covered, at: performance.now() - clicked })
        mark(action.covered ? 'cover-on' : 'cover-off')
      }
      send(message)
    }
    if (variant === 'covered-aged') {
      for (const { queryKey, state } of cache.getAll()) {
        if (coreKeys.includes(String(queryKey[0])) && state.data !== undefined) {
          client.setQueryData(queryKey, state.data, { updatedAt: Date.now() - 31_000 })
        }
      }
    }
    const routeIds = ['/factions/', '/factions/$catalogueId/', '/factions/$catalogueId/datasheets/', '/factions/$catalogueId/datasheets/$entryId']
    for (const id of routeIds) {
      const options = router.routesById[id]?.options
      const loader = options?.loader
      if (typeof loader !== 'function') continue
      options.loader = async (input) => {
        if (!clicked) return loader(input)
        const role = roleOf(input.location.pathname)
        const start = performance.now() - clicked
        try {
          return await loader(input)
        } finally {
          if (role) loaders.push({ role, preload: input.preload, start, end: performance.now() - clicked })
        }
      }
    }
    document.addEventListener('click', (event) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-native-app-tabs] a[href="/factions"]')) return
      clicked = performance.now()
      mark('click')
      document.documentElement.setAttribute('data-lab-returning', '')
      snapshot = cache.getAll().filter(({ queryKey, state }) => coreKeys.includes(String(queryKey[0])) && state.data !== undefined)
        .map(({ queryKey, state }) => ({ key: queryKey[0], age: Date.now() - state.dataUpdatedAt, fetching: state.fetchStatus === 'fetching' }))
      if (variant.startsWith('history-')) {
        if (history.state.__TSR_index !== sheetIndex + 1) throw new Error('The previous entry is not the sheet')
        event.preventDefault()
        event.stopImmediatePropagation()
        mark('destination')
        history.back()
      }
    }, { capture: true, once: true })
    cache.subscribe(({ type, query, action }) => {
      if (!clicked || type !== 'updated' || !action || !['fetch', 'success', 'error'].includes(action.type)) return
      queries.push({ key: String(query.queryKey[0]), action: action.type, at: performance.now() - clicked, hadData: query.state.data !== undefined })
    })
    w.returnResult = new Promise((resolve) => {
      const phases = [['onBeforeNavigate', 'navigate'], ['onBeforeLoad', 'before-load'], ['onLoad', 'load'], ['onRendered', 'commit']]
      const seen = new Set<string>()
      for (const [event, phase] of phases) router.subscribe(event!, ({ toLocation }) => {
        const role = roleOf(toLocation.pathname)
        const label = `${role}:${phase}`
        if (!clicked || !role || seen.has(label)) return
        seen.add(label)
        mark(label)
        if (phase !== 'commit') return
        if (role === 'list') rowCount = document.querySelectorAll(`main a[href^="${routes[2]}/"]`).length
        if (role !== 'sheet') return
        requestAnimationFrame(() => {
          const channel = new MessageChannel()
          channel.port1.onmessage = () => {
            mark('first-paint')
            channel.port1.close()
            channel.port2.close()
            const painted = performance.now()
            setTimeout(() => {
              mark('complete')
              const resources = performance.getEntriesByType('resource').filter((entry) => entry.startTime >= clicked).flatMap((entry) => {
                const url = new URL(entry.name)
                if (url.origin !== location.origin) return []
                const type = url.pathname.startsWith('/_serverFn') ? 'rpc' : /\.m?js$/.test(url.pathname) ? 'script' : null
                return type ? [{ type, start: entry.startTime - clicked, end: entry.startTime + entry.duration - clicked }] : []
              })
              resolve({ snapshot, queries, covers, loaders, rowCount, resources, firstPaint: painted - clicked })
            }, 350)
          }
          channel.port2.postMessage(null)
        })
      })
    })
  }, { routes, variant, coreKeys, sheetIndex })
}

test('return to a datasheet on a phone', async ({ browser, baseURL }) => {
  if (!baseURL || !process.env.PLAYWRIGHT_PORT) throw new Error('Point at an isolated lab stack with PLAYWRIGHT_PORT')
  const rounds = Number(process.env.PERF_ROUNDS ?? 7)
  const selected = process.env.PERF_VARIANTS?.split(',') ?? variants
  const results = process.env.PERF_RESULTS ?? 'perf/results'
  const setup = await fixture(browser, baseURL)
  const routes = ['/factions', setup.faction, setup.list, setup.datasheet]
  const samples = []
  for (let round = 0; round < rounds; round++) {
    for (const variant of [...selected.slice(round % selected.length), ...selected.slice(0, round % selected.length)]) {
      const context = await browser.newContext({
        baseURL, storageState: setup.storageState, viewport: { width: 390, height: 844 },
        isMobile: true, hasTouch: true, deviceScaleFactor: 3,
      })
      try {
        const page = await context.newPage()
        await page.addInitScript((variant) => {
          window.PraetoriumNative = { bridgeVersion: 3, capabilities: ['screen-cover'] }
          window.ReactNativeWebView = { postMessage() {} }
          const markApp = () => {
            if (!document.documentElement) return false
            document.documentElement.dataset.nativeApp = 'true'
            document.documentElement.dataset.datasheetReturnVariant =
              variant === 'history-light-detail' ? 'undrawn-light-detail' : variant
            return true
          }
          if (!markApp()) {
            const watch = new MutationObserver(() => {
              if (markApp()) watch.disconnect()
            })
            watch.observe(document, { childList: true })
          }
        }, variant)
        await page.goto('/factions')
        await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
        await followLink(mainLink(page, setup.faction), setup.faction)
        await followLink(mainLink(page, setup.list), setup.list)
        await followLink(mainLink(page, setup.datasheet), setup.datasheet)
        await expect(page.getByRole('heading', { name: setup.name, level: 1, exact: true })).toBeVisible()
        const sheetIndex = await page.evaluate(() => history.state.__TSR_index as number)
        await tab(page, 'Home').tap()
        await page.waitForURL(/\/$/)
        // Leave the destination long enough for the one-second default, and for Home to finish its first draw.
        await page.waitForTimeout(1_200)
        const cdp = await context.newCDPSession(page)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
        await observeReturn(page, routes, variant, referenceKeys, sheetIndex)
        const stopTrace = await startTrace(cdp)
        await tab(page, 'Factions').tap()
        await expect(page.getByRole('heading', { name: setup.name, level: 1, exact: true })).toBeVisible()
        const data = await page.evaluate(() => (window as unknown as { returnResult: Promise<object> }).returnResult)
        const timing = traceReturn(await stopTrace(), routes)
        expect(timing.paintEvents).toBeGreaterThan(0)
        if (!variant.startsWith('history-')) expect(timing.coverRelease).not.toBeNull()
        if (round === 0) {
          for (const route of routes.slice(0, -1).reverse()) {
            await page.evaluate(() => history.back())
            await page.waitForURL((url) => url.pathname.replace(/\/$/, '') === route)
            if (route === setup.list) await expect(page.locator(`main a[href^="${setup.list}/"]`)).toHaveCount(setup.listRows)
          }
        }
        samples.push({ round, variant, ...timing, ...data })
        console.log(`round ${round + 1}/${rounds}, ${variant}: ${Math.round(timing.total)} ms to paint`)
      } finally {
        await context.close()
      }
    }
  }
  await mkdir(results, { recursive: true })
  await writeFile(path.join(results, 'datasheet-return.json'), JSON.stringify({
    browser: browser.version(), name: setup.name, listRows: setup.listRows, rounds, samples,
  }, null, 2) + '\n')
})
