// SPIKE harness (tmp/keep-alive-tabs-spike): times warm tab returns on a phone profile against a running production
// test stack. Run: PERF_LABEL=<name> PLAYWRIGHT_PORT=… PLAYWRIGHT_READY_PORT=… PLAYWRIGHT_DATA_ROOT=… \
//   pnpm exec playwright test -c perf/playwright.config.ts
import { test, type CDPSession, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { addUnit, createBattle, seededRoster, signUp } from '../e2e/account'

const ROUNDS = 7
const THROTTLE = 4
const SETTLE_MS = 1_200
const LABEL = process.env.PERF_LABEL ?? 'run'
const TABS = ['Home', 'Rosters', 'Battles', 'Factions', 'More'] as const
type TabName = (typeof TABS)[number]

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]!
}

type TapResult = { ms: number; rendered: string[]; phases: Phases; requests: number; wsFrames: number; scrollY: number }

type Phases = { toNavigate: number; routerLoad: number; reactCommit: number; paint: number; loafScript: number; loafStyleLayout: number }

/**
 * Installs the in-page timer: click handler → onRendered for the destination → next frame + task. Phases: click →
 * onBeforeNavigate for the destination (the tab bar's own lit frame), → onLoad (router matched and loaded, commit
 * starts), → onRendered (React committed), → the timer's end (frame painted). Long animation frames in the window
 * split main-thread time into script and style/layout.
 */
async function arm(page: Page, destination: string) {
  await page.evaluate((destination) => {
    type Event = { toLocation: { pathname: string } }
    const w = window as unknown as {
      __TSR_ROUTER__: { subscribe(event: string, fn: (e: Event) => void): () => void }
      __perf?: Promise<{ ms: number; rendered: string[]; phases: Record<string, number> }>
      __perfStart?: number
      __perfListener?: boolean
      __loaf?: PerformanceEntry[]
    }
    if (!w.__perfListener) {
      w.__perfListener = true
      document.addEventListener('click', () => (w.__perfStart = performance.now()), true)
      w.__loaf = []
      new PerformanceObserver((list) => w.__loaf!.push(...list.getEntries())).observe({ type: 'long-animation-frame' })
    }
    w.__perfStart = undefined
    w.__loaf = []
    const rendered: string[] = []
    const marks: Record<string, number> = {}
    const stops: (() => void)[] = []
    for (const event of ['onBeforeNavigate', 'onLoad'])
      stops.push(
        w.__TSR_ROUTER__.subscribe(event, ({ toLocation }) => {
          if (toLocation.pathname === destination) marks[event] ??= performance.now()
        }),
      )
    w.__perf = new Promise((resolve) => {
      const stop = w.__TSR_ROUTER__.subscribe('onRendered', ({ toLocation }) => {
        rendered.push(toLocation.pathname)
        if (toLocation.pathname !== destination) return
        marks.onRendered = performance.now()
        stop()
        stops.forEach((fn) => fn())
        requestAnimationFrame(() => {
          const channel = new MessageChannel()
          channel.port1.onmessage = () => {
            const end = performance.now()
            const start = w.__perfStart ?? NaN
            setTimeout(() => {
              let loafScript = 0
              let loafStyleLayout = 0
              for (const entry of w.__loaf as (PerformanceEntry & { renderStart: number; styleAndLayoutStart: number })[]) {
                if (entry.startTime + entry.duration < start || entry.startTime > end) continue
                const frameEnd = entry.startTime + entry.duration
                loafScript += (entry.renderStart || frameEnd) - entry.startTime
                if (entry.styleAndLayoutStart) loafStyleLayout += frameEnd - entry.styleAndLayoutStart
              }
              resolve({
                ms: end - start,
                rendered,
                phases: {
                  toNavigate: (marks.onBeforeNavigate ?? NaN) - start,
                  routerLoad: (marks.onLoad ?? NaN) - (marks.onBeforeNavigate ?? NaN),
                  reactCommit: marks.onRendered - (marks.onLoad ?? NaN),
                  paint: end - marks.onRendered,
                  loafScript,
                  loafStyleLayout,
                },
              })
            }, 100)
          }
          channel.port2.postMessage(0)
        })
      })
    })
  }, destination)
}

async function settle(page: Page) {
  await page.waitForFunction(
    () => (window as unknown as { __TSR_ROUTER__: { state: { status: string } } }).__TSR_ROUTER__.state.status === 'idle',
  )
  await page.waitForTimeout(SETTLE_MS)
}

function tabLink(page: Page, tab: TabName) {
  return page.locator('[data-native-app-tabs] a').filter({ hasText: tab })
}

