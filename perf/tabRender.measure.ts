import { test, type Browser, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { makeFixture } from './fixture'
import { startTrace, traceTap } from './trace'
import { checkContainment, checkEarlyAccessibility, checkRosterScroll } from './containment'

type Tab = 'Home' | 'Rosters' | 'Battles' | 'Factions' | 'More'
type Destination = { screen: string; tab: Tab; href: string }
type Router = {
  state: { status: string }
  subscribe(event: string, handler: (event: { toLocation: { pathname: string } }) => void): () => void
  preloadRoute(options: { href?: string }): Promise<unknown[] | undefined>
  navigate(options: { href: string }): Promise<void>
}
type LabWindow = Window & {
  __TSR_ROUTER__: Router
  __labPreloads: Record<string, 'pending' | 'loaded' | 'failed'>
  __labPreloadedAt: Record<string, number>
  __labTap: Promise<{ firstElements: number; finalElements: number; idleAge: number | null; routeRequests: number; populatedMs: number | null }>
}

const normalize = (href: string) => new URL(href, 'http://localhost').pathname.replace(/\/$/, '') || '/'
const rounds = Number(process.env.PERF_ROUNDS ?? 7)
const variants = (process.env.PERF_VARIANTS ?? 'baseline,css,stage,geometry,all').split(',')
const resultsDir = path.resolve(process.env.PERF_RESULTS ?? 'perf/results')
const selectors = {
  Home: '[data-research-home-aside] > *, [data-research-home-rest] > *',
  Rosters: '[data-roster]',
  Battles: '[data-battle-status]',
  Factions: '[data-faction]',
  More: 'main a',
  'Saved roster': '[data-slot="roster-units"] [data-unit]',
  'Battle detail': 'main section',
  'Faction detail': 'section[aria-label="Detachments"] a',
  'Datasheet list': '[data-research-datasheet-row]',
  'Datasheet detail': 'main#summary section',
} as Record<string, string>

function tabLink(page: Page, tab: Tab) {
  return page.locator('[data-native-app-tabs] a').filter({ hasText: tab })
}

async function prepare(
  browser: Browser,
  baseURL: string,
  storageState: Awaited<ReturnType<typeof makeFixture>>['storageState'],
  variant: string,
  start: Destination,
  destinations: Destination[],
) {
  const context = await browser.newContext({
    baseURL, storageState, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
  })
  try {
    const page = await context.newPage()
    await page.addInitScript((memories) => {
      for (const [section, href] of memories) {
        sessionStorage.setItem(`praetorium.native-tab:${section}`, JSON.stringify({ href, scrollY: 0, regions: {} }))
      }
    }, destinations.filter(({ href, tab }) => href.split('/').filter(Boolean).length > 1 && tab !== 'More')
      .map(({ tab, href }) => [tab.toLowerCase(), href]))
    await page.goto(start.href)
    await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
    await page.evaluate((variant) => {
      const w = window as unknown as LabWindow
      for (const flag of ['css', 'stage', 'geometry']) {
        document.documentElement.toggleAttribute(`data-research-${flag}`, flag === variant || variant === 'all')
      }
      w.__labPreloads = {}
      w.__labPreloadedAt = {}
      const router = w.__TSR_ROUTER__
      const preload = router.preloadRoute.bind(router)
      router.preloadRoute = async (options) => {
        if (!options.href) return preload(options)
        const key = new URL(options.href, location.origin).pathname.replace(/\/$/, '') || '/'
        w.__labPreloads[key] = 'pending'
        try {
          const result = await preload(options)
          w.__labPreloads[key] = result?.length ? 'loaded' : 'failed'
          if (result?.length) w.__labPreloadedAt[key] = performance.now()
          return result
        } catch (error) {
          w.__labPreloads[key] = 'failed'
          throw error
        }
      }
    }, variant)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    return { page, context, cdp, start, destinations }
  } catch (error) {
    await context.close()
    throw error
  }
}

async function arm(page: Page, destination: Destination, id: string) {
  await page.evaluate(({ href, id, selector, waitForRows }) => {
    const w = window as unknown as LabWindow
    const router = w.__TSR_ROUTER__
    const mark = (phase: string) => performance.mark(`tab-research:${id}:${phase}`)
    const target = new URL(href, location.origin).pathname.replace(/\/$/, '') || '/'
    const isDestination = (pathname: string) => (pathname.replace(/\/$/, '') || '/') === target
    let clicked = 0
    const click: EventListener = (event) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-native-app-tabs] a')) return
      document.removeEventListener('click', click, true)
      clicked = performance.now()
      mark('click')
    }
    document.addEventListener('click', click, true)
    const seen = new Set<string>()
    const cancellers = [['onBeforeNavigate', 'navigate'], ['onLoad', 'load']].map(([event, phase]) =>
      router.subscribe(event!, ({ toLocation }) => {
        if (!clicked || !isDestination(toLocation.pathname) || seen.has(phase!)) return
        seen.add(phase!)
        mark(phase!)
      }),
    )
    w.__labTap = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        document.removeEventListener('click', click, true)
        cancellers.forEach((cancel) => cancel())
        reject(new Error('Destination did not render'))
      }, 12_000)
      cancellers.push(router.subscribe('onRendered', ({ toLocation }) => {
        if (!clicked || !isDestination(toLocation.pathname)) return
        mark('commit')
        clearTimeout(timeout)
        cancellers.forEach((cancel) => cancel())
        requestAnimationFrame(() => {
          mark('frame')
          const channel = new MessageChannel()
          channel.port1.onmessage = () => {
            mark('end')
            channel.port1.close()
            channel.port2.close()
            const firstElements = document.querySelectorAll(selector).length
            const paintEnd = performance.now()
            const populated = firstElements || !waitForRows ? Promise.resolve(paintEnd) : new Promise<number | null>((done) => {
              const observer = new MutationObserver(() => {
                if (!document.querySelector(selector)) return
                observer.disconnect()
                clearTimeout(deadline)
                requestAnimationFrame(() => setTimeout(() => done(performance.now()), 0))
              })
              const deadline = setTimeout(() => {
                observer.disconnect()
                done(null)
              }, 2_500)
              observer.observe(document.querySelector('main') ?? document.body, { childList: true, subtree: true })
            })
            setTimeout(async () => {
              mark('complete')
              const routeRequests = performance.getEntriesByType('resource').filter((entry) => {
                if (entry.startTime < clicked || entry.startTime > paintEnd) return false
                const url = new URL(entry.name)
                return url.origin === location.origin && (/^\/_serverFn\b/.test(url.pathname) || /\.m?js$/.test(url.pathname))
              }).length
              const preloadedAt = w.__labPreloadedAt[target]
              const populatedAt = await populated
              resolve({
                firstElements, finalElements: document.querySelectorAll(selector).length,
                idleAge: preloadedAt !== undefined ? Math.round(clicked - preloadedAt) : null,
                routeRequests, populatedMs: populatedAt === null ? null : populatedAt - clicked,
              })
            }, 250)
          }
          channel.port2.postMessage(null)
        })
      }))
    })
  }, { href: destination.href, id, selector: selectors[destination.screen]!, waitForRows: destination.screen === 'Rosters' })
}

