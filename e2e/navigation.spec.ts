import { add } from './builder.harness'
import fs from 'node:fs'
import { join } from 'node:path'
import { devices, expect, type Locator, type Page, test } from './test'
import { NATIVE_SHELL_SCRIPT } from './native.harness'
import {
  seededRoster,
  followLink,
  retryUntilVisible,
  signUp,
  signUpThroughForm,
  expectNoPageOverflow,
  signOut,
  nextFrames,
  PHONE,
  buildFaction,
  openSetupPart,
  pressBattleSize,
  pressDetachments,
  pressDisposition,
  startRoster,
  signInAsPreview,
} from './account'
import { catalogue } from './stackEnv'
import { screenshot } from './screenshots'

/** The page is no taller than its viewport. */
async function expectNoPageScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true)
}

test('the mobile website uses application navigation below 860 pixels', async ({ page }) => {
  // Older WebViews start the same bundle without URL.parse.
  await page.addInitScript(() => Reflect.deleteProperty(URL, 'parse'))
  await page.setViewportSize(PHONE)
  await page.goto('/')

  await expect(page.locator('head link[rel="icon"]')).toHaveAttribute('href', /^\/assets\/favicon-[\w-]{8,}\.svg$/)
  await expect(page.locator('head link[rel="preload"][as="font"]')).toHaveCount(2)
  expect(await page.evaluate(() => document.fonts.check('400 16px "Sofia Sans Semi Condensed Variable"'))).toBe(true)
  const primary = page.getByRole('navigation', { name: 'Primary' })
  const webRail = page.locator('[data-web-app-chrome]')
  const mobileHeader = page.locator('[data-mobile-app-header]')
  const sections = page.getByRole('navigation', { name: 'Application sections' })
  const more = sections.getByRole('link', { name: 'More' })
  await expect(webRail).toBeHidden()
  await expect(mobileHeader).toBeVisible()
  await expect(mobileHeader).toHaveCSS('position', 'fixed')
  expect(await page.locator('[data-mobile-app-header-spacer]').evaluate((element) => element.getBoundingClientRect().height)).toBe(
    await mobileHeader.evaluate((element) => element.getBoundingClientRect().height),
  )
  await expect(mobileHeader.getByRole('link', { name: 'Praetorium home' })).toBeVisible()
  await expect(mobileHeader.getByRole('button', { name: 'Search Praetorium' })).toBeVisible()
  await expect(mobileHeader.getByRole('button', { name: 'Account menu' })).toBeVisible()
  await expect(primary).toBeHidden()
  await expect(sections).toBeVisible()
  await expect(sections.getByRole('link')).toHaveText(['Rosters', 'Battles', 'Factions', 'Friends', 'More'], { useInnerText: true })
  // The welcome page is in no tab.
  await expect(sections.locator('[aria-current]')).toHaveCount(0)
  await screenshot(page, 'navigation-phone.png', { fullPage: true })

  await more.click()
  await expect(page).toHaveURL('/more')
  await expect(more).toHaveAttribute('aria-current', 'page')
  // The URL can change before the home page has left the screen, so the links are read until the More page alone is there.
  await expect
    .poll(() => page.locator('main section a').evaluateAll((links) => links.map((link) => link.getAttribute('href'))))
    .toEqual([
      '/simulator',
      '/collection',
      '/missions',
      '/rules',
      '/docs',
      '/leaderboard',
      'https://discord.gg/RFUMZNFwMu',
      'https://github.com/richardsolomou/praetorium.gg',
      '/whats-new',
      '/data-updates',
      '/apps',
      '/support',
    ])
  await screenshot(page, 'more-phone.png', { fullPage: true })
  await expect(page.locator('[data-web-app-footer]').getByRole('link', { name: "What's new" })).toBeHidden()
  // What More lists stays out of the account menu.
  await mobileHeader.getByRole('button', { name: 'Account menu' }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['Sign in'])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitem')).toHaveCount(0)
  await mobileHeader.getByRole('button', { name: 'Search Praetorium' }).click()
  await expect(page.getByPlaceholder('Search everything…')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.getByPlaceholder('Search everything…')).toHaveCount(0)

  await sections.getByRole('link', { name: 'Rosters' }).click()
  await expect(page.getByRole('button', { name: 'Go back' })).toHaveCount(0)
  await page.setViewportSize({ width: 320, height: 568 })
  await expectNoPageOverflow(page)
  // Every tab keeps its whole name on the narrowest phone at twice the text size.
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'))
  const cutLabels = () =>
    sections.locator('a > .truncate').evaluateAll((labels) => labels.filter((label) => label.scrollWidth > label.clientWidth).length)
  await expect(sections.locator('a > .truncate')).toHaveCount(5)
  expect(await cutLabels()).toBe(0)
  // A page wider than the phone stretches the bars too, and the tabs slide off the bottom.
  await sections.getByRole('link', { name: 'Factions' }).click()
  await expect(page.getByRole('heading', { name: 'Factions', exact: true })).toBeVisible()
  await expectNoPageOverflow(page)
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))

  await more.click()
  await page
    .getByRole('main')
    .getByRole('link', { name: /^Missions/ })
    .click()
  await expect(page).toHaveURL(/\/missions\//)
  await page.setViewportSize(PHONE)
  await screenshot(page, 'mission-reference-phone.png')
  await expect(more).toHaveAttribute('aria-current', 'page')

  await page.setViewportSize({ width: 859, height: 844 })
  await expect(webRail).toBeHidden()
  await expect(mobileHeader).toBeVisible()
  await expect(sections).toBeVisible()
  await page.setViewportSize({ width: 860, height: 844 })
  const reference = page.getByRole('navigation', { name: 'Reference' })
  await expect(reference.getByRole('link')).toHaveText(['Factions', 'Missions', 'Rules'])
  await expect(page.getByRole('navigation', { name: 'Army' }).getByRole('link')).toHaveText(['Rosters', 'Simulator', 'Collection'])
  await expect(page.getByRole('navigation', { name: 'Play' }).getByRole('link')).toHaveText(['Battles', 'Leaderboard'])
  await expect(page.getByRole('navigation', { name: 'Community' }).getByRole('link')).toHaveText(['Discord', 'GitHub'])
  await expect(webRail).toHaveJSProperty('scrollWidth', await webRail.evaluate((rail) => rail.clientWidth))
  await page.setViewportSize({ width: 910, height: 844 })
  await expect(page.getByRole('navigation', { name: 'Army' }).getByRole('link', { name: 'Rosters' }).locator('svg')).toHaveCount(1)
  await expect(reference.getByRole('link', { name: 'Missions' }).locator('svg')).toHaveCount(1)
  await screenshot(page, 'navigation-desktop-910.png')
  await reference.getByRole('link', { name: 'Missions' }).click()
  await expect(page).toHaveURL(/\/missions\//)
  await expect(reference.getByRole('link', { name: 'Missions' })).toHaveAttribute('aria-current', 'page')
  await page.goto('/force-dispositions/take-and-hold')
  await expect(reference.getByRole('link', { name: 'Missions' })).toHaveAttribute('aria-current', 'page')
  await expect(sections).toBeHidden()
  await expect(mobileHeader).toBeHidden()
  await expect(webRail).toHaveJSProperty('scrollWidth', await webRail.evaluate((rail) => rail.clientWidth))

  for (const width of [999, 1000, 1099, 1100, 1279, 1280, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(webRail).toHaveJSProperty('scrollWidth', await webRail.evaluate((rail) => rail.clientWidth))
  }
  await page.setViewportSize({ width: 1000, height: 844 })
  await screenshot(page, 'navigation-desktop-1000.png')
})

test('an old tournaments address opens Friends', async ({ page }) => {
  await page.goto('/tournaments')
  await expect(page).toHaveURL('/friends')
})

test('the More tab returns to the last screen opened from it until tapped again', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.goto('/more')
  const sections = page.getByRole('navigation', { name: 'Application sections' })
  const more = sections.getByRole('link', { name: 'More' })
  await page
    .getByRole('main')
    .getByRole('link', { name: /^Leaderboard/ })
    .click()
  await expect(page).toHaveURL('/leaderboard')
  await sections.getByRole('link', { name: 'Battles' }).click()
  await expect(page).toHaveURL('/battles')
  await more.click()
  await expect(page).toHaveURL('/leaderboard')
  await expect(more).toHaveAttribute('aria-current', 'page')
  await more.click()
  await expect(page).toHaveURL('/more')
})