async function tap(page: Page, cdp: CDPSession, tab: TabName, destination: string, counters: { requests: number; ws: number }) {
  await arm(page, destination)
  const requests = counters.requests
  const ws = counters.ws
  await tabLink(page, tab).click()
  const result = (await page.evaluate(() => (window as unknown as { __perf: Promise<unknown> }).__perf)) as { ms: number; rendered: string[]; phases: Phases }
  await settle(page)
  return {
    ...result,
    requests: counters.requests - requests,
    wsFrames: counters.ws - ws,
    scrollY: await page.evaluate(() => window.scrollY),
  } satisfies TapResult
}

async function inTab(page: Page, href: string) {
  await page.evaluate((href) => (window as unknown as { __TSR_ROUTER__: { navigate(o: object): Promise<void> } }).__TSR_ROUTER__.navigate({ href }), href)
  await page.waitForURL((url) => url.pathname === href)
  await settle(page)
}

async function heap(cdp: CDPSession) {
  await cdp.send('HeapProfiler.collectGarbage')
  await cdp.send('HeapProfiler.collectGarbage')
  const usage = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number; totalSize: number }
  const dom = (await cdp.send('Memory.getDOMCounters')) as { documents: number; nodes: number; jsEventListeners: number }
  return { usedMiB: +(usage.usedSize / 2 ** 20).toFixed(1), totalMiB: +(usage.totalSize / 2 ** 20).toFixed(1), ...dom }
}

