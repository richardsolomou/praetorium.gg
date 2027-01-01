import type { Page } from '@playwright/test'
import { expect, screenHydrated, test } from './test'
import { addUnit, createBattle, retryUntilVisible, openSetup, seededRoster, signUp, uniqueName } from './account'
import manifest from '../package.json' with { type: 'json' }
import { screenshot } from './screenshots'
import { STORIES } from '../src/client/features/changes/stories'
const { version } = manifest

/** Answers the release check with whatever version `served` reads at the time of the request. */
const serveRelease = (page: Page, served: () => string) =>
  page.route('**/api/release', (route) => route.fulfill({ json: { version: served() }, headers: { 'cache-control': 'no-store' } }))

test('service worker updates bypass browser and edge caches', async ({ request }) => {
  const response = await request.get('/reference-worker.js')
  expect(response.headers()['cache-control']).toBe('no-store')
})

test('a connected launch loads the current application instead of the saved application', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    await (
      await caches.open('praetorium-reference-v3')
    ).put('/offline-reference.html', new Response('<h1>Previous application release</h1>', { headers: { 'Content-Type': 'text/html' } }))
    await navigator.serviceWorker.register('/reference-worker.js')
    await navigator.serviceWorker.ready
  })
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await page.reload()
  await expect(page.getByRole('link', { name: 'Army builder', exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Release update' })).toHaveCount(0)
  await screenshot(page, 'current-release-launch.png')
})

test('the release check names the device engine file the page runs', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Army builder', exact: true })).toBeVisible()
  const { own, served } = await page.evaluate(async () => {
    const imports: Record<string, string> =
      JSON.parse(document.querySelector('script[type="importmap"]')?.textContent ?? '{}').imports ?? {}
    return {
      own: Object.entries(imports).find(([name]) => /\/construction\.worker-[^/]+\.js$/.test(name))?.[1] ?? null,
      served: ((await (await fetch('/api/release')).json()) as { deviceEngine: string | null }).deviceEngine,
    }
  })
  expect([own !== null, served]).toEqual([true, own])
})

test('release notice waits for a new version and refreshes only on request', async ({ page }) => {
  let served = version
  await serveRelease(page, () => served)
  await page.clock.install()
  await page.goto('/')
  const notice = page.getByRole('complementary', { name: 'Release update' })
  await expect(notice).toHaveCount(0)
  served = '99.0.0'
  await page.clock.runFor(60_000)
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(notice).toBeVisible()
    await expect(notice).toHaveText('Praetorium has been updated.RefreshLater')
    const bounds = await notice.boundingBox()
    expect(Math.abs(bounds!.x + bounds!.width / 2 - width / 2)).toBeLessThan(1)
    if (width === 390) {
      const tabs = await page.locator('[data-native-app-tabs]').boundingBox()
      expect(bounds!.y + bounds!.height).toBeLessThan(tabs!.y)
    }
    await screenshot(page, `release-update-${width}.png`)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.clock.runFor(60_000)
  await expect(notice).toBeVisible()
  served = version
  await notice.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Army builder', exact: true })).toBeVisible()
  await expect(notice).toHaveCount(0)
})

test('the release notice waits while a roster simulation is open, then comes back', async ({ page }) => {
  let served = version
  await serveRelease(page, () => served)
  await page.clock.install()
  await signUp(page, uniqueName('Simulating'))
  await seededRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force' })
  await addUnit(page, 'Intercessor Squad')
  await page.locator('[data-unit="Intercessor Squad"]').getByRole('button', { name: 'Intercessor Squad', exact: true }).click()
  const notice = page.getByRole('complementary', { name: 'Release update' })
  served = '99.0.0'
  await page.clock.runFor(60_000)
  await expect(notice).toBeVisible()
  await page.getByRole('button', { name: 'Simulate combat', exact: true }).click()
  const simulator = page.getByRole('dialog', { name: 'Combat simulator', exact: true })
  await expect(simulator).toBeVisible()
  await expect(notice).toHaveCount(0)
  await simulator.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(simulator).toHaveCount(0)
  await expect(notice).toBeVisible()
})

test('a dismissed release notice stays away until a later release', async ({ page }) => {
  let served = '99.0.0'
  await serveRelease(page, () => served)
  await page.clock.install()
  await page.goto('/')
  const notice = page.getByRole('complementary', { name: 'Release update' })
  await notice.getByRole('button', { name: 'Later', exact: true }).click()
  await page.clock.runFor(60_000)
  await expect(notice).toHaveCount(0)
  served = '99.0.1'
  await page.clock.runFor(60_000)
  await expect(notice).toBeVisible()
})