test('the native application has stable route-aware phone and tablet navigation', async ({ browser }) => {
  const loadingContext = await browser.newContext({ viewport: PHONE })
  await loadingContext.addInitScript({
    content: NATIVE_SHELL_SCRIPT,
  })
  const loadingPage = await loadingContext.newPage()
  await loadingPage.route('**/*', (route) => (route.request().resourceType() === 'script' ? route.abort() : route.continue()))
  await loadingPage.goto('/factions/necrons/datasheets/overlord', { waitUntil: 'domcontentloaded' })
  await expect(loadingPage.locator('[data-web-app-chrome]')).toBeHidden()
  await expect(loadingPage.locator('[data-mobile-app-header]')).toBeVisible()
  await expect(loadingPage.locator('[data-native-app-header]')).toHaveCount(0)
  await expect(loadingPage.locator('[data-native-app-tabs]')).toBeVisible()
  await expectNoPageOverflow(loadingPage)
  await loadingPage.setViewportSize({ width: 1024, height: 768 })
  await expectNoPageOverflow(loadingPage)
  await loadingContext.close()

  const legacyContext = await browser.newContext({ viewport: PHONE })
  await legacyContext.addInitScript({
    content: `${NATIVE_SHELL_SCRIPT}
document.addEventListener('DOMContentLoaded', () => { document.documentElement.dataset.nativeShell = 'true' }, { once: true });`,
  })
  const legacyPage = await legacyContext.newPage()
  await legacyPage.goto('/factions')
  await expect(legacyPage.locator('[data-native-app-header]')).toHaveCount(0)
  await expect(legacyPage.locator('[data-mobile-app-header]')).toBeHidden()
  await expect(legacyPage.locator('[data-native-app-tabs]')).toBeHidden()
  await legacyContext.close()

  const context = await browser.newContext({ viewport: PHONE })
  await context.addInitScript({
    content: NATIVE_SHELL_SCRIPT,
  })
  const page = await context.newPage()
  const hydrationErrors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' && /hydrat/i.test(message.text())) hydrationErrors.push(message.text())
  })
  await page.goto('/force-dispositions/take-and-hold')
  await expect(page.getByRole('heading', { name: 'Take and Hold', exact: true })).toBeVisible()
  await expect(page.locator('a[href="/missions/chapter-approved-2026-2027/matchups/take-and-hold/disruption"]')).toContainText(
    'Determined Acquisition',
  )
  await expect(page.locator('a[href="/factions/necrons/detachments/awakened-dynasty"]')).toHaveCount(1)
  await expect(page).toHaveTitle(/Take and Hold force disposition — Praetorium/)
  await expectCanonical(page, '/force-dispositions/take-and-hold')
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await page.setViewportSize({ width: 1_440, height: 900 })

  await page.goto('/factions/necrons/datasheets/overlord')

  const webRail = page.locator('[data-web-app-chrome]')
  const mobileHeader = page.locator('[data-mobile-app-header]')
  const sections = page.getByRole('navigation', { name: 'Application sections' })
  const more = sections.getByRole('link', { name: 'More' })
  await expect(webRail).toBeHidden()
  await expect(mobileHeader).toBeVisible()
  await expect(mobileHeader).toHaveCSS('position', 'fixed')
  await expect(page.getByRole('banner', { name: 'Application' })).toHaveCount(0)
  await expect(sections).toBeVisible()
  await expect(sections.getByRole('link', { name: 'Factions' })).toHaveAttribute('aria-current', 'page')
  await expect(sections.getByRole('link', { name: 'Battles' })).toBeVisible()
  await expect(sections.getByRole('link', { name: 'Rosters' })).toBeVisible()
  expect((await more.boundingBox())?.width).toBeGreaterThanOrEqual(44)
  expect(hydrationErrors).toEqual([])
  await screenshot(page, 'native-navigation-phone.png', { fullPage: true })

  // The faction opened since then has its own tab, so More still holds the page opened from Missions.
  await more.click()
  await expect(page).toHaveURL('/force-dispositions/take-and-hold')
  await more.click()
  await expect(page).toHaveURL('/more')
  const morePage = page.getByRole('main')
  await expect(morePage.getByRole('heading', { name: 'More' })).toBeVisible()
  await expect(morePage.getByRole('link', { name: /^Leaderboard/ })).toBeVisible()
  await expect(morePage.getByRole('link', { name: /^Rules/ })).toBeVisible()
  await expect(morePage.getByRole('button', { name: 'Search Praetorium' })).toHaveCount(0)
  await expect(morePage.getByRole('link', { name: /^Sign in/ })).toHaveCount(0)
  await expect(mobileHeader.getByRole('button', { name: 'Search Praetorium' })).toBeVisible()
  await expect(mobileHeader.getByRole('button', { name: 'Account menu' })).toBeVisible()
  await expect(morePage.getByRole('button', { name: /^Back/ })).toHaveCount(0)
  await expect(more).toHaveAttribute('aria-current', 'page')
  await screenshot(page, 'native-navigation-more.png')

  await mobileHeader.getByRole('button', { name: 'Search Praetorium' }).click()
  await page.getByPlaceholder('Search everything…').fill('Overlord')
  await page
    .getByRole('option', { name: /Overlord/ })
    .first()
    .click()
  await expect(page).toHaveURL('/factions/necrons/datasheets/overlord')

  await more.click()
  await expect(page).toHaveURL('/more')
  await morePage.getByRole('link', { name: /^Rules/ }).click()
  await expect(page).toHaveURL('/rules')
  await expect(more).toHaveAttribute('aria-current', 'page')
  await more.click()
  await morePage.getByRole('link', { name: /^Leaderboard/ }).click()
  await expect(page).toHaveURL('/leaderboard')

  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(sections).toHaveCSS('flex-direction', 'column')
  expect((await sections.boundingBox())?.x).toBe(0)
  expect((await page.locator('[data-native-app-content]').boundingBox())?.x).toBeGreaterThanOrEqual(80)
  await more.click()
  await expect(page).toHaveURL('/more')
  expect((await morePage.boundingBox())?.x).toBeGreaterThanOrEqual(80)
  await expect(morePage.getByRole('link', { name: /^Leaderboard/ })).toBeVisible()
  await screenshot(page, 'native-navigation-tablet.png', { fullPage: true })
})

test('a signed-in player cannot return to the sign-in form', async ({ page }) => {
  const name = 'No stale sign in'
  const credentials = await signUpThroughForm(page, name)

  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toHaveCount(0)
  await expect(page).not.toHaveURL(/\/sign-in/)

  await page.goto('/sign-in')
  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toHaveCount(0)
  await expect(page).not.toHaveURL(/\/sign-in/)

  await signOut(page)
  await page.goto('/support')
  await page.goto('/sign-in?next=%2Ffactions')
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Email').fill(credentials.email)
  await page.getByLabel('Password').fill(credentials.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL('/factions')
  await page.goBack()
  await expect(page).toHaveURL('/support')
  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toHaveCount(0)
})

test('signing in from the account menu returns to the exact page, query and fragment', async ({ browser }) => {
  const email = `account-return-${crypto.randomUUID()}@example.test`
  const password = 'a-long-enough-password'
  for (const [width, destination] of [
    [1440, '/rules/core-rules/core-abilities#24.33'],
    [390, '/leaderboard?faction=necrons'],
  ] as const) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: width === 390 })
    const page = await context.newPage()
    if (width === 1440) await page.request.post('/api/auth/sign-up/email', { data: { email, password, name: 'Account Return' } })
    await context.clearCookies()
    await page.goto(destination)
    await page.waitForLoadState('networkidle')
    await page
      .getByRole('button', { name: /account menu$/i })
      .filter({ visible: true })
      .click()
    await page.getByRole('menuitem', { name: 'Sign in' }).click()
    await page.waitForLoadState('networkidle')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page).toHaveURL(destination)
    await context.close()
  }
})

/** A page's canonical link is absolute, on the origin that served it, and its Open Graph address is the same. */
async function expectCanonical(page: Page, path: string) {
  const href = new URL(path, page.url()).href
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', href)
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', href)
}