async function tap(page: Page, destination: Destination, id: string) {
  await arm(page, destination, id)
  await tabLink(page, destination.tab).tap()
  const counts = await page.evaluate(() => (window as unknown as LabWindow).__labTap)
  return { id, screen: destination.screen, ...counts }
}

test('phone tab render measurements', async ({ browser, baseURL }) => {
  if (!baseURL || !process.env.PLAYWRIGHT_DATA_ROOT) throw new Error('Point at an isolated stack with PLAYWRIGHT_PORT and PLAYWRIGHT_DATA_ROOT')
  await mkdir(resultsDir, { recursive: true })
  const fixture = await makeFixture(browser, baseURL)
  if (process.env.PERF_A11Y_ONLY === '1') {
    const baseline = await checkEarlyAccessibility(browser, baseURL, fixture, false)
    const css = await checkEarlyAccessibility(browser, baseURL, fixture, true)
    await writeFile(path.join(resultsDir, 'accessibility.json'), JSON.stringify({ baseline, css }, null, 2) + '\n')
    return
  }
  const home: Destination = { screen: 'Home', tab: 'Home', href: '/' }
  const more: Destination = { screen: 'More', tab: 'More', href: '/more' }
  const groups = [
    { start: more, destinations: [
      home, { screen: 'Rosters', tab: 'Rosters', href: '/rosters' }, { screen: 'Battles', tab: 'Battles', href: '/battles' },
      { screen: 'Factions', tab: 'Factions', href: '/factions' },
    ] },
    { start: home, destinations: [
      more, { screen: 'Saved roster', tab: 'Rosters', href: fixture.roster }, { screen: 'Battle detail', tab: 'Battles', href: fixture.battle },
      { screen: 'Faction detail', tab: 'Factions', href: fixture.faction },
    ] },
    { start: home, destinations: [{ screen: 'Datasheet list', tab: 'Factions', href: fixture.list }] },
    { start: home, destinations: [{ screen: 'Datasheet detail', tab: 'Factions', href: fixture.datasheet }] },
  ] satisfies { start: Destination; destinations: Destination[] }[]

  const samples = []
  const checks: Record<string, unknown> = {}
  const save = () => writeFile(path.join(resultsDir, 'tab-render.json'), JSON.stringify({
    browser: browser.version(), fixture: fixture.details, variants, rounds, samples, checks,
  }, null, 2) + '\n')
  console.log('Lab fixture', fixture.details)
  for (let round = 0; round < rounds; round++) {
    // Rotate the order so one variant doesn't always run on a newly started browser or after the others.
    for (let index = 0; index < variants.length; index++) {
      const variant = variants[(round + index) % variants.length]!
      const trials = await Promise.all(groups.map(({ start, destinations }) =>
        prepare(browser, baseURL, fixture.storageState, variant, start, destinations),
      ))
      try {
        await Promise.all(trials.map(async ({ page, destinations }) => {
          const expected = destinations.map(({ href }) => normalize(href))
          await page.waitForFunction(
            (expected) => expected.every((href) => (window as unknown as LabWindow).__labPreloads[href] === 'loaded'),
            expected,
            { timeout: 14_000 },
          ).catch(async () => {
            const statuses = await page.evaluate((paths) => paths.map((href) => (window as unknown as LabWindow).__labPreloads[href] ?? 'missing'), expected)
            throw new Error(`Idle preload did not load each requested destination (${destinations.map((d, at) => d.screen + '=' + statuses[at]).join(', ')})`)
          })
        }))
        for (const [group, { page, cdp, start, destinations }] of trials.entries()) {
          await page.bringToFront()
          await page.evaluate(() => new Promise<void>((ready) => requestAnimationFrame(() => requestAnimationFrame(() => ready()))))
          const stopTrace = await startTrace(cdp)
          const measurements = []
          for (const visit of ['first', 'warm']) {
            if (visit === 'warm') {
              await arm(page, start, 'reset')
              await tabLink(page, start.tab).tap()
              await page.evaluate(() => (window as unknown as LabWindow).__labTap)
            }
            for (const [at, destination] of destinations.entries()) {
              measurements.push({ visit, ...(await tap(page, destination, `${group}-${visit}-${at}`)) })
            }
          }
          const trace = await stopTrace()
          for (const { id, ...measurement } of measurements) {
            samples.push({ round: round + 1, variant, ...measurement, ...traceTap(trace, id) })
          }
          await save()
        }
        if (round === 0 && (variant === 'baseline' || variant === 'css')) {
          await trials[0]!.page.bringToFront()
          checks[`${variant}Roster`] = await checkRosterScroll(trials[0]!.page)
          await trials[2]!.page.bringToFront()
          checks[`${variant}Datasheets`] = await checkContainment(trials[2]!.page, trials[2]!.cdp, fixture)
          await save()
        }
        console.log(`round ${round + 1}/${rounds}, ${variant}: ${samples.length} traced taps`)
      } finally {
        await Promise.all(trials.map(({ context }) => context.close()))
      }
    }
  }
})