test('keep-alive tab returns', async ({ browser }) => {
  // Setup on a desktop page: a signed-up player with a saved roster that has units, and a practice battle using it.
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const setup = await desktop.newPage()
  await signUp(setup, 'Perf Player')
  await seededRoster(setup, { faction: 'Dark Angels', detachment: 'Inner Circle Task Force', name: 'Perf roster' })
  for (const unit of ['Captain', 'Lieutenant', 'Intercessor Squad', 'Hellblaster Squad', 'Redemptor Dreadnought', 'Deathwing Knights'])
    await addUnit(setup, unit).catch(() => console.log(`could not add ${unit}`))
  const rosterPath = new URL(setup.url()).pathname
  // The chooser refuses an illegal list, so the battle stays in setup with no rosters attached.
  const battlePath = new URL(await createBattle(setup, { practice: true })).pathname
  await setup.goto('/factions')
  const factionPath = (await setup.locator('main a[href^="/factions/"]').first().getAttribute('href'))!.split(/[?#]/)[0]!
  await setup.goto(`${factionPath}/datasheets`)
  const datasheetPath = (await setup.locator(`main a[href^="${factionPath}/datasheets/"]`).first().getAttribute('href'))!.split(/[?#]/)[0]!
  const storageState = await desktop.storageState()
  await desktop.close()
  console.log({ rosterPath, battlePath, factionPath, datasheetPath })

  const phone = await browser.newContext({ storageState, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
  const page = await phone.newPage()
  if (process.env.PERF_KEEP_ALIVE === 'off')
    await page.addInitScript(() => window.localStorage.setItem('praetorium.keep-alive-spike', 'off'))
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text().slice(0, 300)}`)
  })
  const counters = { requests: 0, ws: 0 }
  page.on('request', (request) => {
    if (!/\.(js|css|woff2?|svg|png|webp)(\?|$)/.test(request.url())) counters.requests += 1
  })
  const cdp = await phone.newCDPSession(page)
  await cdp.send('Network.enable')
  cdp.on('Network.webSocketFrameSent', () => (counters.ws += 1))
  await page.goto('/')
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  await settle(page)

  const roots: Record<TabName, string> = { Home: '/', Rosters: '/rosters', Battles: '/battles', Factions: '/factions', More: '/more' }
  // Warm every tab twice: first visits load code and data.
  for (let pass = 0; pass < 2; pass += 1) for (const tab of [...TABS.slice(1), 'Home'] as TabName[]) await tap(page, cdp, tab, roots[tab], counters)
  const heapAfterTabs = await heap(cdp)

  const rootTaps: Record<string, TapResult[]> = {}
  for (let round = 0; round < ROUNDS; round += 1)
    for (const tab of [...TABS.slice(1), 'Home'] as TabName[]) (rootTaps[tab] ??= []).push(await tap(page, cdp, tab, roots[tab], counters))

  // Scroll survival on a tab root: scroll Factions, leave, return.
  await tap(page, cdp, 'Factions', '/factions', counters)
  await page.evaluate(() => window.scrollTo(0, 1200))
  await page.waitForTimeout(300)
  const factionsScrolled = await page.evaluate(() => window.scrollY)
  await tap(page, cdp, 'Home', '/', counters)
  const factionsReturn = await tap(page, cdp, 'Factions', '/factions', counters)

  // Deep screens: each tab remembers a screen below its root, reached in the tab as a player would.
  await tap(page, cdp, 'Rosters', '/rosters', counters)
  await inTab(page, rosterPath)
  await tap(page, cdp, 'Battles', '/battles', counters)
  await inTab(page, battlePath)
  await tap(page, cdp, 'Factions', '/factions', counters)
  await inTab(page, factionPath)
  await tap(page, cdp, 'Home', '/', counters)
  const deep: Record<string, string> = { Rosters: rosterPath, Battles: battlePath, Factions: factionPath }
  for (const tab of ['Rosters', 'Battles', 'Factions', 'Home'] as TabName[]) await tap(page, cdp, tab, deep[tab] ?? '/', counters)
  const heapAfterDeep = await heap(cdp)
  const deepTaps: Record<string, TapResult[]> = {}
  for (let round = 0; round < ROUNDS; round += 1)
    for (const tab of ['Rosters', 'Battles', 'Factions', 'Home'] as TabName[])
      (deepTaps[tab] ??= []).push(await tap(page, cdp, tab, deep[tab] ?? '/', counters))

  // Inner scroll region: the builder's unit picker, scrolled, then left and reopened.
  await tap(page, cdp, 'Rosters', rosterPath, counters)
  const pickerScroll = await page.evaluate(() => {
    const element = [...document.querySelectorAll<HTMLElement>('[data-pane="picker"] [data-slot="scroll-area-viewport"]')].find(
      (candidate) => candidate.offsetParent !== null,
    )
    if (!element) return null
    element.scrollTop = 600
    return element.scrollTop
  })
  await tap(page, cdp, 'Home', '/', counters)
  await tap(page, cdp, 'Rosters', rosterPath, counters)
  const pickerAfter = await page.evaluate(() => {
    const element = [...document.querySelectorAll<HTMLElement>('[data-pane="picker"] [data-slot="scroll-area-viewport"]')].find(
      (candidate) => candidate.offsetParent !== null,
    )
    return element ? element.scrollTop : null
  })

  // Datasheet as the Factions tab's deep screen.
  await tap(page, cdp, 'Factions', factionPath, counters)
  await inTab(page, datasheetPath)
  await tap(page, cdp, 'Home', '/', counters)
  await tap(page, cdp, 'Factions', datasheetPath, counters)
  await tap(page, cdp, 'Home', '/', counters)
  const datasheetTaps: TapResult[] = []
  for (let round = 0; round < ROUNDS; round += 1) {
    datasheetTaps.push(await tap(page, cdp, 'Factions', datasheetPath, counters))
    await tap(page, cdp, 'Home', '/', counters)
  }

  // What the hidden trees hold now (spike only): which route each kept tab shows.
  const keptTabs = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-keep-alive-tab]')].map((element) => ({
      tab: element.dataset.keepAliveTab,
      hidden: getComputedStyle(element).display === 'none',
      heading: element.querySelector('h1')?.textContent?.slice(0, 60) ?? null,
      nodes: element.querySelectorAll('*').length,
    })),
  )
  const heapEnd = await heap(cdp)

  const summarise = (taps: Record<string, TapResult[]>) =>
    Object.fromEntries(
      Object.entries(taps).map(([tab, results]) => [
        tab,
        {
          medianMs: Math.round(median(results.map((result) => result.ms))),
          allMs: results.map((result) => Math.round(result.ms)),
          medianRequests: median(results.map((result) => result.requests)),
          medianWsFrames: median(results.map((result) => result.wsFrames)),
          rendered: results[results.length - 1]!.rendered,
          medianPhases: Object.fromEntries(
            Object.keys(results[0]!.phases).map((key) => [key, Math.round(median(results.map((result) => result.phases[key as keyof Phases])))]),
          ),
        },
      ]),
    )
  const report = {
    label: LABEL,
    at: new Date().toISOString(),
    loadAverage: os.loadavg(),
    rootReturn: summarise(rootTaps),
    deepReturn: summarise({ ...deepTaps, Datasheet: datasheetTaps }),
    heap: { afterVisitingFiveTabs: heapAfterTabs, afterDeepScreens: heapAfterDeep, end: heapEnd },
    scroll: { factionsScrolled, factionsReturnedTo: factionsReturn.scrollY, pickerScroll, pickerAfter },
    keptTabs,
    errors: [...new Set(errors)].slice(0, 40),
  }
  await mkdir(path.join(import.meta.dirname, 'results'), { recursive: true })
  await writeFile(path.join(import.meta.dirname, 'results', `${LABEL}.json`), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await phone.close()
})