test('public reference data renders without client JavaScript', async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage()

  await page.goto('/sign-in?next=%2Ffactions')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  await page.goto('/factions')
  await expect(page.locator('[data-faction="Chaos Daemons"]')).toBeVisible()
  await page.goto('/factions/necrons')
  await expect(page.locator('a[href="/factions/necrons/detachments/awakened-dynasty"]')).toHaveCount(1)
  await page.goto('/missions')
  await expect(page).toHaveURL(/\/missions\/.+/)
  await expect(page.getByRole('heading', { name: 'Chapter Approved 2026-2027' })).toBeVisible()
  await expect(page.locator('#matrix')).toContainText('Disruption')
  const fixedSecondary = page.locator('a[href*="/secondaries/"]').filter({ hasText: 'Assassination' })
  const tacticalSecondary = page.locator('a[href*="/secondaries/"]').filter({ hasText: 'Forward Position' })
  await expect(fixedSecondary).toContainText('Fixed')
  await expect(tacticalSecondary).toBeVisible()
  await expect(tacticalSecondary).not.toContainText('Fixed')
  const assassinationPath = (await fixedSecondary.getAttribute('href'))!
  expect(assassinationPath).toBe('/missions/chapter-approved-2026-2027/secondaries/assassination')
  await expect(page.getByRole('heading', { name: 'Mission twists' })).toBeVisible()
  await expect(page).toHaveTitle(/Chapter Approved 2026-2027 missions — Praetorium/)
  await expectCanonical(page, '/missions/chapter-approved-2026-2027')

  await page.goto('/force-dispositions')
  await expect(page).toHaveURL('/missions/chapter-approved-2026-2027')

  const secondaryLink = page.locator('a[href*="/secondaries/"]').first()
  const secondaryName = (await secondaryLink.locator('span').first().textContent())!
  const secondaryPath = await secondaryLink.getAttribute('href')
  await page.goto(secondaryPath!)
  await expect(page.getByRole('heading', { name: secondaryName, exact: true })).toBeVisible()
  await expectCanonical(page, secondaryPath!)
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await screenshot(page, 'secondary-mission-mobile.png', { fullPage: true })
  await page.setViewportSize({ width: 1_440, height: 900 })

  await page.goto('/missions/chapter-approved-2026-2027/matchups/disruption/take-and-hold')
  const deathTrap = page.getByRole('heading', { name: 'Death Trap', exact: true }).locator('..')
  // The payouts are facts the page publishes; what each asks for is a summary the browser loads.
  await expect(deathTrap).toContainText('2 VP')
  await expect(deathTrap).not.toContainText('For each terrain area trapped this turn.')
  const missionId = await deathTrap.getAttribute('id')
  expect(missionId).toMatch(/^mission-/)
  await page.goto(`/missions/chapter-approved-2026-2027/matchups/disruption/take-and-hold#${missionId}`)
  await expect(page.locator(`[id="${missionId}"]`)).toBeVisible()
  await expect(page.locator('[id^="terrain-"]').first()).toBeAttached()
  await expect(page.locator('[id^="deployment-"]').first()).toBeAttached()
  await expect(page).toHaveTitle(/Disruption vs Take and Hold — Chapter Approved 2026-2027 — Praetorium/)
  await expectCanonical(page, '/missions/chapter-approved-2026-2027/matchups/disruption/take-and-hold')

  await page.goto('/mission-packs')
  await expect(page).toHaveURL('/missions/chapter-approved-2026-2027')
  await page.goto('/mission-packs/chapter-approved-2026-2027')
  await expect(page).toHaveURL('/missions/chapter-approved-2026-2027')
  for (const published of [
    '/missions/chapter-approved-2026-2027/secondaries/assassination',
    '/mission-packs/chapter-approved-2026-2027/secondary-missions/assassination',
    '/missions/chapter-approved-2026-2027/secondaries/56ceebfa-1be3-4520-a7cb-10b5e8b2a150',
  ]) {
    await page.goto(published)
    await expect(page).toHaveURL(assassinationPath)
    await expect(page.getByRole('heading', { name: 'Assassination', exact: true })).toBeVisible()
  }
  await page.goto(`/mission-matchups/chapter-approved-2026-2027/disruption/take-and-hold#${missionId}`)
  await expect(page).toHaveURL(`/missions/chapter-approved-2026-2027/matchups/disruption/take-and-hold#${missionId}`)

  await page.goto('/factions/necrons/datasheets/overlord')
  await expect(page.getByRole('heading', { name: 'Overlord', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tactical Leader' })).toBeVisible()
  await expect(page).toHaveTitle(/^Overlord datasheet \(\d+ pts\) — Necrons — Praetorium$/)
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
    'content',
    /^Overlord datasheet for Necrons\. 1 model for \d+ pts\..*Profiles, weapons, abilities and wargear/,
  )
  await expectCanonical(page, '/factions/necrons/datasheets/overlord')
  await expect(page.locator('link[rel="alternate"][type="text/markdown"]')).toHaveAttribute(
    'href',
    /\/api\/reference\/v2\/datasheets\/[^/]+\/overlord\?format=markdown$/,
  )

  await page.goto('/factions/necrons/detachments/cryptek-conclave')
  await expect(page.getByRole('heading', { name: 'Cryptek Conclave', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Technosorcerous Augmentations' })).toBeVisible()
  await expect(page).toHaveTitle(/Cryptek Conclave detachment — Necrons — Praetorium/)
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', /Cryptek Conclave rules, enhancements/)
  await expectCanonical(page, '/factions/necrons/detachments/cryptek-conclave')

  await page.goto('/rules/core-rules/movement-phase')
  await expect(page.getByRole('heading', { name: 'Movement Phase', exact: true })).toBeVisible()
  await expect(page.locator('[id="09.00"]')).toContainText('Movement Phase')
  await expect(page.locator('[id="09.00"]')).not.toContainText('In the Movement phase')
  await expect(page).toHaveTitle(/Movement Phase — Core Rules — Praetorium/)
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', /Movement Phase from Core Rules/)
  await expectCanonical(page, '/rules/core-rules/movement-phase')
})

test('rule tooltips open on touch and hover', async ({ browser, page }) => {
  const context = await browser.newContext(devices['iPhone 13'])
  const touchPage = await context.newPage()

  await touchPage.goto('/factions/necrons/detachments/hand-of-the-dynasty')
  await touchPage.waitForLoadState('networkidle')
  const tooltip = touchPage.getByRole('tooltip')
  await touchPage.getByRole('button', { name: '[RAPID FIRE 1]' }).tap()
  await expect(tooltip).toContainText('Rapid Fire')
  await nextFrames(touchPage)
  await expect(tooltip).toContainText('Rapid Fire')
  await screenshot(touchPage, 'rule-tooltip-touch.png', { fullPage: true })
  await touchPage.getByRole('heading', { name: 'Hand of the Dynasty', exact: true }).tap()
  await expect(touchPage.getByRole('tooltip')).toHaveCount(0)

  await context.close()

  await page.goto('/factions/necrons/detachments/hand-of-the-dynasty')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: '[RAPID FIRE 1]' }).hover()
  await expect(page.getByRole('tooltip')).toContainText('Rapid Fire')
  await screenshot(page, 'rule-tooltip-hover.png', { fullPage: true })
  await page.getByRole('heading', { name: 'Hand of the Dynasty', exact: true }).hover()
  await expect(page.getByRole('tooltip')).toHaveCount(0)

  await page.getByRole('button', { name: '[RAPID FIRE 1]' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('tooltip')).toContainText('Rapid Fire')
  // Tab moves on to the next ability, which opens its own summary instead.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('tooltip').filter({ hasText: 'Rapid Fire' })).toHaveCount(0)
})

test('server-rendered reference pages keep route-shaped payloads', { tag: '@catalogue' }, async ({ request }) => {
  // Every page carries the same import map, so only what the route adds is measured.
  const routePayload = async (path: string) =>
    Buffer.byteLength((await (await request.get(path)).text()).replace(/<script type="importmap"[^>]*>[\s\S]*?<\/script>/, ''))
  const factions = await routePayload('/factions')
  const missionPack = await routePayload('/missions/chapter-approved-2026-2027')
  // One section, never the five documents: the whole rules corpus is far larger.
  const ruleSection = await routePayload('/rules/core-rules/movement-phase')

  expect(factions).toBeLessThan(300_000)
  expect(missionPack).toBeLessThan(250_000)
  expect(ruleSection).toBeLessThan(250_000)
})

test('a rule is read by the number the source prints against it', async ({ browser, page }) => {
  await page.goto('/rules')
  await page.locator('a[href="/rules/core-rules"]').first().click()
  await expect(page).toHaveURL('/rules/core-rules')

  await page.locator('a[href="/rules/core-rules/movement-phase"]').first().click()
  await expect(page).toHaveURL('/rules/core-rules/movement-phase')
  const remainStationary = page.locator('[id="09.04"]')
  await expect(remainStationary).toContainText(/remain stationary/i)
  // A movement behaviour reads as its summary, without the fields the source writes as a dash.
  await expect(remainStationary.locator('[data-rule-summary]')).toHaveText(/\S/)
  await expect(remainStationary).not.toContainText(/maximum distance/i)
  // The printed rulebook's photography is not republished.
  await expect(page.locator('main img')).toHaveCount(0)

  // A rule that quotes another rule's number links to it.
  await page.locator('a[href="/rules/core-rules/movement-phase#09.04"]').first().click()
  await expect(page).toHaveURL('/rules/core-rules/movement-phase#09.04')
  await screenshot(page, 'rules-section.png', { fullPage: true })

  // A clarification is a row of its own, which its address brings into view.
  await page.goto('/rules/core-rules/core-concepts#01.02.03')
  await expect(page.locator('[id="01.02.03"]')).toBeInViewport()

  const mobileContext = await browser.newContext({ viewport: PHONE })
  const mobilePage = await mobileContext.newPage()
  await mobilePage.goto('/rules/core-rules/core-abilities#24.33')
  await mobilePage.waitForTimeout(3_100)
  await expect(mobilePage.locator('[id="24.33"]')).toBeInViewport()
  await screenshot(mobilePage, 'rules-anchor-phone.png')
  await mobileContext.close()

  // The filter answers a number as well as a name, because one rule quotes the other.
  await page.goto('/rules')
  await page.getByLabel('Find a rule').fill('09.04')
  await expect(page.locator('a[href="/rules/core-rules/movement-phase#09.04"]')).toHaveCount(1)

  await page.getByRole('button', { name: 'Search Praetorium' }).click()
  await page.getByPlaceholder('Search everything…').fill('coherency')
  await page
    .getByRole('option', { name: /Coherency/ })
    .first()
    .click()
  await expect(page).toHaveURL('/rules/core-rules/moving#03.03')
})

test('a detachment enhancement only BSData prints shows its summary', async ({ page }) => {
  await page.goto('/factions/chaos-space-marines/detachments/deceptors')
  await expect(page.locator('#enhancement-shroud-of-obfuscation [data-rule-summary]')).toHaveText(/\S/)
})

test('a mission card shows what each of its awards asks for', async ({ page }) => {
  await page.goto('/missions/chapter-approved-2026-2027/secondaries/assassination')
  await page.waitForLoadState('networkidle')
  const summaries = page.getByRole('main').locator('[data-rule-summary]')
  await expect(summaries.first()).toHaveText(/\S/)
  expect(await summaries.count()).toBeGreaterThan(1)
  await screenshot(page, 'mission-card-awards.png', { fullPage: true })
})

test('Back on a phone shows a frozen copy of the screen it returns to', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.addInitScript(() => {
    const seen: boolean[] = []
    Object.assign(window, { frozenCopies: seen })
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof HTMLElement && node.matches('[data-frozen-screen]')) seen.push(Boolean(node.querySelector('[data-faction]')))
    }).observe(document, { childList: true, subtree: true })
  })
  await page.goto('/factions')
  await followLink(page.locator('[data-faction="Necrons"] a').first(), '/factions/necrons')
  await expect(page.locator('a[href="/factions/necrons/detachments/awakened-dynasty"]')).toHaveCount(1)

  await page.goBack()
  await expect(page).toHaveURL('/factions')
  // The only copy shown is the factions list's, and it goes once the list is drawn.
  await expect.poll(() => page.evaluate(() => (window as unknown as { frozenCopies: boolean[] }).frozenCopies)).toEqual([true])
  await expect(page.locator('[data-frozen-screen]')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Factions')
})

