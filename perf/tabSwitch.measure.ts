// Tab switch lab (tmp/tab-switch-10x). Times phone tab taps to the first frame that shows the destination, for main,
// the frozen-screen prototype and the CSS keep-alive prototype, all from one production build.
import { test, type Browser, type BrowserContext, type CDPSession, type Page } from '@playwright/test'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { makeFixture } from './fixture'
import { startTrace } from './trace'
import { productSql } from '../e2e/storage'

type Tab = 'Home' | 'Rosters' | 'Battles' | 'Factions' | 'More'
type Fixture = Awaited<ReturnType<typeof makeFixture>>
type TraceEvent = { name: string; cat?: string; ph: string; ts: number; dur?: number; pid: number; tid: number; args?: unknown }
type Router = {
  subscribe(event: string, handler: (event: { toLocation: { pathname: string } }) => void): () => void
  preloadRoute(options: { href?: string }): Promise<unknown[] | undefined>
}
type LabWindow = Window & {
  __TSR_ROUTER__: Router
  __labPreloads: Record<string, string>
  __labTap: Promise<TapResult>
  __labCovers: { covered: boolean; at: number }[]
}
type TapResult = {
  shownHow: string
  shownHeading: string | null
  liveHeading: string | null
  capture: number | null
  frozenNodes: number | null
  released: string | null
  scrollY: number
  activeInHidden: boolean
}

const rounds = Number(process.env.PERF_ROUNDS ?? 7)
const variants = (process.env.PERF_VARIANTS ?? 'main,frozen,keep').split(',')
const scenarios = (process.env.PERF_SCENARIOS ?? 'roots,sheet,roster,cover,links').split(',')
const resultsDir = path.resolve(process.env.PERF_RESULTS ?? 'perf/results')
const normalize = (href: string) => new URL(href, 'http://localhost').pathname.replace(/\/$/, '') || '/'

// Links on the open screen: a kept tab hides its screen but leaves it in the document.
const MAIN = '[data-native-app-content] main:not([data-kept-hidden] main)'
const tabLink = (page: Page, tab: Tab) => page.locator('[data-native-app-tabs] a').filter({ hasText: tab })

async function open(browser: Browser, baseURL: string, fixture: Fixture, variant: string, native: boolean) {
  const context = await browser.newContext({
    baseURL, storageState: fixture.storageState, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
  })
  await context.addInitScript(({ variant, native }) => {
    localStorage.setItem('praetorium.tab-lab', variant)
    if (!native) return
    window.PraetoriumNative = { bridgeVersion: 3, capabilities: ['screen-cover'] }
    const covers: { covered: boolean; at: number }[] = []
    ;(window as unknown as LabWindow).__labCovers = covers
    window.ReactNativeWebView = {
      postMessage(message: string) {
        const action = JSON.parse(message)
        if (action.type === 'native-screen-cover') {
          covers.push({ covered: action.covered, at: performance.now() })
          performance.mark(`tab-lab:cover:${action.covered}`)
        }
      },
    }
    const mark = () => {
      if (!document.documentElement) return false
      document.documentElement.dataset.nativeApp = 'true'
      return true
    }
    if (!mark()) {
      const watch = new MutationObserver(() => mark() && watch.disconnect())
      watch.observe(document, { childList: true })
    }
  }, { variant, native })
  const page = await context.newPage()
  return { context, page }
}

async function settle(page: Page, ms = 1_200) {
  await page.waitForTimeout(ms)
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
}

async function trackPreloads(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as LabWindow
    w.__labPreloads = {}
    const router = w.__TSR_ROUTER__
    const preload = router.preloadRoute.bind(router)
    router.preloadRoute = async (options) => {
      if (!options.href) return preload(options)
      const key = new URL(options.href, location.origin).pathname.replace(/\/$/, '') || '/'
      w.__labPreloads[key] = 'pending'
      try {
        const result = await preload(options)
        w.__labPreloads[key] = result?.length ? 'loaded' : 'failed'
        return result
      } catch (error) {
        w.__labPreloads[key] = 'failed'
        throw error
      }
    }
  })
}

