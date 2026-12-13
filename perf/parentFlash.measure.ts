import { expect, test, type Browser, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { addUnit, retryUntilVisible, seededRoster, signUp } from '../e2e/account'
import { NATIVE_BRIDGE_SCRIPT } from '../mobile/src/nativeActions'
import { startTrace } from './trace'

const fixtureName = 'Parent Flash Lab'
const faction = '/factions/necrons'
const list = faction + '/datasheets'
const sheet = list + '/necron-warriors'
const tab = (page: Page, name: string) => page.locator('[data-native-app-tabs]').getByRole('link', { name, exact: true })
const content = '[data-native-app-content]'
const mainLink = (page: Page, href: string) => page.locator(`${content} a[href="${href}"], ${content} a[href="${href}/"]`).first()

type Mode = 'opaque' | 'missing' | 'late' | 'none' | 'expire'
type Targets = 'Rosters' | 'Factions'
type Event = { ms: number; event: string; screen?: string; delta?: number; index?: number; length?: number }
type Entry = { href: string; index: number; key: string; boundary?: number }
type Memory = { href: string; key?: string }
type Location = { href: string; pathname: string }
type Router = {
  state: { location: Location; resolvedLocation?: Location }
  subscribe: (event: string, handler: (input: { toLocation: Location }) => void) => () => void
  navigate: (options: { href: string; replace?: boolean; viewTransition?: boolean }) => Promise<void>
  history: { flush: () => void }
}
type Lab = {
  events: Event[]
  start: number
  docs: number
  rendered: string
  entries: Record<string, Entry>
  drops: Record<string, 'cap' | 'pruned' | 'replaced'>
  mode: Mode
  renderedAtTap?: string
}

declare global {
  interface Window {
    __TSR_ROUTER__: Router
    parentFlash: Lab
  }
}

async function instrument(page: Page, mode: Mode) {
  const install = (mode: Mode) => {
    const clean = (path: string) => path.replace(/\/$/, '') || '/'
    const docs = Number(sessionStorage.getItem('parent-flash-docs') ?? 0) + 1
    sessionStorage.setItem('parent-flash-docs', String(docs))
    const lab: Lab = (window.parentFlash = { docs, entries: {}, drops: {}, events: [], start: 0, rendered: '', mode })
    const record = (event: string, value: Omit<Event, 'ms' | 'event'> = {}) => {
      if (!lab.start) return
      lab.events.push({ ms: Math.round(performance.now() - lab.start), event, ...value })
      if (event === 'frame') performance.mark('parent-flash:frame:' + value.screen)
    }
    const screen = () => {
      const area = document.querySelector('[data-native-app-content]')
      if (area?.querySelector('[data-roster-builder]')) return 'roster'
      if (!area?.childElementCount) return 'pending'
      return lab.rendered || clean(location.pathname)
    }
    const track = (kind: 'push' | 'replace' | 'popstate') => {
      const { __TSR_index: index, __TSR_key: key, tabEntry: boundary } = history.state ?? {}
      if (typeof index === 'number' && typeof key === 'string') {
        for (const [k, entry] of Object.entries(lab.entries)) {
          if (kind === 'push' && (entry.index >= index || entry.index <= index - 50)) {
            lab.drops[k] = entry.index >= index ? 'pruned' : 'cap'
            delete lab.entries[k]
          } else if (kind === 'replace' && entry.index === index && k !== key) {
            lab.drops[k] = 'replaced'
            delete lab.entries[k]
          }
        }
        lab.entries[key] = { href: clean(location.pathname), index, key, boundary }
      }
      record(kind, { index, length: history.length, screen: clean(location.pathname) })
    }

    for (const kind of ['pushState', 'replaceState'] as const) {
      const original = history[kind].bind(history)
      history[kind] = (state, unused, url) => {
        original(state, unused, url)
        track(kind === 'pushState' ? 'push' : 'replace')
      }
    }
    const go = history.go.bind(history)
    history.go = (delta) => {
      record('go', { delta })
      go(delta)
    }
    window.addEventListener('popstate', () => track('popstate'))
    window.addEventListener('pageshow', (event) => record(event.persisted ? 'pageshow-restored' : 'pageshow'))
    window.addEventListener('hashchange', () => record('hashchange'))
    if (document.startViewTransition) {
      const transition = document.startViewTransition.bind(document)
      document.startViewTransition = ((update) => {
        record('view-transition')
        return transition(update)
      }) as typeof document.startViewTransition
    }

    let cover: string | null = null
    let late = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const install = (from: string) => {
      cover = from
      record('snapshot', { screen: from })
      timer = setTimeout(() => {
        cover = null
        record('timeout', { screen: screen() })
      }, 2_000)
    }
    window.ReactNativeWebView = {
      postMessage(json) {
        const message = JSON.parse(json)
        if (message.type === 'native-open-window') {
          const url = new URL(message.url)
          if (url.origin === location.origin) setTimeout(() => location.assign(url.href), 0)
          return
        }
        if (message.type !== 'native-screen-cover') return
        record(message.covered ? 'cover-on' : 'cover-off', { screen: screen() })
        clearTimeout(timer)
        cover = null
        late = false
        if (!message.covered) return
        if (lab.mode === 'opaque' || lab.mode === 'expire') install(screen())
        if (lab.mode === 'late') late = true
      },
    }
    window.PraetoriumNative = { bridgeVersion: 3, capabilities: mode !== 'none' ? ['back-gesture', 'screen-cover'] : ['back-gesture'] }

    let last = ''
    let lastVisible = ''
    let previousStart = 0
    const raf = () => {
      if (!lab.start) {
        requestAnimationFrame(raf)
        return
      }
      if (lab.start !== previousStart) {
        previousStart = lab.start
        last = ''
        lastVisible = ''
      }
      const current = screen()
      if (late && current !== cover && current !== lab.renderedAtTap && current !== 'pending') {
        late = false
        install(current)
      }
      const visible = cover ?? current
      if (current !== last || visible !== lastVisible) {
        const domChanged = current !== last
        const visibleChanged = visible !== lastVisible
        last = current
        lastVisible = visible
        // Sample through a task scheduled from rAF, after the frame's rendering opportunity.
        setTimeout(() => {
          if (domChanged) record('frame', { screen: current })
          if (visibleChanged) record('visible', { screen: visible })
        }, 0)
      }
      requestAnimationFrame(raf)
    }
    requestAnimationFrame(raf)
  }
  // Evaluate the bridge as part of the injected program so the page's CSP does not block string evaluation.
  await page.addInitScript({ content: `if (window === window.top) { ${NATIVE_BRIDGE_SCRIPT};(${install.toString()})(${JSON.stringify(mode)}); }` })
}

const normalize = (href: string) => new URL(href, 'https://test.invalid').pathname.replace(/\/$/, '') || '/'

async function connect(page: Page) {
  await page.waitForFunction(() => window.__TSR_ROUTER__?.state.resolvedLocation, undefined, { timeout: 8_000 })
  await page.evaluate(() => {
    const router = window.__TSR_ROUTER__
    const lab = window.parentFlash
    lab.rendered = router.state.resolvedLocation!.pathname.replace(/\/$/, '') || '/'
    router.subscribe('onRendered', ({ toLocation }) => {
      lab.rendered = toLocation.pathname.replace(/\/$/, '') || '/'
      if (lab.start) lab.events.push({ ms: Math.round(performance.now() - lab.start), event: 'rendered', screen: lab.rendered })
    })
  })
  await expect(page.locator('[data-native-app-tabs]')).toBeVisible()
}

async function at(page: Page, href: string) {
  await page.waitForFunction((wanted) => {
    const actual = window.parentFlash.rendered
    const current = location.pathname.replace(/\/$/, '') || '/'
    return current === wanted && actual === wanted
  }, normalize(href), { timeout: 8_000 })
}

async function tap(page: Page, name: string, href: string) {
  if (process.env.PERF_DEBUG) console.log('tap', name, href.replace(/\/rosters\/[^/?#]+/, '/rosters/:fixture'))
  await tab(page, name).click({ timeout: 8_000 })
  await at(page, href)
}

async function link(page: Page, href: string) {
  await mainLink(page, href).click({ timeout: 8_000 })
  await at(page, href)
}

async function navigate(page: Page, href: string, replace = false) {
  await page.evaluate(({ href, replace }) => window.__TSR_ROUTER__.navigate({ href, replace, viewTransition: false }), { href, replace })
  await at(page, href)
}

async function canonical(page: Page, target: Targets, roster: string) {
  if (target === 'Rosters') {
    await tap(page, target, '/rosters')
    await mainLink(page, roster).click({ timeout: 8_000 })
    await at(page, roster)
  } else {
    await tap(page, target, '/factions')
    await link(page, faction)
    await link(page, list)
    await link(page, sheet)
  }
}

async function loadout(page: Page) {
  await page.locator('[data-unit="Necron Warriors"]').getByRole('button', { name: /^Necron Warriors/ }).tap({ timeout: 8_000 })
  await expect(page.locator('a[data-slot="full-datasheet-link"]')).toBeVisible()
}

async function current(page: Page) {
  return page.evaluate(() => ({ index: history.state?.__TSR_index as number, length: history.length, docs: window.parentFlash.docs }))
}

async function memory(page: Page, target: Targets) {
  return page.evaluate((section) => JSON.parse(sessionStorage.getItem('praetorium.native-tab:' + section) ?? 'null') as Memory | null, target.toLowerCase())
}

async function settle(page: Page) {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))))
}