test('the faction page shows its army rule in full when expanded', async ({ page }) => {
  await page.goto('/factions/necrons')

  const armyRule = page.locator('details').filter({ has: page.getByRole('heading', { name: 'Reanimation Protocols', exact: true }) })
  const summary = armyRule.locator('[data-rule-summary]').first()
  await expect(summary).toBeHidden()
  await armyRule.locator('summary').click()
  await expect(summary).toBeVisible()
  await expect(summary).toHaveText(/\S/)
  await expect(page.getByRole('button', { name: 'Reanimation Protocols', exact: true })).toHaveCount(0)
  await screenshot(page, 'faction-army-rule.png', { fullPage: true })

  await page.setViewportSize(PHONE)
  await screenshot(page, 'faction-army-rule-phone.png', { fullPage: true })

  await page.goto('/factions/necrons/datasheets/overlord')
  // The datasheet's faction ability is a Faction: chip, as in the roster editor, whose tooltip gives the summary its
  // faction's VS Data record gives it.
  const chip = page.getByRole('button', { name: 'Reanimation Protocols', exact: true })
  // Data that arrives as the pointer lands redraws the chip, and a pointer that then stays still never enters the new one.
  await retryUntilVisible(page.getByRole('tooltip'), async () => {
    await page.mouse.move(0, 0)
    await chip.hover()
  })
  await expect(page.getByRole('tooltip').locator('[data-rule-summary]')).toHaveText(/\S/)
})

/** Records on the document whether the error page is drawn, however briefly: a page can flash it and recover. */
const watchForRouteError = (page: Page) =>
  page.evaluate(() => {
    document.documentElement.dataset.routeErrorSeen = 'false'
    new MutationObserver((mutations) => {
      const changed = mutations.flatMap((mutation) => [mutation.target, ...mutation.addedNodes])
      if (changed.some((node) => node.textContent?.includes('Something went wrong'))) {
        document.documentElement.dataset.routeErrorSeen = 'true'
      }
    }).observe(document.body, { characterData: true, childList: true, subtree: true })
  })

test('opening faction datasheets does not render the route error boundary', async ({ page }) => {
  await page.goto('/factions/dark-angels')
  await watchForRouteError(page)

  await page.getByRole('link', { name: /Datasheets/ }).click()
  await expect(page.getByLabel('Find a datasheet')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-route-error-seen', 'false')
  await screenshot(page, 'faction-datasheets-first-load.png', { fullPage: true })
})

test('signed-out faction browsing does not load account collection data before background warming', async ({ page }) => {
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 1
  })
  const serverReads: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'GET' && request.url().includes('/_serverFn/')) serverReads.push(request.url())
  })

  await page.goto('/factions/necrons/datasheets')
  await expect(page.getByRole('heading', { name: 'Datasheets', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  expect(serverReads).toHaveLength(0)
})

test('crawlers are asked not to follow sign-in links on reference pages', async ({ page }) => {
  for (const [path, name, menu] of [
    ['/factions/necrons/datasheets', 'Sign in to add Overlord to favourite datasheets', null],
    ['/factions/necrons/datasheets/overlord', 'Sign in to add Overlord to your collection', 'Add to'],
    ['/factions/necrons', 'Sign in to add Necrons to favourites', null],
    ['/factions/necrons/detachments/cryptek-conclave', 'Sign in to add Cryptek Conclave to favourite detachments', null],
  ] as const) {
    await page.goto(path)
    if (menu) {
      await page.waitForLoadState('networkidle')
      await page.getByRole('button', { name: menu, exact: true }).click()
    }
    await expect(page.getByRole('link', { name })).toHaveAttribute('rel', 'nofollow')
  }
})

test('saving a faction asks signed-out visitors to sign in', async ({ page }) => {
  await page.goto('/factions')
  await followLink(page.getByRole('link', { name: 'Sign in to add Necrons to favourites' }), '/sign-in?next=%2Ffactions')
  await expect(page).toHaveURL('/sign-in?next=%2Ffactions')
})

test('the old sign-in URL preserves its destination', async ({ page }) => {
  await page.goto('/signin?next=%2Ffactions')

  await expect(page).toHaveURL('/sign-in?next=%2Ffactions')
})

test('an invalid password reset link explains how to recover', async ({ page }) => {
  await page.goto('/reset-password?error=INVALID_TOKEN')

  await expect(page.getByText('This password reset link is invalid or has expired.')).toBeVisible()
  await screenshot(page, 'password-reset-error.png', { fullPage: true })
  await page.setViewportSize(PHONE)
  await screenshot(page, 'password-reset-error-phone.png', { fullPage: true })
})

test('faction routes keep a stable content width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const widths: number[] = []
  for (const path of [
    '/factions',
    '/factions/necrons',
    '/factions/necrons/datasheets',
    '/factions/necrons/datasheets/lokhust-lord',
    '/factions/necrons/detachments/cryptek-conclave',
  ]) {
    await page.goto(path)
    widths.push((await page.locator('main').boundingBox())?.width ?? 0)
  }
  expect(new Set(widths).size).toBe(1)
  expect(widths[0]).toBeGreaterThan(0)
})

test('account libraries share their page width and fit a phone', async ({ page }) => {
  await signUp(page, 'MobilePlayer')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Library width' })
  await page.setViewportSize({ width: 1280, height: 800 })

  const widths: number[] = []
  for (const [path, heading] of [
    ['/rosters', 'Rosters'],
    ['/battles', 'Battles'],
  ]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: heading, exact: true, level: 1 })).toBeVisible()
    if (path === '/rosters') await expect(page.getByLabel('Loading roster count')).toHaveCount(0)
    widths.push((await page.locator('main').boundingBox())?.width ?? 0)
  }
  expect(new Set(widths).size).toBe(1)
  await page.goto('/rosters')
  await expect(page.getByRole('heading', { name: 'Rosters', exact: true, level: 1 })).toBeVisible()
  await expect(page.getByLabel('Loading roster count')).toHaveCount(0)
  const heroRail = await page.locator('main > header').first().locator('div.relative').last().boundingBox()
  const contentRail = await page.getByLabel('Roster filters').locator('..').boundingBox()
  expect(Math.abs((heroRail?.width ?? 0) - (contentRail?.width ?? 0))).toBeLessThan(4)
  await screenshot(page, 'account-library-desktop.png', { fullPage: true })
  const footer = await page.locator('footer').boundingBox()
  expect(footer ? Math.round(footer.y + footer.height) : 0).toBeGreaterThanOrEqual(800)

  await page.setViewportSize(PHONE)
  for (const path of ['/rosters', '/battles', '/friends', '/factions', '/missions']) {
    await page.goto(path)
    await expectNoPageOverflow(page)
  }
})

test('authentication panels and empty states fill the page above the footer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/sign-in')
  await expect(page.locator('aside[data-web-app-chrome]')).toHaveCount(0)
  const left = await page.locator('main > aside').boundingBox()
  const right = await page.locator('main > section').boundingBox()
  expect(left?.x).toBe(0)
  expect(right ? Math.round(right.x + right.width) : 0).toBe(1280)
  await page.goto('/friends')
  await expect(page.getByRole('heading', { name: 'Friends' })).toBeVisible()
  const state = await page.locator('main > div').boundingBox()
  const footer = await page.locator('footer').boundingBox()
  expect(state && footer ? Math.round(state.y + state.height) : 0).toBe(Math.round(footer?.y ?? 0))
  expect(footer ? Math.round(footer.y + footer.height) : 0).toBeGreaterThanOrEqual(800)
})

test('the signed-out home has a visitor bar and other pages a rail that stays folded through a reload', async ({ page }) => {
  const visitorBar = page.getByRole('banner').filter({ has: page.getByRole('link', { name: 'Create a free account', exact: true }) })
  const rail = page.locator('aside[data-web-app-chrome]')
  await page.goto('/')
  await expect(visitorBar).toBeVisible()
  await expect(rail).toHaveCount(0)
  await page.goto('/factions')
  await expect(rail).toBeVisible()
  await expect(visitorBar).toHaveCount(0)
  const width = async () => (await rail.boundingBox())!.width
  const expanded = await width()
  // The logo, search and every navigation link, whose icons folding must not move sideways.
  const icons = () =>
    rail.locator('a[href^="/"] svg, [aria-label="Search Praetorium"] svg').evaluateAll((elements) =>
      elements
        .map((element) => element.getBoundingClientRect())
        .filter((bounds) => bounds.width)
        .map((bounds) => Math.round(bounds.x)),
    )
  const places = await icons()

  await rail.getByRole('button', { name: 'Collapse navigation', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-rail', 'collapsed')
  // The parser's last step before deferred application scripts run, so this reads what the head script set.
  await page.addInitScript(() =>
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive') Reflect.set(window, 'railBeforeApp', document.documentElement.dataset.rail)
    }),
  )
  await page.reload()
  expect(await page.evaluate(() => Reflect.get(window, 'railBeforeApp'))).toBe('collapsed')
  await expect(page.locator('html')).toHaveAttribute('data-rail', 'collapsed')
  expect(await width()).toBeLessThan(expanded / 2)
  expect(await icons()).toEqual(places)
  await rail.getByRole('link', { name: 'Battles', exact: true }).hover()
  await expect(page.locator('[data-slot="tooltip-content"]')).toHaveText('Battles')
  await rail.getByRole('button', { name: 'Expand navigation', exact: true }).click()
  await expect(page.locator('html')).not.toHaveAttribute('data-rail')
  await expect.poll(width).toBe(expanded)
})

test('terrain layouts show source-backed areas and measurement guidance', async ({ page }) => {
  await page.goto('/missions/chapter-approved-2026-2027/matchups/purge-the-foe/take-and-hold')
  const dialog = page.getByRole('dialog')
  await retryUntilVisible(dialog, () => page.getByRole('button', { name: 'Enlarge terrain layout C: Sweeping Engagement' }).click())
  const board = dialog.locator('svg[aria-label]').first()
  await expect(board).toBeVisible()
  expect(
    await board
      .locator('title')
      .filter({ hasText: /^Objective (terrain|marker)$/ })
      .count(),
  ).toBeGreaterThan(0)
  await screenshot(page, 'terrain-layout-objectives.png')
  await expect(dialog.getByText('60″ × 44″ board', { exact: false })).toBeVisible()
  await expect(dialog.getByText('Grid: 1″ · heavier line every 5″', { exact: false })).toBeVisible()
  await expect(
    board
      .locator('polygon')
      .filter({ has: page.locator('title') })
      .first(),
  ).toBeVisible()
  const distances = board.locator('line[marker-end]')
  await expect(distances).toHaveCount(40)
  // Each card distance ends where it meets its piece, so no two share an endpoint.
  await expect(board.locator('circle').filter({ has: page.locator('title', { hasText: /^Measurement endpoint$/ }) })).toHaveCount(40)
  // Page 14 of the Event Companion prints whole inches only, its tilted pieces included.
  await expect(board.locator('text').filter({ hasText: /[⅛¼⅜½⅝¾⅞]″$/ })).toHaveCount(0)
  await expect(dialog.getByText('For tilted terrain, match the two distances', { exact: false })).toHaveCount(0)
  await expect(dialog.getByText('Distance printed on the card', { exact: true })).toBeVisible()
  await expect(board.locator('text').filter({ hasText: /″$/ }).first()).toBeVisible()
  await expect(dialog.getByText('Approximate placement coordinates')).toHaveCount(0)
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await screenshot(page, 'terrain-layout-tilt-phone.png')
})