test('failed release checks leave the page usable without an update notice', async ({ page }) => {
  await page.route('**/api/release', (route) => route.fulfill({ status: 502 }))
  await page.goto('/')
  await expect(page.getByRole('complementary', { name: 'Release update' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Army builder', exact: true })).toBeVisible()
})

test("what's new waits a week after the last look, then names the newest story once", async ({ page }) => {
  const notice = page.getByRole('complementary', { name: "What's new" })
  const unseen = page.locator('[data-web-app-footer]').getByRole('link', { name: "What's new, new story" })
  const lookedAt = (daysAgo: number) =>
    page.evaluate(
      (at) => localStorage.setItem('praetorium-seen-release', JSON.stringify({ version: '0.0.1', at })),
      Date.now() - daysAgo * 86_400_000,
    )
  await page.goto('/')
  await lookedAt(1)
  await page.reload()
  await expect(unseen).toBeVisible()
  await expect(notice).toHaveCount(0)
  await lookedAt(8)
  await page.reload()
  await expect(notice).toContainText(STORIES[0].title)
  await notice.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await expect(notice).toHaveCount(0)
  await expect(unseen).toHaveCount(0)
})

const staleBuildMarker = /[?&]__build_retry=\d+\.(\d)\.99\.0\.0(?:&|#|$)/

/** Serves a factions route module that fails the way an older build's code fails on a newer server's response. */
async function failFactionsModule(page: Page, failing: (document: URL) => boolean) {
  let broken = failing(new URL(page.url()))
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.isNavigationRequest()) broken = failing(url)
    if (broken && /\/assets\/factions\.index-[^/]+\.js$/.test(url.pathname))
      await route.fulfill({
        body: `throw new TypeError("Cannot read properties of undefined (reading 'flatMap')")`,
        headers: { 'content-type': 'text/javascript', 'cache-control': 'no-store' },
      })
    else await route.fallback()
  })
}

test('a page built before the deployed release loads its next route from the new release', async ({ page }) => {
  await serveRelease(page, () => '99.0.0')
  await page.goto('/')
  await expect(page.getByRole('complementary', { name: 'Release update' })).toBeVisible()
  await page.evaluate(() => Object.assign(window, { previousDocument: true }))
  await page.getByRole('link', { name: 'Army builder', exact: true }).click()
  await expect(page).toHaveURL(staleBuildMarker)
  await expect(page.getByRole('heading', { name: 'Rosters', exact: true }).first()).toBeVisible()
  expect(await page.evaluate(() => 'previousDocument' in window)).toBe(false)
})

/**
 * Leaves the stale page's reload of `path` unanswered, as by a server too busy to, and taps each step once the one before
 * it has led there. The taps are made in the page, since Playwright waits on a page whose next document is held.
 */
async function tapDuringReload(page: Page, path: string, steps: { selector: string; label?: string }[]) {
  await page.route(
    (url) => url.pathname === path,
    (route) => (route.request().isNavigationRequest() ? undefined : route.fallback()),
  )
  await page.evaluate(
    ([held, taps]) => {
      document.querySelector<HTMLElement>(`a[href="${held}"]`)!.click()
      const timer = setInterval(() => {
        const { selector, label } = taps[0]
        const target = [...document.querySelectorAll<HTMLElement>(selector)].find((each) => !label || each.textContent?.trim() === label)
        if (location.pathname !== held || !target) return
        target.click()
        taps.shift()
        if (!taps.length) clearInterval(timer)
      }, 100)
    },
    [path, steps] as const,
  )
}

test('a tap on another page during a slow stale reload opens that page', async ({ page }) => {
  await serveRelease(page, () => '99.0.0')
  await page.goto('/')
  await expect(page.getByRole('complementary', { name: 'Release update' })).toBeVisible()
  await tapDuringReload(page, '/rosters', [{ selector: 'a[href="/leaderboard"]' }])
  await expect(page).toHaveURL((url) => url.pathname === '/leaderboard' && staleBuildMarker.test(url.search))
  await expect(page.getByRole('heading', { name: 'Leaderboard', exact: true }).first()).toBeVisible()
})

test('a battle created during a slow stale reload opens', async ({ page }) => {
  await signUp(page, uniqueName('Slow reload'))
  await serveRelease(page, () => '99.0.0')
  await page.goto('/')
  await expect(page.getByRole('complementary', { name: 'Release update' })).toBeVisible()
  await tapDuringReload(page, '/battles', [
    { selector: 'button[aria-label="More for battles"]' },
    { selector: '[role="menuitem"]', label: 'New battle' },
    { selector: 'button', label: 'Open battle' },
  ])
  await expect(page).toHaveURL((url) => /^\/battles\/.+/.test(url.pathname) && staleBuildMarker.test(url.search))
  await expect(page.getByRole('button', { name: /^Format/ })).toBeVisible()
})

test('a stale page reopens a tab where the reader left it', async ({ page }) => {
  let served = version
  await serveRelease(page, () => served)
  await page.clock.install()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/factions/necrons')
  const tabs = page.locator('[data-native-app-tabs]')
  await expect(page.getByRole('heading', { name: 'Necrons', exact: true })).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 600))
  await tabs.getByRole('link', { name: 'Rosters', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Rosters', exact: true }).first()).toBeVisible()
  served = '99.0.0'
  await page.clock.runFor(60_000)
  await expect(page.getByRole('complementary', { name: 'Release update' })).toBeVisible()
  await page.evaluate(() => Object.assign(window, { previousDocument: true }))
  // A second tap before the reload unloads the page must not add a back entry.
  await tabs.getByRole('link', { name: 'Factions', exact: true }).evaluate((link: HTMLElement) => {
    link.click()
    link.click()
  })
  await expect(page).toHaveURL(staleBuildMarker)
  // The address changes before the reload replaces the document, so a read in between can land on the unloading page.
  await expect.poll(() => page.evaluate(() => 'previousDocument' in window).catch(() => true)).toBe(false)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600)
  await screenshot(page, 'stale-tab-reopened.png')
  // The app moves within the reloaded page, and leaving it before React holds its screen draws the page again.
  await screenHydrated(page)
  // A faction sits above the faction list, which the reopened tab puts back under it once.
  // The page it returns to is from before the reload, so it may load again on the way.
  await page.evaluate(() => history.back())
  await expect.poll(() => new URL(page.url()).pathname).toBe('/factions')
  await screenHydrated(page)
  await page.evaluate(() => history.back())
  await expect.poll(() => new URL(page.url()).pathname).toBe('/rosters')
})