async function backTo(page: Page, index: number, href: string) {
  const pos = await current(page)
  await page.evaluate((delta) => history.go(delta), index - pos.index)
  await at(page, href)
}

async function measure(page: Page, target: Targets, destination: string, mode: Mode, cpu: number) {
  const before = await memory(page, target)
  expect(normalize(before!.href)).toBe(normalize(destination))
  if (mode === 'expire') {
    // Let navigation commit the destination after the Swift watchdog would have removed its cover.
    await page.evaluate((pathname) => {
      const router = window.__TSR_ROUTER__
      const original = router.navigate.bind(router)
      router.navigate = async (options) => {
        if (new URL(options.href, location.href).pathname.replace(/\/$/, '') === pathname)
          await new Promise((done) => setTimeout(done, 2_050))
        return original(options)
      }
    }, normalize(destination))
  }
  const capturePaint = Boolean(process.env.PERF_TRACE)
  const cdp = cpu > 1 || capturePaint ? await page.context().newCDPSession(page) : null
  if (cpu > 1 && cdp) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
  const stopTrace = capturePaint && cdp ? await startTrace(cdp) : null
  const classification = await page.evaluate(({ mode, key }) => {
    const lab = window.parentFlash
    const entry = key ? lab.entries[key] : undefined
    const drop = key ? lab.drops[key] : undefined
    const clean = (href: string) => href.replace(/\/rosters\/[^/?#]+/, '/rosters/:fixture')
    const pos = history.state.__TSR_index as number
    const trail = entry
      ? Object.values(lab.entries).filter((candidate) => candidate.index <= entry.index && candidate.index >= entry.index - 5)
          .map(({ href, index, boundary }) => ({ href: clean(href), index, boundary }))
      : []
    lab.mode = mode
    window.PraetoriumNative = { bridgeVersion: 3, capabilities: mode === 'none' ? ['back-gesture'] : ['back-gesture', 'screen-cover'] }
    lab.events = []
    document.addEventListener('click', () => {
      lab.renderedAtTap = lab.rendered
      lab.start = performance.now()
      performance.mark('parent-flash:tap')
    }, { capture: true, once: true })
    return { position: pos, length: history.length, documents: lab.docs, remembered: entry?.index, drop, trail }
  }, { mode, key: before?.key })
  await tap(page, target, destination)
  await page.waitForFunction(() => {
    const events = window.parentFlash.events
    return !events.some(({ event }) => event === 'cover-on') || events.some(({ event }) => event === 'cover-off')
  }, undefined, { timeout: 5_000 })
  await settle(page)
  const events = await page.evaluate(() => window.parentFlash.events.map((event) => ({
    ...event,
    ...(event.screen ? { screen: event.screen.replace(/\/rosters\/[^/?#]+/, '/rosters/:fixture') } : {}),
  })))
  const parents = target === 'Rosters' ? ['/rosters'] : ['/factions', faction, list]
  const opened = events.findIndex(({ event }) => event === 'cover-on' || event === 'push' || event === 'go')
  const after = events.slice(opened < 0 ? 0 : opened)
  const during = (event: string) => after.filter((e) => e.event === event && parents.includes(e.screen ?? ''))
  const destLabel = target === 'Rosters' ? 'roster' : normalize(destination)
  const trace = await stopTrace?.()
  const tapMark = trace?.find(({ name }) => name === 'parent-flash:tap')
  const paintTimes = tapMark && trace?.filter(({ name, pid, tid, ts }) =>
    name === 'Paint' && ts > tapMark.ts && pid === tapMark.pid && tid === tapMark.tid
  ).map(({ ts }) => Math.round((ts - tapMark.ts) / 1_000))
  await cdp?.detach()
  const destinationFrame = after.find((e) => e.event === 'frame' && e.screen === destLabel)
  return {
    ...classification,
    reuse: events.some(({ event }) => event === 'go'),
    parentDraw: during('frame').map(({ screen, ms }) => [screen, ms]),
    parentVisible: during('visible').map(({ screen, ms }) => [screen, ms]),
    destinationFrame: destinationFrame?.ms,
    paintTimes,
    coverOff: events.find(({ event }) => event === 'cover-off')?.ms,
    events,
  }
}

async function collectFixture(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL })
  try {
    const page = await context.newPage()
    const account = await signUp(page, fixtureName)
    await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: fixtureName })
    await addUnit(page, 'Necron Warriors')
    return { storage: await context.storageState(), roster: normalize(page.url()), account }
  } finally {
    await context.close()
  }
}

const roots: Record<string, string> = { Home: '/', Battles: '/battles', More: '/more', Factions: '/factions', Rosters: '/rosters' }

async function mixed(page: Page, target: Targets, count: number) {
  const available = ['Home', 'Battles', 'Factions', 'More', 'Rosters'].filter((tabName) => tabName !== target)
  for (let step = 0; step < count; step++) {
    // All the other tabs, with a different visit order every other cycle.
    const cycle = Math.floor(step / available.length)
    const order = cycle % 2 === 0 ? available : [available[1]!, available[0]!, available[3]!, available[2]!]
    const tabName = order[step % available.length]!
    await tap(page, tabName, roots[tabName]!)
  }
}

async function setup(page: Page, scenario: string, target: Targets, roster: string) {
  const destination = target === 'Rosters' ? roster : sheet
  const another = target === 'Rosters' ? 'Factions' : 'Rosters'
  const otherDestination = another === 'Rosters' ? roster : sheet
  if (scenario === 'direct' || scenario === 'legacy-link') {
    await page.goto(scenario === 'direct' ? destination : faction + '/necron-warriors')
    await connect(page)
    await at(page, destination)
    await tap(page, 'Home', '/')
    return
  }
  await page.goto('/')
  await connect(page)
  if (scenario === 'global-search') {
    const open = page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).first()
    const input = page.getByPlaceholder('Search everything…')
    await retryUntilVisible(input, () => open.click({ timeout: 8_000 }))
    await input.fill('Necron Warriors', { timeout: 8_000 })
    await page.getByRole('option', { name: /Necron Warriors/ }).first().click({ timeout: 8_000 })
    await at(page, destination)
    await tap(page, 'Home', '/')
    return
  }
  const long = /^(?:long|ahead|prune)-(\d+)$/.exec(scenario)
  if (scenario === 'forward' || scenario === 'prune' || scenario.startsWith('ahead-') || scenario.startsWith('prune-')) {
    await canonical(page, another, roster)
    if (long) {
      // Keep the other target's trail behind us. A browser Back to it, or a tab return, makes the later target forward.
      for (let step = 0; step < Number(long[1]); step++) {
        const name = ['Home', 'Battles', 'More'][step % 3]!
        await tap(page, name, roots[name]!)
      }
    }
    await canonical(page, target, roster)
    if (long) {
      // The earlier deep tab may have aged out. Make a recent ordinary Back landing on the preceding tab.
      // Step back across the target's trail to the screen that opened it.
      const parents = target === 'Rosters' ? 1 : 3
      const position = await current(page)
      const prior = ['Home', 'Battles', 'More'][(Number(long[1]) - 1) % 3]!
      await backTo(page, position.index - parents - 1, roots[prior]!)
    } else await tap(page, another, otherDestination)
    if (scenario.startsWith('prune')) {
      const pushTab = new URL(page.url()).pathname === '/' ? 'Battles' : 'Home'
      await tap(page, pushTab, roots[pushTab]!)
    }
    return
  }
  if (scenario === 'above' || scenario === 'above-home' || scenario === 'blank') {
    await canonical(page, 'Rosters', roster)
    await loadout(page)
    const fullLink = page.locator('a[data-slot="full-datasheet-link"]')
    if (scenario === 'blank') {
      await fullLink.evaluate((el) => {
        const link = document.createElement('a')
        link.href = (el as HTMLAnchorElement).href
        link.target = '_blank'
        document.body.appendChild(link)
        link.click()
        link.remove()
      })
      await page.waitForFunction(() => window.parentFlash?.docs === 2, undefined, { timeout: 8_000 })
      await connect(page)
    } else {
      await expect(fullLink).toHaveAttribute('data-opens-above', '')
      await fullLink.click()
    }
    await at(page, sheet)
    if (target === 'Factions' && scenario === 'above-home') await tap(page, 'Home', '/')
    else if (target === 'Factions') await tap(page, 'Rosters', roster)
    return
  }
  await canonical(page, target, roster)
  if (scenario === 'hash') await navigate(page, destination + '#lab-fragment')
  if (scenario === 'search-push') await navigate(page, destination + '?from=search')
  if (scenario === 'replace') await navigate(page, destination + '?from=search', true)
  if (scenario === 'same-path-native-hash') {
    await page.evaluate(() => { location.hash = 'lab-native-fragment' })
    await page.waitForFunction(() => location.hash === '#lab-native-fragment')
    await settle(page)
  }
  if (scenario === 'pane') await loadout(page)
  if (long) {
    await mixed(page, target, Number(long[1]))
    return
  }
  if (scenario === 'warm-link' || scenario === 'push-open') {
    // Both shell paths inject applicationNavigationScript, which assigns the hosted URL in this WebView.
    await page.evaluate((href) => location.assign(href), scenario === 'push-open' ? '/battles?notice=lab' : '/battles')
    await page.waitForFunction(() => window.parentFlash?.docs === 2, undefined, { timeout: 8_000 })
    await connect(page)
    return
  }
  if (scenario === 'external') {
    // Simulate the shell opening an external browser and keeping this WebView. The bridge consumes the click.
    await page.evaluate(() => {
      const external = document.createElement('a')
      external.href = 'https://example.test/'
      external.target = '_blank'
      document.body.appendChild(external)
      external.click()
      external.remove()
    })
  }
  await tap(page, 'Home', '/')
  if (scenario === 'reload') {
    await page.reload()
    await connect(page)
  }
}

test('phone tab history and replay', async ({ browser, baseURL }, testInfo) => {
  if (!baseURL) throw new Error('Set PLAYWRIGHT_PORT and PLAYWRIGHT_DATA_ROOT')
  const fixture = await collectFixture(browser, baseURL)
  const scenarios = (process.env.PERF_SCENARIOS ?? 'short,long-60,long-80,long-100,forward,prune,above,pane,hash,replace,reload').split(',')
  const modes = (process.env.PERF_MODES ?? 'missing').split(',') as Mode[]
  const requestedTargets = (process.env.PERF_TARGETS ?? 'Rosters,Factions').split(',') as Targets[]
  const out = process.env.PERF_RESULTS ?? '/tmp/parent-flash-results.json'
  const cpu = Number(process.env.PERF_CPU ?? 1)
  const results: unknown[] = []
  const failures: string[] = []
  for (const scenario of scenarios) {
    const targets = scenario === 'pane' || scenario === 'blank' ? ['Rosters'] as const
      : scenario === 'legacy-link' || scenario === 'sign-in' || scenario === 'global-search' ? ['Factions'] as const
      : requestedTargets
    for (const target of targets) {
      for (const mode of modes) {
        const storageState = scenario === 'sign-in' ? undefined : fixture.storage
        const context = await browser.newContext({ baseURL, storageState, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
        try {
          const page = await context.newPage()
          if (process.env.PERF_DEBUG) page.on('pageerror', (error) => console.log('pageerror', error.message))
          await instrument(page, 'opaque')
          if (scenario === 'sign-in') {
            await page.goto('/')
            await connect(page)
            await canonical(page, target, fixture.roster)
            // Issue the real email sign-in request in this browser context, then perform the sign-in page's document replacement.
            const response = await page.request.post('/api/auth/sign-in/email', { data: fixture.account, headers: { origin: baseURL } })
            expect(response.ok()).toBe(true)
            await page.evaluate(() => location.replace('/'))
            await page.waitForFunction(() => window.parentFlash?.docs === 2, undefined, { timeout: 8_000 })
            await connect(page)
          } else await setup(page, scenario, target, fixture.roster)
          const data = await measure(page, target, target === 'Rosters' ? fixture.roster : sheet, mode, cpu)
          console.log(JSON.stringify({ scenario, target, mode, reuse: data.reuse, drop: data.drop, position: data.position,
            remembered: data.remembered, length: data.length, documents: data.documents, frames: data.parentDraw, visible: data.parentVisible,
            firstDestination: data.destinationFrame, release: data.coverOff,
            go: data.events.filter(({ event }) => event === 'go' || event === 'popstate' || event === 'view-transition').map(({ event, delta, index }) => [event, delta ?? index]),
          }))
          results.push({ browser: testInfo.project.use.browserName ?? 'chromium', scenario, target, mode, ...data })
        } catch (error) {
          const details = String(error).replace(/\/rosters\/[^/?#\s"']+/g, '/rosters/:fixture')
          failures.push([scenario, target, mode, details].join(' '))
          console.log('Failed case', scenario, target, mode, details)
        } finally {
          await writeFile(out, JSON.stringify(results, null, 2) + '\n')
          await context.close()
        }
      }
    }
  }
  expect(failures).toEqual([])
})

test('browser history limit in a single document', async ({ page }) => {
  await page.goto('/robots.txt')
  const info = await page.evaluate(async () => {
    const start = history.length
    const base = location.href.split('#')[0]
    for (let index = 1; index <= 100; index++) history.pushState({ index }, '', base + '#' + index)
    const length = history.length
    const original = location.hash
    const traverse = (delta: number) => new Promise<number | null>((done) => {
      const loaded = () => { clearTimeout(timer); done(history.state?.index ?? 0) }
      const timer = setTimeout(() => { removeEventListener('popstate', loaded); done(null) }, 500)
      addEventListener('popstate', loaded, { once: true })
      history.go(delta)
    })
    const older = await traverse(-50)
    const kept = older === null ? await traverse(-49) : await traverse(-50)
    return { start, length, original, older, kept }
  })
  console.log('session history probe', JSON.stringify(info))
})

test('72 navigation mixed session with repeated deep tab returns', async ({ browser, baseURL }) => {
  if (!baseURL) throw new Error('Set PLAYWRIGHT_PORT and PLAYWRIGHT_DATA_ROOT')
  const fixture = await collectFixture(browser, baseURL)
  const context = await browser.newContext({ baseURL, storageState: fixture.storage, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  try {
    const page = await context.newPage()
    await instrument(page, 'opaque')
    await page.goto('/')
    await connect(page)
    await canonical(page, 'Rosters', fixture.roster)
    await canonical(page, 'Factions', fixture.roster)
    const result = []
    const order = ['Rosters', 'Battles', 'Factions', 'More', 'Home', 'Battles']
    for (let step = 0; step < 72; step++) {
      const currentTab = order[step % order.length]!
      if (currentTab !== 'Rosters' && currentTab !== 'Factions') {
        await tap(page, currentTab, roots[currentTab]!)
        continue
      }
      const target = currentTab
      const data = await measure(page, target, target === 'Rosters' ? fixture.roster : sheet, 'missing', 1)
      result.push({ step: step + 1, target, reuse: data.reuse, drop: data.drop, parentDraw: data.parentDraw, parentVisible: data.parentVisible })
    }
    const output = process.env.PERF_MIX_RESULTS ?? '/tmp/parent-flash-mixed.json'
    await writeFile(output, JSON.stringify(result, null, 2) + '\n')
    console.log(JSON.stringify(result.map(({ step, target, reuse, drop, parentVisible }) => [step, target, reuse, drop, parentVisible.length])))
  } finally {
    await context.close()
  }
})