test('a tournament layout draws the distances its card prints', async ({ page }) => {
  await page.goto('/missions/chapter-approved-2026-2027/matchups/purge-the-foe/purge-the-foe')
  const dialog = page.getByRole('dialog')
  await retryUntilVisible(dialog, () => page.getByRole('button', { name: 'Enlarge terrain layout B: Tipping Point' }).click())
  const board = dialog.locator('svg[aria-label]').first()
  // Page 25 of the Event Companion prints 24 distances; the 20 to terrain come again on the other half of the board.
  await expect(board.locator('line[marker-end]')).toHaveCount(44)
  await expect(board.locator('text').filter({ hasText: /^11″$/ })).toHaveCount(2)
  await expect(board.locator('text').filter({ hasText: /^12″$/ })).toHaveCount(2)
  await expect(board.locator('text').filter({ hasText: /[⅛¼⅜½⅝¾⅞]″$/ })).toHaveCount(0)
  await expect(dialog.getByText('Distance printed on the card', { exact: true })).toBeVisible()
  await expect(dialog.getByText('For tilted terrain', { exact: false })).toHaveCount(0)
})

/** The large map of a mission's second layout, and the width it is drawn at. */
async function openedMap(page: Page) {
  await page.goto('/missions/chapter-approved-2026-2027/matchups/purge-the-foe/purge-the-foe')
  const dialog = page.getByRole('dialog')
  await retryUntilVisible(dialog, () => page.getByRole('button', { name: 'Enlarge terrain layout B: Tipping Point' }).click())
  const board = dialog.locator('svg[aria-label]').first()
  return { dialog, board, width: async () => Math.round((await board.boundingBox())!.width) }
}

test('a mission map zooms by button', async ({ page }) => {
  const { dialog, width } = await openedMap(page)
  const whole = await width()
  await dialog.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await expect.poll(width).toBeGreaterThan(whole * 1.4)
  await dialog.getByRole('button', { name: 'Whole map', exact: true }).click()
  await expect.poll(width).toBe(whole)
})

test('a mission map fills the screen with the whole board, and Back returns to the map it opened from', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const { dialog, board } = await openedMap(page)
  // Its lower half is below the dialog's edge, which is what full screen is for.
  await expect(board).not.toBeInViewport({ ratio: 0.95 })
  await dialog.getByRole('button', { name: 'Full screen', exact: true }).click()
  const full = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Zoom in', exact: true }) })
  await expect(full.getByRole('button', { name: 'Full screen', exact: true })).toHaveCount(0)
  await expect(full.locator('svg[aria-label]').first()).toBeInViewport({ ratio: 1 })
  await full.getByRole('button', { name: 'Mat ruler', exact: true }).click()
  await page.goBack()
  await expect(dialog.getByRole('button', { name: 'Full screen', exact: true })).toBeFocused()
  await expect(dialog.getByRole('button', { name: 'Mat ruler', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('a mission map zooms by pinch on a phone', async ({ browser }) => {
  const context = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  const { dialog, board, width } = await openedMap(page)
  const whole = await width()
  // Pinched from further down than its top, which the way back must not be left behind at.
  await dialog.locator('[data-slot="dialog-body"]').evaluate((body) => body.scrollTo(0, 200))
  const box = (await board.boundingBox())!
  const middle = { x: box.x + box.width / 2, y: box.y + box.height * 0.6 }
  const session = await context.newCDPSession(page)
  const spread = (type: 'touchStart' | 'touchMove', apart: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [
        { x: middle.x - apart, y: middle.y, id: 0 },
        { x: middle.x + apart, y: middle.y, id: 1 },
      ],
    })
  await spread('touchStart', 40)
  await spread('touchMove', 60)
  await spread('touchMove', 80)
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(width).toBeGreaterThan(whole * 1.7)
  // Panned to its far corner and then narrowed, the board still fills its frame: the old offset would leave a gap beside it.
  const finger = (type: 'touchStart' | 'touchMove', by: number) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x: PHONE.width - 40 - by, y: middle.y + 100 - by, id: 0 }] })
  for (let swipe = 0; swipe < 6; swipe++) {
    await finger('touchStart', 0)
    for (const by of [80, 160, 280]) await finger('touchMove', by)
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const frame = dialog.locator('[data-base-ui-swipe-ignore]')
  await page.setViewportSize({ width: PHONE.width - 60, height: PHONE.height })
  await expect
    .poll(async () => {
      const [drawn, held] = [(await board.boundingBox())!, (await frame.boundingBox())!]
      return (
        drawn.x <= held.x + 1 &&
        drawn.y <= held.y + 1 &&
        drawn.x + drawn.width >= held.x + held.width - 1 &&
        drawn.y + drawn.height >= held.y + held.height - 1
      )
    })
    .toBe(true)
  await page.setViewportSize(PHONE)
  await expect(dialog.getByRole('button', { name: 'Whole map', exact: true })).toBeInViewport({ ratio: 1 })
  await dialog.getByRole('button', { name: 'Whole map', exact: true }).click()
  await expect.poll(width).toBe(whole)
})