test('a route error in a page built before the deployed release reloads into the new release', async ({ page }) => {
  let served = version
  await serveRelease(page, () => served)
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Army builder', exact: true })).toBeVisible()
  await failFactionsModule(page, (document) => !document.searchParams.has('__build_retry'))
  // The release changes between checks, so only the error page's own check can notice it.
  served = '99.0.0'
  await retryUntilVisible(page.getByRole('combobox'), () =>
    page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
  )
  await page.getByRole('combobox').fill('Factions')
  await page.getByRole('option', { name: /^Factions / }).click()
  await expect(page.getByRole('heading', { name: 'Factions', exact: true })).toBeVisible()
  await expect(page).toHaveURL(staleBuildMarker)
})

test('try again reloads a stale page that has stopped reloading itself', async ({ page }) => {
  let recovering = false
  await serveRelease(page, () => '99.0.0')
  await failFactionsModule(page, () => !recovering)
  await page.goto('/factions?__build_retry=1234.3.99.0.0')
  const tryAgain = page.getByRole('button', { name: 'Try again', exact: true })
  await expect(tryAgain).toBeVisible()
  await screenshot(page, 'stale-build-error.png')
  recovering = true
  await tryAgain.click()
  await expect(page.getByRole('heading', { name: 'Factions', exact: true })).toBeVisible()
  expect(staleBuildMarker.exec(page.url())?.[1]).toBe('3')
})

test('a stale page reloading into the roster library draws no filter for its recovery key', async ({ browser }) => {
  // Without scripts the page is the server render. The recovery drops its key before the library hydrates, so a filter
  // drawn from the key would not be there for the client and the page would fail to hydrate.
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  const clear = page.getByRole('button', { name: 'Clear filters', exact: true })
  await page.goto('/rosters?__build_retry=1234.1.99.0.0')
  await expect(page.getByRole('group', { name: 'Roster filters' }).getByRole('button', { name: 'Battle size' })).toBeVisible()
  await expect(clear).toHaveCount(0)
  await page.goto('/rosters?limit=2000&__build_retry=1234.1.99.0.0')
  await expect(clear).toBeVisible()
})

test('a stale page sends a queued battle command before a route change reloads it', async ({ page }) => {
  await signUp(page, uniqueName('Stale commander'))
  await createBattle(page, { practice: true })
  await serveRelease(page, () => '99.0.0')
  let holding = false
  const { promise: released, resolve: release } = Promise.withResolvers<void>()
  const { promise: sent, resolve: held } = Promise.withResolvers<void>()
  await page.route('**/_serverFn/**', async (route) => {
    if (holding && route.request().method() === 'POST') {
      held()
      await released
    }
    await route.fallback()
  })
  await page.reload()
  await expect(page.getByRole('complementary', { name: 'Release update' })).toBeVisible()
  const pack = await openSetup(page, 'pack')
  holding = true
  await pack.getByRole('button', { name: /^None/ }).click()
  await expect(pack).toBeHidden()
  await sent
  await page.evaluate(() => Object.assign(window, { previousDocument: true }))
  await page.getByRole('link', { name: 'Rosters', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Rosters', exact: true }).first()).toBeVisible()
  expect(await page.evaluate(() => 'previousDocument' in window)).toBe(true)
  holding = false
  release()
  // Once the command lands, the next route change reloads; alternate destinations so each click changes route.
  let destination = 'Battles'
  await expect(async () => {
    destination = destination === 'Battles' ? 'Leaderboard' : 'Battles'
    await page.getByRole('link', { name: destination, exact: true }).first().click({ timeout: 1_000 })
    await expect(page).toHaveURL(staleBuildMarker, { timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
})