/** Arms the page to time the next tab tap: click → first frame showing the destination → live destination frame. */
async function arm(page: Page, href: string, id: string) {
  await page.evaluate(({ href, id }) => {
    const w = window as unknown as LabWindow
    const router = w.__TSR_ROUTER__
    const mark = (phase: string) => performance.mark(`tab-lab-h:${id}:${phase}`)
    const target = new URL(href, location.origin).pathname.replace(/\/$/, '') || '/'
    const isDestination = (pathname: string) => (pathname.replace(/\/$/, '') || '/') === target
    const afterFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => {
      const channel = new MessageChannel()
      channel.port1.onmessage = () => {
        channel.port1.close()
        channel.port2.close()
        resolve()
      }
      channel.port2.postMessage(null)
    }))
    // The first visible h1 outside hidden kept tabs, in the frozen copy when one is up.
    const heading = () => {
      const overlay = document.querySelector('[data-frozen-screen]')
      const scope = overlay ?? document.querySelector('[data-native-app-content]')
      const all = [...(scope?.querySelectorAll('h1') ?? [])].filter((h) => !h.closest('[data-kept-hidden]') && h.getClientRects().length)
      return all[0]?.textContent?.trim() ?? null
    }
    let clicked = false
    let shown = false
    let shownHow = 'render'
    let shownHeading: string | null = null
    performance.clearMarks()
    const start = () => {
      if (clicked) return
      window.removeEventListener('click', click, true)
      clicked = true
      mark('click')
    }
    const click: EventListener = (event) => {
      if (!(event.target instanceof Element) || !event.target.closest('a')) return
      start()
    }
    // On the window, ahead of the app's own capture listeners on the document, which may take the click over.
    window.addEventListener('click', click, true)
    const down = () => {
      document.removeEventListener('touchstart', down, true)
      mark('down')
    }
    document.addEventListener('touchstart', down, true)
    ;(w as unknown as { __labStart: () => void }).__labStart = start
    for (const [event, phase] of [['onBeforeNavigate', 'navigate'], ['onLoad', 'load']] as const) {
      const off = router.subscribe(event, ({ toLocation }) => {
        if (!clicked || !isDestination(toLocation.pathname)) return
        off()
        mark(phase)
      })
    }
    const onShown = (how: string) => {
      if (shown) return
      shown = true
      shownHow = how
      mark('shown')
      void afterFrame().then(() => {
        mark('paint')
        shownHeading = heading()
      })
    }
    const lab = (event: Event) => clicked && onShown((event as CustomEvent<string>).detail)
    window.addEventListener('tab-lab-shown', lab)
    w.__labTap = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Destination ${target} did not render`)), 15_000)
      const stop = router.subscribe('onRendered', ({ toLocation }) => {
        if (!clicked || !isDestination(toLocation.pathname)) return
        stop()
        clearTimeout(timeout)
        window.removeEventListener('tab-lab-shown', lab)
        mark('commit')
        onShown('render')
        void afterFrame().then(async () => {
          mark('live')
          // Wait out staged rows, the frozen copy's release and scroll retries.
          await new Promise((done) => setTimeout(done, 600))
          await afterFrame()
          mark('complete')
          const names = performance.getEntriesByType('mark').map((entry) => entry.name)
          const capture = names.find((name) => name.startsWith('tab-lab:capture:'))
          const nodes = names.find((name) => name.startsWith('tab-lab:frozen-nodes:'))
          const active = document.activeElement
          resolve({
            shownHow,
            shownHeading,
            liveHeading: heading(),
            capture: capture ? Number(capture.split(':')[3]) : null,
            frozenNodes: nodes ? Number(nodes.split(':')[2]) : null,
            released: names.find((name) => name.startsWith('tab-lab:released:'))?.split(':')[2] ?? null,
            scrollY: window.scrollY,
            activeInHidden: Boolean(active?.closest('[data-kept-hidden], [data-frozen-screen]')),
          })
        })
      })
    })
  }, { href, id })
}

async function tap(page: Page, tab: Tab, href: string, id: string) {
  await arm(page, href, id)
  await tabLink(page, tab).tap()
  return page.evaluate(() => (window as unknown as LabWindow).__labTap)
}

function traceTimes(trace: TraceEvent[], id: string) {
  const label = `tab-lab-h:${id}:`
  const marks = Object.fromEntries(
    trace.filter((e) => e.name.startsWith(label) && e.cat?.includes('blink.user_timing')).map((e) => [e.name.slice(label.length), e]),
  )
  const { click, paint, live, complete, down, navigate, load, commit } = marks
  if (!click || !paint || !live || !complete) throw new Error(`Incomplete marks for ${id}: ${Object.keys(marks).join(', ')}`)
  const main = trace.filter((e) => e.pid === click.pid && e.tid === click.tid && e.ph === 'X' && e.name === 'RunTask' && e.dur)
  const within = (from: number, to: number) => main.filter((e) => e.ts < to && e.ts + e.dur! > from)
  const afterPaint = within(paint.ts, live.ts)
  const cover = trace.filter((e) => e.name.startsWith('tab-lab:cover:false') && e.ts > click.ts)[0]
  return {
    paint: (paint.ts - click.ts) / 1_000,
    fromDown: down && down.ts <= click.ts ? (paint.ts - down.ts) / 1_000 : null,
    beforeRouter: navigate ? (navigate.ts - click.ts) / 1_000 : null,
    router: navigate && load ? (load.ts - navigate.ts) / 1_000 : null,
    commitAt: commit ? (commit.ts - click.ts) / 1_000 : null,
    live: (live.ts - click.ts) / 1_000,
    coverOff: cover ? (cover.ts - click.ts) / 1_000 : null,
    busyToPaint: within(click.ts, paint.ts).reduce((sum, e) => sum + Math.min(e.ts + e.dur!, paint.ts) - Math.max(e.ts, click.ts), 0) / 1_000,
    busy: within(click.ts, complete.ts).reduce((sum, e) => sum + Math.min(e.ts + e.dur!, complete.ts) - Math.max(e.ts, click.ts), 0) / 1_000,
    longestAfterPaint: afterPaint.reduce((max, e) => Math.max(max, e.dur!), 0) / 1_000,
    // Where the main thread went between the tap and the first paint, by trace event (nested events count twice).
    beforePaint: Object.entries(
      trace
        .filter((e) => e.pid === click.pid && e.tid === click.tid && e.ph === 'X' && e.dur && e.ts < paint.ts && e.ts + e.dur > click.ts && e.name !== 'RunTask')
        .reduce<Record<string, number>>((sums, e) => {
          const name = e.name === 'FunctionCall' || e.name === 'TimerFire' || e.name === 'EventDispatch' ? `${e.name}:${(e.args as { data?: { functionName?: string; type?: string } } | undefined)?.data?.type ?? (e.args as { data?: { functionName?: string } } | undefined)?.data?.functionName ?? ''}` : e.name
          sums[name] = (sums[name] ?? 0) + Math.min(e.ts + e.dur!, paint.ts) - Math.max(e.ts, click.ts)
          return sums
        }, {}),
    )
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, us]) => `${name} ${Math.round(us / 1_000)}`)
      .join(', '),
  }
}

async function memory(cdp: CDPSession, page: Page) {
  await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  const counters = await cdp.send('Memory.getDOMCounters')
  const elements = await page.evaluate(() => document.getElementsByTagName('*').length)
  return { heapMiB: usedSize / 1024 / 1024, nodes: counters.nodes, listeners: counters.jsEventListeners, elements }
}

async function scrollBy(page: Page, y: number) {
  await page.mouse.move(195, 500)
  await page.mouse.wheel(0, y)
  await page.waitForTimeout(400)
}

async function stripTabKey(page: Page, section: string) {
  await page.evaluate((section) => {
    const key = `praetorium.native-tab:${section}`
    const memory = JSON.parse(sessionStorage.getItem(key) ?? '{}')
    delete memory.key
    sessionStorage.setItem(key, JSON.stringify(memory))
  }, section)
}

type Step = { label: string; case: string; tab: Tab; href: string }

const HOLD_MS = Number(process.env.PERF_HOLD ?? 90)

/** A finger tap held for HOLD_MS, as on a phone, so intent preloading on touchstart gets its real head start. */
async function holdTap(page: Page, cdp: CDPSession, selector: string) {
  const target = page.locator(selector).first()
  await target.scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  const box = await target.boundingBox()
  if (!box) throw new Error(`No box for ${selector}`)
  const point = { x: box.x + Math.min(box.width / 2, 40), y: box.y + box.height / 2 }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await page.waitForTimeout(HOLD_MS)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

async function runScenario(browser: Browser, baseURL: string, fixture: Fixture, variant: string, scenario: string, round: number) {
  const native = scenario === 'cover'
  const { context, page } = await open(browser, baseURL, fixture, variant, native)
  const samples: Record<string, unknown>[] = []
  try {
    await page.goto('/')
    await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
    await trackPreloads(page)
    const roots = ['/rosters', '/battles', '/factions']
    await page.waitForFunction((roots) => roots.every((href) => (window as unknown as LabWindow).__labPreloads[href] === 'loaded'), roots, { timeout: 20_000 })
    await settle(page)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const measured: Step[] = []
    const stopTrace = await startTrace(cdp)
    const results: (TapResult & { step: Step; id: string })[] = []
    const measure = async (step: Step) => {
      const id = `${round}-${results.length}`
      results.push({ ...(await tap(page, step.tab, step.href, id)), step, id })
      measured.push(step)
      await settle(page)
    }
    const move = async (tab: Tab, href: string) => {
      await arm(page, href, 'move')
      await tabLink(page, tab).tap()
      await page.evaluate(() => (window as unknown as LabWindow).__labTap)
      await settle(page)
    }
    const follow = async (href: string) => {
      await page.locator(`${MAIN} a[href="${href}"]`).first().click()
      await page.waitForURL((url) => normalize(url.pathname) === normalize(href))
      await settle(page)
    }
    let extra: Record<string, unknown> = {}
    const measureLink = async (label: string, kase: string, href: string) => {
      const id = `${round}-${results.length}`
      await arm(page, href, id)
      await holdTap(page, cdp, `${MAIN} a[href="${href}"]`)
      results.push({ ...(await page.evaluate(() => (window as unknown as LabWindow).__labTap)), step: { label, case: kase, tab: 'Home', href }, id })
      await settle(page)
    }
    const measureBack = async (label: string, href: string) => {
      const id = `${round}-${results.length}`
      await arm(page, href, id)
      await page.evaluate(() => {
        ;(window as unknown as { __labStart: () => void }).__labStart()
        history.back()
      })
      results.push({ ...(await page.evaluate(() => (window as unknown as LabWindow).__labTap)), step: { label, case: 'back', tab: 'Home', href }, id })
      await settle(page)
    }
    if (scenario === 'links') {
      await move('Factions', '/factions')
      await measureLink('Faction list → faction', 'link-first', fixture.faction)
      await measureBack('Back → faction list', '/factions')
      await measureLink('Faction list → faction (again)', 'link-again', fixture.faction)
      await measureLink('Faction → datasheet list', 'link-first', fixture.list)
      await measureLink('Datasheet list → datasheet', 'link-first', fixture.datasheet)
      await measureBack('Back → datasheet list', fixture.list)
      await measureBack('Back → faction', fixture.faction)
      await move('Rosters', '/rosters')
      await measureLink('Roster list → saved roster', 'link-first', fixture.roster)
      await measureBack('Back → roster list', '/rosters')
      await measureLink('Roster list → saved roster (again)', 'link-again', fixture.roster)
      await move('Battles', '/battles')
      await measureLink('Battle list → battle', 'link-first', fixture.battle)
      await measureBack('Back → battle list', '/battles')
      extra = { linkArea: await page.evaluate(() => {
        // How much of a list screen a scroll can start on a link: a navigation on touchstart would fire there.
        let hits = 0
        let total = 0
        for (let y = 60; y < innerHeight - 70; y += 20) for (let x = 10; x < innerWidth; x += 20) {
          total++
          if (document.elementFromPoint(x, y)?.closest('main a, main button')) hits++
        }
        return hits / total
      }) }
    } else if (scenario === 'roots') {
      await measure({ label: 'Factions first', case: 'first', tab: 'Factions', href: '/factions' })
      await measure({ label: 'Rosters first', case: 'first', tab: 'Rosters', href: '/rosters' })
      await measure({ label: 'Battles first', case: 'first', tab: 'Battles', href: '/battles' })
      await measure({ label: 'Home return', case: 'root', tab: 'Home', href: '/' })
      await measure({ label: 'Factions return', case: 'root', tab: 'Factions', href: '/factions' })
      await measure({ label: 'Rosters return', case: 'root', tab: 'Rosters', href: '/rosters' })
      await measure({ label: 'Battles return', case: 'root', tab: 'Battles', href: '/battles' })
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
      extra = { memory: await memory(cdp, page) }
    } else if (scenario === 'sheet' || scenario === 'cover') {
      await move('Factions', '/factions')
      await follow(fixture.faction)
      await follow(fixture.list)
      await follow(fixture.datasheet)
      await scrollBy(page, 700)
      await move('Home', '/')
      if (scenario === 'sheet') {
        await measure({ label: 'Datasheet return (history)', case: 'deep', tab: 'Factions', href: fixture.datasheet })
        await move('Home', '/')
      }
      await stripTabKey(page, 'factions')
      await measure({
        label: scenario === 'cover' ? 'Datasheet return (iOS cover)' : 'Datasheet return (parents)',
        case: scenario === 'cover' ? 'cover' : 'deep', tab: 'Factions', href: fixture.datasheet,
      })
      // Back from the reopened datasheet climbs to its list, whichever way it came back.
      await page.evaluate(() => history.back())
      await page.waitForURL((url) => normalize(url.pathname) === normalize(fixture.list), { timeout: 10_000 }).catch(() => undefined)
      await settle(page, 1_500)
      extra = {
        backTo: await page.evaluate(() => location.pathname),
        backRows: await page.locator(`${MAIN} a[href^="${fixture.list}/"]`).count(),
        covers: native ? await page.evaluate(() => (window as unknown as LabWindow).__labCovers) : undefined,
      }
    } else if (scenario === 'roster') {
      await move('Rosters', '/rosters')
      await follow(fixture.roster)
      await page.locator('[data-slot="roster-units"]').waitFor()
      await page.mouse.move(195, 600)
      await page.mouse.wheel(0, 500)
      await settle(page)
      const regionBefore = await page.evaluate(() => document.querySelector('[data-slot="roster-units"]')?.scrollTop ?? null)
      await move('Home', '/')
      await measure({ label: 'Saved roster return (history)', case: 'deep', tab: 'Rosters', href: fixture.roster })
      extra = {
        regionBefore,
        regionAfter: await page.evaluate(() => document.querySelector('[data-native-app-content] [data-slot="roster-units"]')?.scrollTop ?? null),
      }
    }
    const trace = await stopTrace()
    for (const result of results) {
      const { step, id, ...rest } = result
      samples.push({ round, variant, scenario, ...step, ...rest, ...traceTimes(trace, id) })
    }
    if (samples.length) Object.assign(samples[samples.length - 1]!, extra)
    return samples
  } finally {
    await context.close()
  }
}

/** Correctness probes, once per variant: stale data, a tap during the swap, screen reader tree, back. */
async function checks(browser: Browser, baseURL: string, fixture: Fixture, variant: string) {
  const { context, page } = await open(browser, baseURL, fixture, variant, false)
  const out: Record<string, unknown> = {}
  try {
    await page.goto('/')
    await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
    await settle(page, 2_500)
    const cdp = await context.newCDPSession(page)
    // Stale data: a list renamed on another device while its tab is away.
    await tabLink(page, 'Rosters').tap()
    await page.locator('[data-native-app-content] [data-roster]').first().waitFor()
    await settle(page)
    await tabLink(page, 'Home').tap()
    await settle(page)
    const rosterId = fixture.roster.split('/').at(-1)!
    const renamed = `Renamed ${Date.now()}`
    await productSql`UPDATE rosters SET name = ${renamed} WHERE id = ${rosterId}`
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await arm(page, '/rosters', 'stale')
    const sawNew: Record<string, string> = {}
    await tabLink(page, 'Rosters').tap()
    let waited = 0
    for (const at of [0, 100, 300, 1_000, 3_000, 6_000]) {
      await page.waitForTimeout(at - waited)
      waited = at
      sawNew[`${at}ms`] = await page.evaluate((renamed) => {
        const overlay = document.querySelector('[data-frozen-screen]')
        const scope = overlay ?? document.querySelector('[data-keep-alive-tab]:not([data-kept-hidden])') ?? document.querySelector('[data-native-app-content]')
        return `${overlay ? 'frozen' : 'live'}:${(scope?.textContent ?? '').includes(renamed) ? 'new' : 'old'}`
      }, renamed)
    }
    out.stale = sawNew
    await page.evaluate(() => (window as unknown as LabWindow).__labTap).catch(() => undefined)
    await page.reload()
    await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
    await page.waitForTimeout(1_500)
    out.staleAfterReload = (await page.locator(MAIN).first().textContent())?.includes(renamed) ? 'new' : 'old'
    await page.evaluate(() => (window as unknown as LabWindow).__labTap).catch(() => undefined)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await settle(page)

    // Screen reader tree: one copy of the destination, none of the other kept tabs.
    await tabLink(page, 'Factions').tap()
    await page.locator('[data-native-app-content] [data-faction]').first().waitFor()
    await settle(page)
    await tabLink(page, 'Home').tap()
    await settle(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await arm(page, '/factions', 'a11y')
    await tabLink(page, 'Factions').tap()
    const axCount = async () => {
      const { nodes } = await cdp.send('Accessibility.getFullAXTree')
      const shown = nodes.filter((node) => !node.ignored)
      const names = shown.map((node) => String(node.name?.value ?? ''))
      return {
        h1: shown.filter((node) => node.role?.value === 'heading' && node.properties?.some((p) => p.name === 'level' && p.value.value === 1)).map((node) => String(node.name?.value ?? '')),
        rosterRows: names.filter((name) => /Lab roster 0/.test(name)).length,
      }
    }
    out.axDuringSwap = await axCount()
    await page.evaluate(() => (window as unknown as LabWindow).__labTap)
    await settle(page)
    out.axAfter = await axCount()

    // A tap on the screen while it is still being swapped in.
    await tabLink(page, 'Home').tap()
    await settle(page)
    await arm(page, '/factions', 'tap-swap')
    // Every address the router draws, to see what undoes the tapped link.
    await page.evaluate(() => {
      const w = window as unknown as LabWindow & { __labPaths: string[] }
      w.__labPaths = []
      w.__TSR_ROUTER__.subscribe('onRendered', ({ toLocation }) => w.__labPaths.push(`render ${toLocation.pathname}`))
      window.addEventListener('popstate', () => w.__labPaths.push(`popstate ${location.pathname}`), true)
      document.addEventListener('click', (event) => w.__labPaths.push(`click ${(event.target as Element).closest('a')?.getAttribute('href') ?? '-'}${event.defaultPrevented ? ' prevented' : ''}`), true)
    })
    await tabLink(page, 'Factions').tap()
    await page.waitForTimeout(30)
    const link = page.locator(`[data-frozen-screen] [data-faction="Aeldari"] a, ${MAIN} [data-faction="Aeldari"] a`).first()
    const box = await link.boundingBox().catch(() => null)
    out.tapSwapTarget = box ? await link.evaluate((node) => (node.closest('[data-frozen-screen]') ? 'frozen' : 'live')) : 'none'
    if (box) await page.touchscreen.tap(box.x + Math.min(box.width / 2, 40), box.y + box.height / 2)
    await page.waitForURL((url) => normalize(url.pathname) === normalize(fixture.faction), { timeout: 8_000 }).then(() => (out.tapDuringSwap = 'followed'), () => (out.tapDuringSwap = `stayed at ${page.url()}`))
    out.tapSwapPaths = await page.evaluate(() => (window as unknown as { __labPaths: string[] }).__labPaths)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await settle(page)
    out.factionsMemory = await page.evaluate(() => JSON.parse(sessionStorage.getItem('praetorium.native-tab:factions') ?? 'null')?.href)
  } finally {
    await context.close()
  }
  return out
}

test('tab switch lab', async ({ browser, baseURL }) => {
  if (!baseURL || !process.env.PLAYWRIGHT_DATA_ROOT) throw new Error('Point at an isolated stack with PLAYWRIGHT_PORT and PLAYWRIGHT_DATA_ROOT')
  await mkdir(resultsDir, { recursive: true })
  const fixture = await makeFixture(browser, baseURL)
  console.log('Lab fixture', fixture.details)
  const samples: Record<string, unknown>[] = []
  const probes: Record<string, unknown> = {}
  const file = path.join(resultsDir, process.env.PERF_FILE ?? 'tab-switch.json')
  // Write then rename: a run cut off mid-save left an empty file.
  const save = async () => {
    await writeFile(`${file}.tmp`, JSON.stringify({ browser: browser.version(), fixture: fixture.details, rounds, variants, samples, probes }, null, 2) + '\n')
    await rename(`${file}.tmp`, file)
  }
  if (process.env.PERF_CHECKS !== '0') {
    for (const variant of variants) {
      probes[variant] = await checks(browser, baseURL, fixture, variant).catch((error) => ({ error: String(error) }))
      console.log(variant, JSON.stringify(probes[variant]))
      await save()
    }
  }
  for (let round = 0; round < rounds; round++) {
    for (let index = 0; index < variants.length; index++) {
      const variant = variants[(round + index) % variants.length]!
      for (const scenario of scenarios) {
        try {
          const got = await runScenario(browser, baseURL, fixture, variant, scenario, round + 1)
          samples.push(...got)
          console.log(`round ${round + 1} ${variant} ${scenario}: ${got.map((s) => `${s.label} ${Math.round(s.paint as number)}/${Math.round(s.live as number)}`).join(', ')}`)
        } catch (error) {
          samples.push({ round: round + 1, variant, scenario, error: String(error).slice(0, 400) })
          console.log(`round ${round + 1} ${variant} ${scenario}: FAILED ${String(error).slice(0, 200)}`)
        }
        await save()
      }
    }
  }
})