test('Tipping Point shows five layout objectives with a shared central area', async ({ page }) => {
  await page.goto('/missions/chapter-approved-2026-2027/matchups/take-and-hold/reconnaissance')
  const dialog = page.getByRole('dialog')
  await retryUntilVisible(dialog, () => page.getByRole('button', { name: 'Enlarge terrain layout A: Tipping Point' }).click())
  await expect(dialog.getByText('Objective terrain', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(dialog.locator('svg title').filter({ hasText: /^Objective marker outside terrain \(40 mm\)$/ })).toHaveCount(0)
  const objectives = dialog.locator('svg title').filter({ hasText: /^Objective terrain$/ })
  await expect(objectives).toHaveCount(5)
  // The two central footprints share one marker, drawn at the board's centre.
  expect((await objectiveTerrainAt(dialog)).filter(({ x, y }) => Math.hypot(x - 30, y - 22) < 0.5)).toHaveLength(1)
  await expect(dialog.locator('svg text').filter({ hasText: /^OBJECTIVE$/ })).toHaveCount(5)
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await screenshot(page, 'tipping-point-objectives-phone.png')
})

test('Purge and Reconnaissance show two independent central objectives', async ({ page }) => {
  await page.goto('/missions/chapter-approved-2026-2027/matchups/purge-the-foe/reconnaissance')
  const dialog = page.getByRole('dialog')
  await retryUntilVisible(dialog, () => page.getByRole('button', { name: 'Enlarge terrain layout A: Hammer and Anvil' }).click())
  await expect(dialog.locator('svg title').filter({ hasText: /^Objective terrain$/ })).toHaveCount(6)
  const central = (await objectiveTerrainAt(dialog)).filter(({ x, y }) => Math.hypot(x - 30, y - 22) < 8)
  expect(central).toHaveLength(2)
  // Apart by more than a marker's width, so neither is a shared one drawn twice.
  expect(Math.hypot(central[0].x - central[1].x, central[0].y - central[1].y)).toBeGreaterThan(2.16)
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await screenshot(page, 'purge-recon-objectives-phone.png')
})

/** Where the board draws each objective terrain marker, in board inches. */
async function objectiveTerrainAt(dialog: Locator) {
  const transforms = await dialog
    .locator('svg title')
    .filter({ hasText: /^Objective terrain$/ })
    .evaluateAll((titles) => titles.map((title) => title.parentElement?.getAttribute('transform') ?? ''))
  return transforms.flatMap((transform) => {
    const match = /translate\(([-\d.e]+) ([-\d.e]+)\)/.exec(transform)
    return match ? [{ x: Number(match[1]), y: Number(match[2]) }] : []
  })
}

test('a mission opens while its terrain layouts load', async ({ page }) => {
  await page.goto('/missions/chapter-approved-2026-2027')

  const { promise: terrainHeld, resolve: releaseTerrain } = Promise.withResolvers<void>()
  const { promise: started, resolve: terrainStarted } = Promise.withResolvers<void>()
  await page.route('**/_serverFn/**', async (route) => {
    const url = decodeURIComponent(route.request().url())
    if (url.includes('"matchupIds"')) {
      terrainStarted()
      await terrainHeld
    }
    await route.continue()
  })

  const opening = page.locator('a[href*="/matchups/"]').first().click()
  await started
  try {
    await expect(page.getByRole('heading', { level: 1, name: / vs / })).toBeVisible({ timeout: 5_000 })
    await expect(page.getByRole('heading', { name: 'Loading terrain layouts' })).toBeVisible()
    await expect(page.getByText('Mission pack', { exact: true })).toHaveCount(0)
  } finally {
    releaseTerrain()
  }
  await opening
  await expect(page.getByRole('button', { name: /Enlarge terrain layout/ }).first()).toBeVisible()
})

test('terrain layout preserves structural corners and source distances', async ({ page }) => {
  await page.goto('/missions/chapter-approved-2026-2027/matchups/take-and-hold/priority-assets')
  const dialog = page.getByRole('dialog')
  await retryUntilVisible(dialog, () => page.getByRole('button', { name: 'Enlarge terrain layout C: Dawn of War' }).click())
  const board = dialog.locator('svg[aria-label]').first()
  await expect(board.locator('polyline[stroke-linejoin="miter"]').first()).toBeAttached()
  await expect(board.locator('text').filter({ hasText: /^AB$/ }).first()).toBeVisible()
  // Both corners of each full-width zone give its depth, as Hammer and Anvil's do.
  await expect(board.locator('line[marker-end]')).toHaveCount(42)
  await expect(board.locator('text').filter({ hasText: /^6″$/ }).first()).toBeVisible()
})

test('a matchup keeps each action in the column of the side whose mission asks for it', async ({ page }) => {
  // Priority Assets asks for the action here, and it is the side drawn second, so an
  // action packed into the first free column would read as the other side's.
  await page.goto('/missions/chapter-approved-2026-2027/matchups/take-and-hold/priority-assets')
  const column = (name: string) => page.getByRole('heading', { name, exact: true }).locator('..')
  // The mission shares its action's name, so the action is told apart by its label.
  const action = /Action\s*Secure Asset/i
  await expect(column('Inescapable Dominion')).not.toContainText(action)
  await expect(column('Secure Asset')).toContainText(action)
})

test('a player can enter through the roster library and browse the product', async ({ page }) => {
  const reference = page.getByRole('navigation', { name: 'Reference' })
  // Signed out, the library is the same page, holding the one roster a visitor keeps without an account.
  await page.goto('/rosters')
  await expect(page.getByRole('heading', { name: 'No rosters yet' })).toBeVisible()

  await signUp(page, 'Alice')
  await page.goto('/rosters')

  await expect(page.getByRole('heading', { name: 'Rosters', exact: true, level: 1 })).toBeVisible()
  const rendered = await page.request.get('/rosters')
  expect(await rendered.text()).toContain('Build, import, organize, and share your armies')
  await expect(
    page.getByText("Build one from your faction's datasheets, or bring in a list you already made in another app."),
  ).toBeVisible()
  // With no lists yet there is nothing to narrow.
  await expect(page.getByLabel('Roster filters')).toHaveCount(0)
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'First list' })
  await page.goto('/rosters')
  await page.getByRole('button', { name: 'Battle size', exact: true }).click()
  // No list is of this size, so it is refused.
  await expect(page.getByRole('button', { name: /^Incursion/ })).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Escape')
  await page.goto('/rosters?limit=1000')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page).toHaveURL('/rosters')
  await page.getByRole('button', { name: /^Sort:/ }).click()
  await page.getByRole('menuitemradio', { name: 'A to Z' }).click()
  await expect(page.getByRole('button', { name: 'Sort: A to Z' })).toBeVisible()
  await expect(page).toHaveURL('/rosters')
  // A tab opened on another page reads only cookies written for the whole site, even after the router moves it here.
  await page.goto('/')
  await page.getByRole('navigation', { name: 'Army' }).getByRole('link', { name: 'Rosters', exact: true }).click()
  await expect(page).toHaveURL('/rosters')
  await expect(page.getByRole('button', { name: 'Sort: A to Z' })).toBeVisible()
  await page.getByRole('button', { name: /^Sort:/ }).click()
  await page.getByRole('menuitemradio', { name: 'Recently updated', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Sort: Recently updated' })).toBeVisible()
  // The default is written, not expired: the iOS shell would bring an expired cookie back on its next launch.
  expect((await page.context().cookies()).find((cookie) => cookie.name === 'praetorium_roster_sort')?.value).toBe('updated-desc')
  await screenshot(page, 'roster-library.png', { fullPage: true })
  await page.getByRole('link', { name: 'New roster', exact: true }).click()
  await expect(page).toHaveURL('/rosters/new')
  await expect(page.getByRole('heading', { name: 'New roster', exact: true })).toBeVisible()
  await page.getByLabel('Find a faction').fill('Necr')
  await expect(page.getByRole('button', { name: 'Build Necrons', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Build Death Guard', exact: true })).toHaveCount(0)
  await screenshot(page, 'new-roster.png', { fullPage: true })
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await screenshot(page, 'new-roster-phone.png', { fullPage: true })
  await page.setViewportSize({ width: 1600, height: 900 })
  await buildFaction(page, 'Necrons')
  // Back passes over the page the roster was started from.
  const built = page.url()
  await page.goBack()
  await expect(page).toHaveURL('/rosters')
  await page.goto(built)
  let setup = await openSetupPart(page, 'Detachments')
  await expect(setup.getByText('0/3 DP used')).toBeVisible()
  await expect(setup.getByRole('button', { name: 'Done', exact: true })).toBeDisabled()
  await setup.getByRole('button', { name: 'Select Awakened Dynasty' }).click()
  await expect(setup.getByText('3/3 DP used')).toBeVisible()
  await setup.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(setup).toBeHidden()
  await pressDisposition(page, 'Take and Hold')
  await expect(page.getByRole('button', { name: 'Faction: Necrons', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Detachments: Awakened Dynasty', exact: true })).toBeVisible()
  await expect(page.getByText('Take and Hold', { exact: true })).toBeVisible()
  await pressBattleSize(page, /^Incursion/)
  await expect(page.getByRole('button', { name: 'Battle size: Incursion', exact: true })).toBeVisible()
  await pressDetachments(page, 'Awakened Dynasty', 'Cryptek Conclave')
  await expect(page.getByLabel('Add a unit')).toBeVisible()
  await expectNoPageScroll(page)
  await page.setViewportSize(PHONE)
  await expectNoPageScroll(page)
  await screenshot(page, 'roster-editor-phone.png')
  await page.setViewportSize({ width: 1600, height: 900 })
  setup = await openSetupPart(page, 'Detachments')
  // An outside click or Escape closes only what is on top: the reference first, then the picker beneath it.
  const detachmentReference = page.getByRole('dialog', { name: 'Cryptek Conclave', exact: true })
  const clickOutside = () => page.mouse.click(10, 850)
  for (const close of [() => page.keyboard.press('Escape'), clickOutside]) {
    await setup.getByRole('button', { name: 'View Cryptek Conclave detachment reference', exact: true }).click()
    await expect(detachmentReference).toBeVisible()
    await close()
    // Its accessible name changes first. The picker still ignores outside clicks while the reference is mounted.
    await expect(page.locator('#detachment-reference-dialog')).toHaveCount(0)
    await expect(setup).toBeVisible()
  }
  await clickOutside()
  await expect(setup).toBeHidden()
  await pressDetachments(page, 'Cryptek Conclave', 'Cursed Legion')
  await add(page, 'Lokhust Destroyers')
  await page
    .getByRole('button', { name: /^Lokhust Destroyers/ })
    .first()
    .click()
  // VS Data credits the Detachment rule that makes the change, Cold Fervour, rather than the Detachment.
  const modifiedStrength = page.getByRole('button', {
    name: 'S 7, modified from 5 by Cold Fervour',
  })
  await expect(modifiedStrength).toBeVisible()
  await modifiedStrength.hover()
  await expect(page.getByRole('tooltip')).toContainText('5 → 7')
  await expect(page.getByRole('tooltip')).toContainText('Cold Fervour')
  await screenshot(page, 'contextual-datasheet-modifier.png', { fullPage: true })
  await add(page, 'Skorpekh Lord')
  await add(page, 'Immortals')
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  const immortalsWeapons = page.locator('aside[aria-label="Loadout"]')
  const gauss = immortalsWeapons.getByRole('listitem', { name: 'Gauss blaster', exact: true })
  await expect(gauss.getByText('5', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /modified from 5 by (Cursed Legion|Cold Fervour)/ })).toHaveCount(0)
  await screenshot(page, 'cursed-immortals-base-strength.png', { fullPage: true })
  await page.getByRole('link', { name: 'Rosters', exact: true }).click()
  await page.getByRole('button', { name: 'Import roster' }).click()
  await expect(page.getByRole('dialog', { name: 'Import roster' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('link', { name: 'Battles' }).click()
  await expect(page.getByRole('heading', { name: 'Battles', exact: true })).toBeVisible()
  await expect(page.getByText('No battles yet', { exact: true })).toBeVisible()

  await reference.getByRole('link', { name: 'Factions' }).click()
  await expect(page.locator('[data-shelf="Chaos"]')).toBeVisible()
  await expect(page.locator('[data-shelf="Imperium"]')).toBeVisible()
  await expect(page.locator('[data-shelf="Xenos"]')).toBeVisible()
  await page.goto('/factions/dark-angels')
  const darkAngelsDatasheets = page.getByRole('link', { name: /Datasheets/ })
  // Its own cards and the Legends and Crucible pages it lists beside them.
  await expect(darkAngelsDatasheets).toHaveText(/^Datasheets\s*39$/)
  await expect(page.getByText('Detachments', { exact: true }).locator('..')).toContainText('3')
  await expect(page.getByText('Gladius Task Force', { exact: true })).toHaveCount(0)
  await screenshot(page, 'dark-angels-faction-content.png', { fullPage: true })
  await darkAngelsDatasheets.click()
  await expect(page.locator('main > header [data-faction-mark="mfm-1-7~470a-6daa-9014-12df"]')).toBeVisible()
  await expect(page.getByText('Epic heroes', { exact: true }).locator('..')).toContainText(/Epic heroes\s*\d+/)
  await expect(page.getByText('Infantry', { exact: true }).locator('..')).toContainText(/Infantry\s*\d+/)
  await expect(page.getByText('Vehicles', { exact: true }).locator('..')).toContainText(/Vehicles\s*\d+/)
  await expect(page.getByRole('link', { name: /Asmodai/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Intercessor Squad/ })).toHaveCount(0)
  await page.goto('/rosters/new')
  await buildFaction(page, 'Dark Angels')
  const darkAngelsSetup = await openSetupPart(page, 'Detachments')
  await expect(darkAngelsSetup.getByRole('button', { name: 'Select Inner Circle Task Force' })).toBeVisible()
  await expect(darkAngelsSetup.getByRole('button', { name: 'Select Gladius Task Force' })).toBeVisible()
  await expect(darkAngelsSetup.getByRole('button', { name: 'Select Assault Brethren' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('/factions')
  const necrons = page.locator('[data-shelf="Xenos"] [data-faction="Necrons"]')
  const favouriteSaved = page.waitForResponse(
    (response) =>
      response.ok() && response.request().method() === 'POST' && Boolean(response.request().postData()?.includes('catalogueId')),
  )
  await necrons.getByRole('button', { name: 'Add Necrons to favourites' }).click()
  await favouriteSaved
  await expect(page.locator('[data-shelf="Favourites"] [data-faction]').first()).toHaveAttribute('data-faction', 'Necrons')
  await expect(page.locator('[data-shelf="Xenos"] [data-faction]').first()).toHaveAttribute('data-faction', 'Aeldari')
  const serverRenderedFavourites = await (await page.request.get('/factions')).text()
  expect(serverRenderedFavourites).toMatch(/data-shelf="Favourites"[\s\S]+data-faction="Necrons"/)
  await screenshot(page, 'faction-index.png', { fullPage: true })
  await page.getByRole('link', { name: 'Rosters' }).click()
  await page.getByRole('link', { name: 'New roster', exact: true }).click()
  const favourite = page.locator('main [data-shelf]').first()
  await expect(favourite).toHaveAttribute('data-shelf', 'Favourites')
  await expect(favourite.getByRole('button', { name: 'Build Necrons', exact: true })).toBeVisible()
  await reference.getByRole('link', { name: 'Factions' }).click()
  await necrons.getByRole('link').click()
  await expect(page).toHaveURL('/factions/necrons')
  await expect(page.getByRole('link', { name: /Datasheets/ })).toBeVisible()
  const reanimationProtocols = page.locator('details').filter({ has: page.getByRole('heading', { name: 'Reanimation Protocols' }) })
  await expect(reanimationProtocols).toContainText('Command phase')
  const cryptek = page.getByText('Cryptek Conclave').locator('../..')
  await expect(cryptek).toContainText('6 stratagems · 4 enhancements')
  await expect(cryptek).toContainText('2 DP')
  await expect(cryptek).toContainText('Priority Assets')
  const descriptionPages = await Promise.all(
    ['hand-of-the-dynasty', 'skyshroud-spearhead', 'the-phaerons-armoury'].map(async (detachment) =>
      (await page.request.get(`/factions/necrons/detachments/${detachment}`)).text(),
    ),
  )
  for (const contents of descriptionPages) expect(contents).not.toContain('Description unavailable')
  await screenshot(page, 'faction-reference.png', { fullPage: true })
  await page.getByRole('link', { name: /Cryptek Conclave/ }).click()
  await expect(page).toHaveURL('/factions/necrons/detachments/cryptek-conclave')
  await expect(page.locator('main [data-faction-mark="necrons"]').first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Cryptek Conclave', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Technosorcerous Augmentations' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Enhancements/ })).toContainText('4')
  await expect(page.getByRole('heading', { name: 'Quantum Abacus' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Stratagems/ })).toContainText('6')
  await expect(page.getByRole('heading', { name: 'Molecular Targeting' })).toBeVisible()
  await expect(
    page
      .getByRole('heading', { name: /Stratagems/ })
      .locator('..')
      .locator('article > div:last-child'),
  ).toHaveCount(6)
  const detachmentResponse = await page.request.get('/factions/necrons/detachments/cryptek-conclave')
  expect(await detachmentResponse.text()).toContain('Technosorcerous Augmentations')
  await screenshot(page, 'detachment.png', { fullPage: true })
  await page.setViewportSize(PHONE)
  await screenshot(page, 'detachment-phone.png', { fullPage: true })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.getByRole('link', { name: 'Necrons', exact: true }).click()
  await page.getByRole('link', { name: /Datasheets/ }).click()
  await expect(page).toHaveURL(/\/datasheets$/)
  await expect(page.getByLabel('Find a datasheet')).toBeVisible()
  await page.getByLabel('Find a datasheet').fill('Overlord')
  await expect(page.getByRole('link', { name: /Overlord/ }).first()).toBeVisible()
  // Both Overlord datasheets, and the Catacomb Command Barge through its Overlord's blade.
  await expect(page.locator('main h2.rubric').filter({ hasText: /^Datasheets\s*\d+$/ })).toHaveText(/^Datasheets\s*3$/)
  await screenshot(page, 'faction-datasheets.png', { fullPage: true })
  await page
    .getByRole('link', { name: /Overlord/ })
    .first()
    .click()
  await expect(page).toHaveURL('/factions/necrons/datasheets/overlord')
  await expect(page.getByRole('heading', { name: 'Overlord', exact: true })).toBeVisible()
  await expect(page.getByText('90 pts').first()).toBeVisible()
  await expect(page.getByRole('heading', { name: /Ranged weapons/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Melee weapons/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Abilities', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reanimation Protocols', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tactical Leader' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Wargear abilities/ })).toBeVisible()
  await expect(page.getByText('1 model', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Unit composition' })).toBeVisible()
  // Composition, loadout and wargear options are the source's own words, so the page states none of them.
  await expect(page.getByText(/This model is equipped with:/)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Attachments' })).toBeVisible()
  await expect(page.getByText('Can lead', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Detachments/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Devastating Wounds' }).first().hover()
  await expect(page.getByRole('tooltip').getByText('DEVASTATING WOUNDS', { exact: true })).toBeVisible()
  await expect(page.getByRole('tooltip').locator('[data-rule-summary]')).toHaveText(/\S/)
  await screenshot(page, 'keyword-tooltip.png', { fullPage: true })
  await screenshot(page, 'datasheet.png', { fullPage: true })
  await page.goto('/factions/necrons/datasheets/ghost-ark')
  await expect(page.getByRole('heading', { name: 'Repair Barge' })).toBeVisible()
  // VS Data types the Ghost Ark's capacity, so its Transport card states it in the app's words, never the rule's own.
  await expect(page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Transport', exact: true }) })).toContainText(
    'Holds up to 10 NECRON WARRIORS models, plus a single NECRONS INFANTRY CHARACTER model.',
  )
  await screenshot(page, 'transport-datasheet.png', { fullPage: true })
  await page.setViewportSize(PHONE)
  await screenshot(page, 'transport-datasheet-phone.png', { fullPage: true })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/factions/necrons/datasheets/overlord-with-translocation-shroud')
  await expect(page.getByRole('heading', { name: 'Overlord with Translocation Shroud', exact: true })).toBeVisible()
  await expect(page.getByText('Invulnerable save', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Translocation Shroud', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Resurrection Orb' })).toBeVisible()
  await screenshot(page, 'translocation-shroud.png', { fullPage: true })
})

test('the first sort choice orders saved rosters and persists on mobile', async ({ page }) => {
  await signUp(page, 'Roster sorter')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Zulu roster' })
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Alpha roster' })
  await page.goto('/rosters')

  const rows = page.locator('[data-roster]')
  await expect(rows.first()).toHaveAttribute('data-roster', 'Alpha roster')
  await page.getByRole('button', { name: /^Sort:/ }).click()
  await page.getByRole('menuitemradio', { name: 'Z to A' }).click()
  await expect(rows.first()).toHaveAttribute('data-roster', 'Zulu roster')
  await expect(page.getByRole('button', { name: 'Sort: Z to A' })).toBeVisible()

  await page.setViewportSize(PHONE)
  await page.getByRole('button', { name: /^Sort:/ }).click()
  await page.getByRole('menuitemradio', { name: 'A to Z' }).click()
  await expect(rows.first()).toHaveAttribute('data-roster', 'Alpha roster')
  await page.reload()
  await expect(rows.first()).toHaveAttribute('data-roster', 'Alpha roster')
  expect(await (await page.request.get('/rosters')).text()).toContain('aria-label="Sort: A to Z"')
})

test('a guest roster stays within the native mobile builder viewport', async ({ page, context }) => {
  await context.addInitScript({ content: NATIVE_SHELL_SCRIPT })
  await page.setViewportSize(PHONE)
  await startRoster(page)

  const content = page.locator('[data-native-app-content]')
  await expect(content).toHaveAttribute('data-immersive', 'true')
  await expect(page.locator('[data-roster-builder]')).toBeVisible()
  await expectNoPageScroll(page)
  await screenshot(page, 'guest-roster-mobile-native.png')
  await page.mouse.wheel(0, 1000)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.setViewportSize({ width: 390, height: 568 })
  await expectNoPageScroll(page)
  await page.reload()
  await expect(content).toHaveAttribute('data-immersive', 'true')
  await expectNoPageScroll(page)
})

test('a dense squad datasheet remains readable at desktop and phone widths', async ({ page }) => {
  await page.goto('/factions/dark-angels/datasheets/deathwing-terminator-squad')
  await expect(page.getByRole('heading', { name: 'Deathwing Terminator Squad', exact: true })).toBeVisible()
  const header = page.locator('main header')
  await expect(header.getByText('5 models', { exact: true })).toBeVisible()
  await retryUntilVisible(page.getByRole('tooltip').getByText('10 models').first(), () =>
    header.getByRole('button', { name: /pts, all prices$/ }).click(),
  )
  await page.keyboard.press('Escape')
  await expect(page.getByText('Models', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Invulnerable save', { exact: true })).toBeVisible()
  await expect(page.getByText('4+', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Ranged weapons 5', exact: true })).toBeVisible()
  const missiles = page.getByRole('rowgroup', { name: 'cyclone missile launcher profiles' })
  await expect(missiles.getByRole('rowheader', { name: 'Frag', exact: true })).toBeVisible()
  await expect(missiles.getByRole('rowheader', { name: 'Krak', exact: true })).toBeVisible()
  const plasma = page.getByRole('rowgroup', { name: 'plasma cannon profiles' })
  await expect(plasma.getByRole('rowheader', { name: 'Standard', exact: true })).toBeVisible()
  await expect(plasma.getByRole('rowheader', { name: 'Supercharge', exact: true })).toBeVisible()
  // A snapshot built since #4647 counts the Chainfist's Hunter mode under the Chainfist, an older one apart.
  await expect(page.getByRole('heading', { name: /^Melee weapons [34]$/ })).toBeVisible()
  await expect(page.getByRole('rowheader', { name: /HUNTER: MONSTER\/VEHICLE$/ })).toBeVisible()
  await expect(page.getByText('Captain in Terminator Armour', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Ancient in Terminator Armou?r$/)).toBeVisible()
  await screenshot(page, 'deathwing-terminator-datasheet.png', { fullPage: true })

  await page.setViewportSize(PHONE)
  await screenshot(page, 'deathwing-terminator-datasheet-phone.png', { fullPage: true })
})

test('weapon profile modes use readable casing', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.goto('/factions/necrons/datasheets/ctan-shard-of-the-void-dragon')
  const spear = page.getByRole('rowgroup', { name: 'spear of the void dragon profiles' })
  await expect(spear.getByRole('rowheader', { name: 'Strike', exact: true })).toBeVisible()
  await expect(spear.getByRole('rowheader', { name: 'Sweep', exact: true })).toBeVisible()
  await screenshot(page.getByRole('heading', { name: 'Melee weapons 2', exact: true }).locator('..'), 'void-dragon-weapon-profiles.png')
})

test('a tab never opened before starts at its top', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: PHONE })).newPage()
  await page.goto('/factions/dark-angels/datasheets/deathwing-terminator-squad')
  // The router scrolls to the top once it hydrates, which would undo an earlier scroll.
  const search = page.getByPlaceholder('Search everything…')
  await retryUntilVisible(search, () => page.getByRole('button', { name: 'Search Praetorium' }).click())
  await page.keyboard.press('Escape')
  await expect(search).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(844 * 2)
  await page.mouse.move(195, 300)
  await page.mouse.wheel(0, 600)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.getByRole('navigation', { name: 'Application sections' }).getByRole('link', { name: 'Battles' }).click()
  await expect(page).toHaveURL('/battles')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
})

test('each application tab returns to where it was left', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: PHONE })).newPage()
  const sections = page.getByRole('navigation', { name: 'Application sections' })

  await page.goto('/factions/dark-angels/datasheets/deathwing-terminator-squad')
  const search = page.getByPlaceholder('Search everything…')
  await retryUntilVisible(search, () => page.getByRole('button', { name: 'Search Praetorium' }).click())
  await page.keyboard.press('Escape')
  await expect(search).toHaveCount(0)
  const viewportHeight = await page.evaluate(() => window.innerHeight)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(viewportHeight)
  await page.mouse.move(195, 300)
  await page.mouse.wheel(0, 600)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  const factionScroll = await page.evaluate(() => window.scrollY)
  await sections.getByRole('link', { name: 'Battles' }).click()
  await expect(page).toHaveURL('/battles')

  await sections.getByRole('link', { name: 'Factions' }).click()
  await expect(page).toHaveURL('/factions/dark-angels/datasheets/deathwing-terminator-squad')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(factionScroll)
  // Going back climbs the reopened tab instead of returning to the tab left.
  await page.goBack()
  await expect(page).toHaveURL('/factions/dark-angels/datasheets')
  await page.goForward()
  await expect(page).toHaveURL('/factions/dark-angels/datasheets/deathwing-terminator-squad')

  // The section you are already in has one obvious destination left: its top.
  await sections.getByRole('link', { name: 'Factions' }).click()
  await expect(page).toHaveURL('/factions')

  await sections.getByRole('link', { name: 'Battles' }).click()
  await sections.getByRole('link', { name: 'Factions' }).click()
  await expect(page).toHaveURL('/factions')
})

test('a tab left before its page draws keeps none of the last page’s scroll', async ({ page }) => {
  await signInAsPreview(page)
  await page.setViewportSize(PHONE)
  const sections = page.getByRole('navigation', { name: 'Application sections' })
  await page.goto('/factions')
  await expect(page.locator('html[data-hydrated]')).toBeAttached()
  await page.mouse.move(195, 300)
  await page.mouse.wheel(0, 600)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)

  // Holds Friends' reads, so its address is up while Factions is still on screen.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/_serverFn/**', async (route) => {
    await held
    await route.continue()
  })
  await sections.getByRole('link', { name: 'Friends' }).click()
  await expect(page).toHaveURL('/friends')
  await expect(page.getByRole('heading', { name: 'Factions', level: 1 })).toBeVisible()
  await sections.getByRole('link', { name: 'Rosters' }).click()
  release()
  await expect(page.getByRole('heading', { name: 'Rosters', level: 1 })).toBeVisible()
  // What the tab remembers, since the page is put back to it only after it has drawn.
  const remembered = await page.evaluate(() => sessionStorage.getItem('praetorium.native-tab-owned:friends'))
  expect(JSON.parse(remembered!)).toMatchObject({ href: '/friends', scrollY: 0 })

  await sections.getByRole('link', { name: 'Friends' }).click()
  await expect(page.getByRole('heading', { name: 'Friends', level: 1 })).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)

  // Groups come first, whoever was played last.
  await expect(page.getByRole('heading', { name: 'Groups', level: 2, exact: true })).toBeVisible()
  const rows = await page
    .locator('[data-played-with] a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')!.split('/')[1]))
  expect(new Set(rows)).toEqual(new Set(['groups', 'friends']))
  expect(rows).toEqual(rows.toSorted().toReversed())
})

test('a link into another tab goes back up that tab', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.goto('/factions/necrons')
  const battle = page.locator('article a[href^="/battles/"]').first()
  const href = (await battle.getAttribute('href'))!
  await battle.click()
  await expect(page).toHaveURL(href)

  await page.goBack()
  await expect(page).toHaveURL('/battles')
})

test.describe('data update anchors', () => {
  // The rows only exist for a catalogue that carries a history; the release pin may predate it.
  test.skip(!fs.existsSync(join(catalogue, 'changes', 'history.json')), 'the catalogue under test carries no data-update history')

  /** A row that starts closed. */
  async function closedRow(page: Page) {
    await page.goto('/data-updates')
    const closed = page.locator('main details:not([open])').first()
    await expect(closed).toBeAttached()
    const id = await closed.getAttribute('id')
    if (!id) throw new Error('Data update row is missing its anchor')
    return { row: page.locator(`#${id}`) }
  }

  const belowHeader = async (page: Page, id: string) => {
    const top = await page.evaluate((target) => document.getElementById(target)?.getBoundingClientRect().top ?? -1, id)
    const header = await page.evaluate(() => document.querySelector('header')?.getBoundingClientRect().bottom ?? 0)
    return top >= header && top < (page.viewportSize()?.height ?? 0)
  }

  test("an army's page lists only that army's changes", async ({ page }) => {
    await page.goto('/data-updates')
    // A retired rules version's block names no army page, so the first block that does is followed.
    const named = page.locator('main [data-factions]:not([data-factions=""])').first()
    await expect(named).toBeAttached()
    const slug = (await named.getAttribute('data-factions'))!.split(' ')[0]
    const href = `/data-updates/${slug}`
    await page.goto(href)

    const firstUpdate = page.locator('main details').first()
    if (!(await firstUpdate.evaluate((element) => (element as HTMLDetailsElement).open))) await firstUpdate.locator('summary').click()
    await expect(page.locator('main [data-factions]').first()).toBeVisible()
    expect(
      new Set(
        await page.locator('main [data-factions]').evaluateAll((blocks) => blocks.map((block) => block.getAttribute('data-factions'))),
      ),
    ).toEqual(new Set([href.split('/').at(-1)]))
  })

  test('an address naming an update opens it', async ({ page }) => {
    const { row } = await closedRow(page)
    const id = (await row.getAttribute('id'))!

    await page.goto(`/data-updates#${id}`)

    await expect(page.locator(`[id="${id}"]`)).toHaveAttribute('open', '')
    await expect.poll(() => belowHeader(page, id)).toBe(true)
  })
})

const leaveRostersTabOnDeletedRoster = (page: Page) =>
  page.evaluate(() =>
    sessionStorage.setItem(
      'praetorium.native-tab-owned:rosters',
      JSON.stringify({ href: '/rosters/deleted-roster', scrollY: 0, regions: {} }),
    ),
  )

test('a tab forgets a page that no longer exists', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await leaveRostersTabOnDeletedRoster(page)
  const sections = page.getByRole('navigation', { name: 'Application sections' })
  await sections.getByRole('link', { name: 'Rosters' }).click()
  await expect(page.getByRole('heading', { name: 'No such roster' })).toBeVisible()
  await sections.getByRole('link', { name: 'More' }).click()
  await expect(page).toHaveURL('/more')
  await sections.getByRole('link', { name: 'Rosters' }).click()
  await expect(page).toHaveURL('/rosters')
})

test('a roster that no longer exists stays missing when the reader returns to it', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await leaveRostersTabOnDeletedRoster(page)
  await watchForRouteError(page)
  const sections = page.getByRole('navigation', { name: 'Application sections' })
  await sections.getByRole('link', { name: 'Rosters' }).click()
  await expect(page.getByRole('heading', { name: 'No such roster' })).toBeVisible()
  await sections.getByRole('link', { name: 'More' }).click()
  await expect(page).toHaveURL('/more')
  await page.goBack()
  await expect(page).toHaveURL('/rosters/deleted-roster')
  await expect(page.getByRole('heading', { name: 'No such roster' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-route-error-seen', 'false')
})
