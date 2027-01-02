import { expect, type Page, test } from './test'
import { expectWorkSynced } from './storage'
import { NATIVE_SHELL_SCRIPT } from './native.harness'
import {
  seededRoster,
  serverDrawnPage,
  signUp,
  waitForRosterSave,
  followLink,
  expectNoPageOverflow,
  addUnit,
  PHONE,
  buildFaction,
  openSetupPart,
  pressBattleSize,
  pressDisposition,
  startRoster,
} from './account'
import {
  expectNoHorizontalOverflow,
  expectInsideHorizontalBounds,
  fadedEdges,
  expectVerticalPanOnly,
  openBuilder,
  add,
  attach,
  closePicker,
} from './builder.harness'

test('the roster workspace reserves the desktop picker while its book loads', async ({ browser, page: savedPage }) => {
  await openBuilder(savedPage)
  await addUnit(savedPage, 'Immortals')
  await expect(savedPage.locator('[data-unit="Immortals"]')).toBeVisible()
  await savedPage.getByLabel('Add a unit').fill('')
  await expect(savedPage.getByRole('button', { name: 'Add Lychguard', exact: true }).first()).toBeVisible()

  const serverPage = await serverDrawnPage(browser, savedPage, { viewport: { width: 1440, height: 900 } })
  await serverPage.goto(savedPage.url())
  await expect(serverPage.getByLabel('Add units')).toBeVisible()
  await expect(serverPage.getByLabel('Loading units')).toBeVisible()
  await expect(serverPage.getByRole('button', { name: 'Add Lychguard', exact: true })).toHaveCount(0)

  const coldContext = await browser.newContext({
    storageState: await savedPage.context().storageState(),
    viewport: { width: 1440, height: 900 },
  })
  const rosterUrl = savedPage.url()
  const page = await coldContext.newPage()
  try {
    const clientUnitRequests: string[] = []
    page.on('request', (request) => {
      const url = decodeURIComponent(request.url())
      if (url.includes('/_serverFn/') && url.includes('"catalogueId"') && url.includes('"query"') && url.includes('"battleSize"')) {
        clientUnitRequests.push(url)
      }
    })

    await page.addInitScript(() => {
      const values: number[] = []
      Object.assign(window, { __rosterLayoutShiftValues: values })
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean }
          if (!shift.hadRecentInput) values.push(shift.value)
        }
      }).observe({ type: 'layout-shift', buffered: true })
    })
    await page.goto(rosterUrl)
    await expect(page.getByRole('button', { name: 'Add Lychguard', exact: true }).first()).toBeVisible()
    expect(clientUnitRequests.length).toBeGreaterThan(0)
    const response = await page.request.get(page.url())
    const body = await response.body()
    expect(body.byteLength).toBeLessThan(500_000)
    expect(body.toString()).not.toContain('["collection"]')
    await page.waitForTimeout(1_500)
    const values = await page.evaluate(() => (window as typeof window & { __rosterLayoutShiftValues: number[] }).__rosterLayoutShiftValues)
    expect(values.reduce((total, value) => total + value, 0)).toBeLessThan(0.05)

    await page.setViewportSize({ width: 364, height: 759 })
    await page.reload()
    await expect(page.getByRole('button', { name: 'Add units', exact: true })).toBeVisible()
    await expectNoPageOverflow(page)
    const roster = page.locator('[data-slot="roster-units"]')
    await expectNoHorizontalOverflow(roster)
    await expectVerticalPanOnly(roster)

    await page.getByRole('button', { name: 'Add units', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Add Lychguard', exact: true }).first()).toBeVisible()
    await page.getByRole('dialog', { name: 'Add units' }).getByRole('button', { name: 'Close' }).click()

    await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
    const loadout = page.locator('aside[aria-label="Loadout"]')
    await expect(loadout).toBeVisible()
    await expect(loadout.getByRole('heading', { name: 'Attachments' })).toBeVisible()
    await expectNoPageOverflow(page)
    await expectNoHorizontalOverflow(loadout)
    const viewport = loadout.locator('[data-slot="scroll-area-viewport"]')
    await expectNoHorizontalOverflow(viewport)
    await expectVerticalPanOnly(viewport)
    await expectNoHorizontalOverflow(loadout.locator('[data-slot="unit-profile"]'))
  } finally {
    await coldContext.close()
  }
})

test('an edit made just before leaving the roster still saves', async ({ page }) => {
  await signUp(page, 'Hasty Builder')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Before leaving' })
  const saved = page.context().waitForEvent('response', (response) => Boolean(response.request().postData()?.includes('After leaving')))
  await page.getByLabel('List name').fill('After leaving')
  // A script click leaves inside the autosave's settle pause, which a pointer click cannot promise.
  await page
    .locator('a[href="/rosters"]')
    .first()
    .evaluate((link: HTMLAnchorElement) => link.click())
  await saved
  await page.reload()
  await expect(page.getByText('After leaving').first()).toBeVisible()
})

/** How tall the roster's header is, and where each word of its setup sits. */
const headerLayout = (page: Page) =>
  page.locator('[data-roster-builder] header').evaluate((header) => {
    const words = document.createTreeWalker(header.querySelector('[data-slot="roster-setup-bar"]')!, NodeFilter.SHOW_TEXT)
    const facts: { text: string; x: number; y: number }[] = []
    while (words.nextNode()) {
      // Read has a dot where Edit has an icon.
      if (words.currentNode.textContent === '·') continue
      const range = document.createRange()
      range.selectNodeContents(words.currentNode)
      const { x, y } = range.getBoundingClientRect()
      facts.push({ text: words.currentNode.textContent!, x: Math.round(x), y: Math.round(y) })
    }
    return { height: Math.round(header.getBoundingClientRect().height), facts }
  })

test('the roster header fits its facts on a desktop, fades whichever end it hides on a phone, and stays put between Edit and Read', async ({
  page,
}) => {
  await openBuilder(page)
  const meta = page.locator('[data-slot="roster-meta"]')
  await expectNoHorizontalOverflow(meta)
  const mode = page.getByRole('group', { name: 'Roster mode' })
  await expect.poll(() => fadedEdges(meta)).toEqual({ start: false, end: false })
  const filter = page.getByLabel('Add a unit')
  await filter.fill('nothing by this name')
  await expect(page.getByText('No matching units.')).toBeVisible()
  await page.getByRole('button', { name: 'Empty the picker filter' }).click()
  await expect(filter).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Empty the picker filter' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add Immortals', exact: true })).toBeVisible()

  await add(page, 'Necron Warriors')
  await add(page, 'Immortals')
  await page.setViewportSize(PHONE)
  // While editing, the same line holds the controls that change the facts, and Read puts its links exactly where they were.
  await expect.poll(() => fadedEdges(meta)).toEqual({ start: false, end: true })
  for (const viewport of [{ width: 1440, height: 900 }, PHONE]) {
    await page.setViewportSize(viewport)
    const editing = await headerLayout(page)
    expect(editing.facts.map(({ text }) => text)).toContain('Take and Hold')
    await mode.getByRole('button', { name: 'Read', exact: true }).click()
    await expect(meta.getByRole('link', { name: 'Awakened Dynasty', exact: true })).toBeVisible()
    expect(await headerLayout(page)).toEqual(editing)
    if (viewport !== PHONE) await mode.getByRole('button', { name: 'Edit', exact: true }).click()
  }
  await expect.poll(() => meta.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true)
  await expect.poll(() => fadedEdges(meta)).toEqual({ start: false, end: true })
  await meta.evaluate((node) => node.scrollTo({ left: node.scrollWidth }))
  await expect.poll(() => fadedEdges(meta)).toEqual({ start: true, end: false })
  await page.setViewportSize({ width: 1440, height: 900 })
  await meta.getByRole('link', { name: 'Take and Hold', exact: true }).click()
  await expect(page).toHaveURL(/\/force-dispositions\/take-and-hold$/)
  await expect(page.getByRole('heading', { name: 'Take and Hold', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /^vs Disruption/ })).toHaveAttribute(
    'href',
    '/missions/chapter-approved-2026-2027/matchups/take-and-hold/disruption',
  )
  await expect(page.getByRole('link', { name: /^Awakened Dynasty/ })).toHaveAttribute(
    'href',
    '/factions/necrons/detachments/awakened-dynasty',
  )
})

test('a unit screen keeps the tab bar beside it on the mobile web and in the native app', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 364, height: 759 } })).newPage()
  await openBuilder(page, 'Space Marines', 'Gladius Task Force')
  await addUnit(page, 'Intercessor Squad')
  await page.getByRole('dialog', { name: 'Add units' }).getByRole('button', { name: 'Close' }).click()
  const unit = page.locator('[data-unit="Intercessor Squad"]').getByRole('button', { name: 'Intercessor Squad', exact: true })
  await unit.click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  const sections = page.getByRole('navigation', { name: 'Application sections' })
  const expectBesideTabs = async () => {
    await expect(loadout).toBeVisible()
    // A screen inside the roster tab, not a sheet over the application.
    await expect(loadout).not.toHaveAttribute('aria-modal', 'true')
    expect(await loadout.evaluate((pane) => Math.round(pane.getBoundingClientRect().bottom))).toBe(
      await sections.evaluate((tabs) => Math.round(tabs.getBoundingClientRect().top)),
    )
    expect(await sections.evaluate((tabs) => (tabs as HTMLElement).inert)).toBe(false)
  }
  await expectBesideTabs()
  await expect(loadout.getByRole('heading', { name: 'Attachments' })).toBeVisible()
  const rosterUrl = page.url().replace(/#.*$/, '')
  await sections.getByRole('link', { name: 'More' }).click()
  await expect(page).toHaveURL('/more')

  await page.addInitScript({ content: NATIVE_SHELL_SCRIPT })
  await page.goto(rosterUrl)
  const picker = page.getByRole('dialog', { name: 'Add units' })
  if (await picker.isVisible()) await picker.getByRole('button', { name: 'Close' }).click()
  await expectNoPageOverflow(page)
  const roster = page.locator('[data-slot="roster-units"]')
  await expectNoHorizontalOverflow(roster)
  await expectVerticalPanOnly(roster)
  await unit.click()
  await expectBesideTabs()
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
  const viewport = loadout.locator('[data-slot="scroll-area-viewport"]')
  await expectNoHorizontalOverflow(viewport)
  await expectVerticalPanOnly(viewport)
  await expectNoHorizontalOverflow(loadout.locator('[data-slot="unit-profile"]'))

  await sections.getByRole('link', { name: 'More' }).click()
  await expect(page).toHaveURL('/more')
})

test('the roster tab comes back to the unit it was left on, even after another unit moved', { tag: '@catalogue' }, async ({ browser }) => {
  const context = await browser.newContext({ viewport: PHONE })
  await context.addInitScript({
    content: NATIVE_SHELL_SCRIPT,
  })
  const page = await context.newPage()
  await openBuilder(page)
  await addUnit(page, 'Immortals')
  await addUnit(page, 'Lychguard')
  await page.getByRole('dialog', { name: 'Add units' }).getByRole('button', { name: 'Close' }).click()
  const rosterUrl = page.url()
  const sections = page.getByRole('navigation', { name: 'Application sections' })
  const loadout = page.locator('aside[aria-label="Loadout"]')

  // A unit that moved while the roster was open does not eject the roster tab.
  await page.locator('[data-unit="Immortals"]').getByLabel('Unit actions for Immortals').click()
  await waitForRosterSave(page, () => page.getByRole('menuitem', { name: 'Delete unit' }).click())
  await page.locator('[data-unit="Lychguard"]').getByRole('button', { name: 'Lychguard', exact: true }).click()
  await expect(loadout).toBeVisible()
  await sections.getByRole('link', { name: 'Battles' }).click()
  await expect(page).toHaveURL('/battles')
  await sections.getByRole('link', { name: 'Rosters' }).click()
  await expect(page).toHaveURL((url) => url.pathname === new URL(rosterUrl).pathname)
  // The tab tap puts up a frozen copy of the roster, whose rows the CSS locator also matches, until the live one paints.
  await expect(page.locator('[data-frozen-screen]')).toHaveCount(0)
  await expect(page.locator('[data-unit="Lychguard"]')).toBeVisible()

  await page.goto(rosterUrl)
  await page.locator('[data-unit="Lychguard"]').getByRole('button', { name: 'Lychguard', exact: true }).click()
  await expect(loadout).toBeVisible()
  await expect(page).toHaveURL(`${rosterUrl}#roster-pane`)
  await sections.getByRole('link', { name: 'Battles' }).click()
  await expect(page).toHaveURL('/battles')

  // The tab mounts straight onto the open pane, with nothing of the roster's behind it.
  await sections.getByRole('link', { name: 'Rosters' }).click()
  await expect(page).toHaveURL(`${rosterUrl}#roster-pane`)
  await expect(loadout).toBeVisible()

  // The tablet draws the same unit beside the roster, so the pane entry is replaced
  // where it stands rather than stepped back over and out of the tab.
  await sections.getByRole('link', { name: 'Battles' }).click()
  await expect(page).toHaveURL('/battles')
  await page.setViewportSize({ width: 1194, height: 834 })
  await sections.getByRole('link', { name: 'Rosters' }).click()
  await expect(page).toHaveURL(rosterUrl)
  await expect(loadout).toBeVisible()
  await expect(loadout).not.toHaveCSS('position', 'fixed')
})

test(
  'the app returns from a full datasheet to the unit Forward reopened after an earlier unit was deleted',
  { tag: '@catalogue' },
  async ({ browser }) => {
    const context = await browser.newContext({ viewport: PHONE })
    await context.addInitScript({ content: NATIVE_SHELL_SCRIPT })
    const page = await context.newPage()
    await openBuilder(page)
    await addUnit(page, 'Immortals')
    await addUnit(page, 'Lychguard')
    await addUnit(page, 'Necron Warriors')
    const rosterPath = new URL(page.url()).pathname
    // Opened from the Rosters list, as a player would, so the tab can step back to the roster past the list's entry.
    await page.goto('/rosters')
    await followLink(page.locator(`a[href="${rosterPath}"]`), rosterPath)
    await closePicker(page)
    const rosterUrl = page.url()
    const sections = page.getByRole('navigation', { name: 'Application sections' })
    // Role queries skip a frozen copy of a screen, which is hidden from assistive technology, so each finds the live page.
    const loadout = page.getByRole('complementary', { name: 'Loadout' })
    const loadoutOf = (name: string) => loadout.getByRole('heading', { name, exact: true })

    await page.locator('[data-unit="Lychguard"]').getByRole('button', { name: 'Lychguard', exact: true }).click()
    await expect(loadoutOf('Lychguard')).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(rosterUrl)
    await expect(loadout).toBeHidden()

    // The loadout entry Forward returns to was written while Lychguard was the second unit.
    // Deleted at a desktop's width, as a menu on a phone takes the history entry Forward would return to.
    await page.setViewportSize({ width: 1280, height: PHONE.height })
    await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Unit actions for Immortals' }).click()
    await waitForRosterSave(page, () => page.getByRole('menuitem', { name: 'Delete unit' }).click())
    await expect(page.locator('[data-unit="Immortals"]')).toHaveCount(0)
    await page.setViewportSize(PHONE)
    await page.goForward()
    await expect(page).toHaveURL(`${rosterUrl}#roster-pane`)
    await expect(loadoutOf('Lychguard')).toBeVisible()

    await page.getByRole('link', { name: 'Open full datasheet', exact: true }).click()
    await expect(page).toHaveURL((url) => url.pathname.includes('/datasheets/'))
    await expect(page.getByRole('heading', { level: 1, name: 'Lychguard' })).toBeVisible()

    // From the tap on, records a push of the Rosters list and any of its rows drawn, a frozen copy's included.
    await page.evaluate(() => {
      const seen = new Set<string>()
      Object.assign(window, { rostersList: seen })
      const push = history.pushState.bind(history)
      history.pushState = (...args: Parameters<History['pushState']>) => {
        if (args[2] && new URL(args[2], location.href).pathname === '/rosters') seen.add('pushed')
        push(...args)
      }
      new MutationObserver(() => {
        if (document.querySelector('[data-roster]')) seen.add('drawn')
      }).observe(document.body, { childList: true, subtree: true })
    })
    await sections.getByRole('link', { name: 'Rosters' }).click()
    await expect(page).toHaveURL(`${rosterUrl}#roster-pane`)
    await expect(loadoutOf('Lychguard')).toBeVisible()
    await expect(page.locator('[data-frozen-screen]')).toHaveCount(0)
    expect(await page.evaluate(() => [...(window as unknown as { rostersList: Set<string> }).rostersList])).toEqual([])

    await page.goBack()
    await expect(page).toHaveURL(rosterUrl)
    await expect(page.locator('[data-unit="Lychguard"]').getByRole('button', { name: 'Lychguard', exact: true })).toBeVisible()

    await context.close()
  },
)

test('native roster details use pane history without adding a route back action', { tag: '@catalogue' }, async ({ page }) => {
  await openBuilder(page)
  await add(page, 'Immortals')
  await add(page, 'Lychguard')
  await page.setViewportSize(PHONE)
  await page.evaluate(() => {
    document.documentElement.dataset.nativeApp = 'true'
  })
  const rosterUrl = page.url()
  const unit = page.locator('[data-unit="Lychguard"]')
  const unitButton = unit.getByRole('button', { name: 'Lychguard', exact: true })
  const sections = page.getByRole('navigation', { name: 'Application sections' })
  await expect(page.getByRole('banner', { name: 'Application' })).toHaveCount(0)
  await expect(sections).toBeVisible()
  await expect(sections.getByRole('link', { name: 'Rosters' })).toHaveAttribute('aria-current', 'page')

  await unitButton.click()
  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(loadout).toBeVisible()
  const back = loadout.getByRole('button', { name: 'Back to roster' })
  await expect(back).toBeFocused()
  const backBox = await back.boundingBox()
  expect(backBox?.x).toBe(0)
  expect(backBox?.width).toBeGreaterThanOrEqual(44)
  expect(backBox?.height).toBeGreaterThanOrEqual(44)
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => document.activeElement?.closest('aside[aria-label="Loadout"], [data-native-app-tabs]') !== null)).toBe(
    true,
  )
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)

  await page.goBack()
  await expect(page).toHaveURL(rosterUrl)
  await expect(loadout).toBeHidden()
  await expect(unit).toBeVisible()
  await expect(unitButton).toBeFocused()
  await expect(page.getByRole('button', { name: 'Back to rosters' })).toHaveCount(0)
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(page.locator('[data-slot="roster-units"]'))

  await page.goForward()
  await expect(loadout).toBeVisible()
  await back.click()
  await expect(page).toHaveURL(rosterUrl)
  await expect(loadout).toBeHidden()

  // At a desktop's width, as a menu on a phone takes the history entry Forward would return to.
  await page.setViewportSize({ width: 1280, height: PHONE.height })
  await unit.getByRole('button', { name: 'Unit actions for Lychguard' }).click()
  await page.getByRole('menuitem', { name: 'Delete unit' }).click()
  await expect(unit).toBeHidden()
  const immortals = page.locator('[data-unit="Immortals"]')
  await immortals.getByRole('button', { name: 'Unit actions for Immortals' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate unit' }).click()
  await page.setViewportSize(PHONE)
  await page.goForward()
  await expect(page).toHaveURL(rosterUrl)
  await expect(loadout).toBeHidden()
  await page.goBack()
  await expect(page).not.toHaveURL(rosterUrl)
})

test('a mid-width picker hands off to the inline loadout, and portrait tablets keep roster details as a full-screen view', async ({
  page,
}) => {
  await openBuilder(page)
  await add(page, 'Immortals')
  await add(page, 'Lychguard')
  await page.setViewportSize({ width: 1100, height: 800 })
  const loadout = page.locator('aside[aria-label="Loadout"]')
  const pickerUrl = page.url()
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(loadout).toHaveCSS('position', 'static')
  await page.getByRole('button', { name: 'Add units', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Add units' })
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: 'Loadout' }).click()
  await expect(picker).toBeHidden()
  await expect(loadout).toHaveCSS('position', 'static')
  await expect(page).toHaveURL(pickerUrl)

  const immortalsButton = page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true })
  const lychguardButton = page.locator('[data-unit="Lychguard"]').getByRole('button', { name: 'Lychguard', exact: true })
  await immortalsButton.click()
  await lychguardButton.click()
  await expect(lychguardButton).toBeFocused()
  const rosterUrl = page.url()
  await page.setViewportSize({ width: 820, height: 1180 })

  const sections = page.getByRole('navigation', { name: 'Application sections' })
  await expect(loadout).toHaveCSS('position', 'fixed')
  await expect(loadout).not.toHaveAttribute('aria-modal', 'true')
  await expect(sections).toBeVisible()
  expect(await sections.evaluate((tabs) => (tabs as HTMLElement).inert)).toBe(false)
  expect(await loadout.evaluate((pane) => Math.round(pane.getBoundingClientRect().bottom))).toBe(
    await sections.evaluate((tabs) => Math.round(tabs.getBoundingClientRect().top)),
  )
  await page.setViewportSize({ width: 860, height: 1180 })
  await expect(loadout).toHaveCSS('position', 'static')
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
  await expect(lychguardButton).toBeFocused()
  await expect(page).toHaveURL(rosterUrl)
})

test('datasheet metadata is searchable in the picker and global search', async ({ page }) => {
  await openBuilder(page)
  await expect(page.getByRole('button', { name: 'Add Immortals', exact: true })).toBeVisible()
  const pickerSearchRequests: string[] = []
  page.on('request', (request) => {
    const url = decodeURIComponent(request.url())
    if (url.includes('/_serverFn/') && url.includes('"catalogueId"') && url.includes('"query"') && url.includes('cryptek')) {
      pickerSearchRequests.push(url)
    }
  })
  await page.getByLabel('Add a unit').fill('cryptek')

  await expect(page.locator('[data-picker-unit="Technomancer"]')).toContainText('Matches CRYPTEK keyword')
  await expect(page.locator('[data-picker-unit="Cryptothralls"]')).toContainText('Matches Cryptek Retinue ability')
  await expect(page.locator('[data-picker-unit="Necron Warriors"]')).toHaveCount(0)
  await page.getByLabel('Add a unit').fill('cryptek staff')
  await expect(page.locator('[data-picker-unit="Technomancer"]')).toContainText('Matches CRYPTEK keyword · Staff of light weapon')
  expect(pickerSearchRequests).toHaveLength(0)

  await page.getByRole('button', { name: 'Search Praetorium' }).click()
  await page.getByRole('combobox').fill('cryptek')
  await expect(page.getByRole('option', { name: 'Chronomancer Necrons Matches CRYPTEK keyword' })).toBeVisible()
  await page.getByRole('combobox').fill('cryptek staff')
  await expect(page.getByRole('option', { name: 'Technomancer Necrons Matches CRYPTEK keyword · Staff of light weapon' })).toBeVisible()
  await page.getByRole('combobox').fill('destroyer cult')
  await expect(page.getByRole('option', { name: 'Hexmark Destroyer Necrons Matches DESTROYER CULT keyword' })).toBeVisible()
  await expect(page.getByRole('option', { name: /Hexmark Destroyer Necrons/ })).not.toContainText('**')

  await page.keyboard.press('Escape')
  await page.setViewportSize(PHONE)
  await page.reload()
  await page.getByRole('button', { name: 'Add units', exact: true }).click()
  await page.getByLabel('Add a unit').fill('cryptek')
  await expect(page.locator('[data-picker-unit="Technomancer"]')).toContainText('Matches CRYPTEK keyword')
  await expect
    .poll(() => page.locator('[data-slot="drawer-popup"]').evaluate((element) => getComputedStyle(element).transform))
    .toBe('matrix(1, 0, 0, 1, 0, 0)')
})

test('the roster workspace preserves picker and read-only state', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page)

  await page.getByLabel('Add a unit').fill('Immortals')
  await page.getByRole('button', { name: 'Points fit', exact: true }).click()
  await page.setViewportSize({ width: 1100, height: 800 })
  await expect(page.getByLabel('Add a unit')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add units', exact: true }).click()
  await expect(page.getByLabel('Add a unit')).toHaveValue('Immortals')
  await expect(page.getByRole('button', { name: 'Points fit', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('dialog', { name: 'Add units' }).getByRole('button', { name: 'Close' }).click()

  await page.setViewportSize({ width: 1600, height: 900 })
  await expect(page.getByLabel('Add a unit')).toHaveValue('Immortals')
  await expect(page.getByRole('button', { name: 'Points fit', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await page.reload()
  await waitForRosterSave(page, () => page.getByRole('button', { name: 'Add Immortals', exact: true }).first().click())

  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Read', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // The owner keeps the picker while reading the roster without its card or loadout controls.
  await expect(page.getByLabel('Add a unit')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Immortals', exact: true }).first()).toBeVisible()
  await page
    .getByRole('button', { name: /Unit actions for Immortals/ })
    .first()
    .click()
  await expect(page.getByRole('menuitem', { name: 'Something wrong?' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Delete unit' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(page.getByRole('button', { name: /More models in Immortals/ })).toHaveCount(0)
  // What the datasheet says about the unit is a fact about it, not an edit.
  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(loadout.getByRole('heading', { name: 'Attachments' })).toBeVisible()

  await page.setViewportSize(PHONE)
  await loadout.getByRole('button', { name: 'Back to roster' }).click()
  await expect(page.getByRole('button', { name: 'Add units', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add units', exact: true }).click()
  const compactPicker = page.getByRole('dialog', { name: 'Add units' })
  await expect(compactPicker.getByLabel('Add a unit')).toBeVisible()
  await expect
    .poll(() => page.locator('[data-slot="drawer-popup"]').evaluate((element) => getComputedStyle(element).transform))
    .toBe('matrix(1, 0, 0, 1, 0, 0)')
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(compactPicker)
  await compactPicker.getByRole('button', { name: 'Close' }).click()

  await page.setViewportSize({ width: 1600, height: 900 })
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  // Read shows the model count without its stepper; the pencil beside it opens Edit on the same unit, at the stepper.
  await loadout.getByRole('button', { name: 'Change how many models Immortals fields', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Roster mode' }).getByRole('button', { name: 'Edit', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByLabel('Immortals models', { exact: true })).toBeFocused()
  await expect(page.getByLabel('Add a unit')).toBeVisible()
  await expect(page.getByRole('button', { name: /Unit actions for Immortals/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /More models in Immortals/ })).toBeVisible()

  // The pencil on the Loadout heading opens Edit at the first wargear choice; the Immortals choose between weapon cards.
  await page.getByRole('group', { name: 'Roster mode' }).getByRole('button', { name: 'Read', exact: true }).click()
  await loadout.getByRole('button', { name: 'Choose Immortals wargear', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Roster mode' }).getByRole('button', { name: 'Edit', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(loadout.locator('[data-onboarding="roster-loadout"] li[role="button"]:focus')).toHaveCount(1)
})

test('the compact roster offers card actions for every unit in an attachment', async ({ page }) => {
  await openBuilder(page)
  await addUnit(page, 'Immortals')
  await addUnit(page, 'Overlord')
  await waitForRosterSave(page, () => attach(page, 'Overlord', 'Immortals'))
  await page.setViewportSize(PHONE)
  await page.getByRole('button', { name: 'Display', exact: true }).click()
  const listLayout = page.getByRole('menuitemcheckbox', { name: 'Show as list' })
  await expect(listLayout).toHaveAttribute('aria-checked', 'false')
  await listLayout.click()
  await page.reload()

  const row = page.locator('[data-roster-row="Immortals"]')
  await expect(row.getByRole('button', { name: /Overlord$/ })).toBeVisible()
  const item = (name: string) => page.getByRole('menuitem', { name, exact: true })
  await row.click({ button: 'right' })
  await expect(item('Overlord')).toBeVisible()
  await page.keyboard.press('Escape')
  await row.getByRole('button', { name: 'Unit actions for Immortals' }).click()
  await expect(item('Save attached unit')).toBeVisible()
  // The menu names the units, and each opens its own actions.
  await expect(item('Duplicate unit')).toHaveCount(0)
  await item('Immortals').click()
  await expect(item('Duplicate unit')).toBeVisible()
  await expect(item('Detach from unit')).toHaveCount(0)
  // They open over the other names on a phone, and Escape closes only them.
  await page.keyboard.press('Escape')
  await expect(item('Duplicate unit')).toHaveCount(0)
  await item('Overlord').click()
  await expect(item('Detach from unit')).toBeVisible()
  await waitForRosterSave(page, () => item('Delete unit').click())
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.reload()
  await expect(row).toBeVisible()
  await expect(page.locator('[data-roster-row]').getByRole('button', { name: /Overlord$/ })).toHaveCount(0)
})

test('the compact roster attaches a unit from its menu, on a phone and on a wide screen', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('praetorium.roster-layout', 'list'))
  await openBuilder(page)
  await addUnit(page, 'Immortals')
  await addUnit(page, 'Overlord')
  const immortals = page.locator('[data-roster-row="Immortals"]')
  const attached = immortals.getByRole('button', { name: /Overlord$/ })

  await page.locator('[data-roster-row="Overlord"]').getByRole('button', { name: 'Unit actions for Overlord' }).click()
  await page.getByRole('menuitem', { name: 'Attach to unit', exact: true }).click()
  await waitForRosterSave(page, () =>
    page.getByRole('group', { name: 'In this roster' }).getByRole('menuitem', { name: 'Immortals', exact: true }).click(),
  )
  await expect(attached).toBeVisible()
  await immortals.getByRole('button', { name: 'Unit actions for Immortals' }).click()
  await page.getByRole('menuitem', { name: 'Overlord', exact: true }).click()
  await waitForRosterSave(page, () => page.getByRole('menuitem', { name: 'Detach from unit', exact: true }).click())
  await expect(attached).toHaveCount(0)

  await page.setViewportSize(PHONE)
  await immortals.getByRole('button', { name: 'Unit actions for Immortals' }).click()
  await page.getByRole('menuitem', { name: 'Attach unit', exact: true }).click()
  await waitForRosterSave(page, () =>
    page.getByRole('group', { name: 'In this roster' }).getByRole('menuitem', { name: 'Overlord', exact: true }).click(),
  )
  await expect(attached).toBeVisible()
  // The choice closes the unit's menu under it too.
  await expect(page.getByRole('menu')).toHaveCount(0)
})

test('adding or deleting a unit keeps the rest of the roster visible while pricing catches up', async ({ page }) => {
  await openBuilder(page)
  await add(page, 'Immortals')
  const immortals = page.locator('[data-unit="Immortals"]')
  await expect(immortals).toBeVisible()

  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'POST') await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue()
  })
  await add(page, 'Overlord')
  await expect(immortals).toBeVisible({ timeout: 250 })
  await expect(page.locator('[data-unit]')).toHaveCount(1, { timeout: 250 })
  await expect(page.locator('[data-unit="Overlord"]')).toBeVisible()
  await add(page, 'Necron Warriors')
  await expect(page.locator('[data-unit]')).toHaveCount(3)

  await page.locator('[data-unit="Overlord"]').getByLabel('Unit actions for Overlord').click()
  await page.getByRole('menuitem', { name: 'Delete unit' }).click()

  // The two that are left stay on screen: the roster is drawn from the price, and the
  // price is a round trip behind, so discarding it emptied the list in front of you.
  await expect(page.getByText('Pick a unit to start building.')).toBeHidden({ timeout: 250 })
  await expect(page.locator('[data-unit]')).toHaveCount(2, { timeout: 250 })
  await expect(page.locator('[data-unit="Immortals"]')).toBeVisible()
  await expect(page.locator('[data-unit="Necron Warriors"]')).toBeVisible()
})

test('collection changes do not reorder roster and reference rows', async ({ page }) => {
  await openBuilder(page)
  await addUnit(page, 'Necron Warriors')
  await addUnit(page, 'Immortals')

  const rosterUrl = page.url()
  await page.goto('/collection')
  await page.getByRole('combobox', { name: 'Add a datasheet to your collection', exact: true }).click()
  await page.getByPlaceholder('Search datasheets…').fill('Necron Warriors Necrons')
  await page.getByRole('option', { name: /^Necron Warriors, Necrons/ }).click()
  await expect(page.locator('[data-unit="Necron Warriors"]')).toBeVisible()
  await expectWorkSynced(page)
  await page.goto(rosterUrl)

  await expect(page.locator('[data-unit]').first()).toHaveAttribute('data-unit', 'Immortals')
  await page.goto('/factions/necrons/datasheets')
  const datasheets = page.getByRole('link', { name: /^(Immortals|Necron Warriors)/ })
  await expect(datasheets.first()).toHaveAccessibleName(/^Immortals/)
})

test('favourite detachments and datasheets rise to the top without joining the collection', async ({ page }) => {
  await signUp(page, 'Richard')
  await page.goto('/rosters/new')
  await buildFaction(page, 'Necrons')
  const dialog = await openSetupPart(page, 'Detachments')
  const favourite = dialog.getByRole('button', { name: 'Add Cursed Legion to favourite detachments' })
  const favourited = page.waitForResponse((response) => response.ok() && response.request().method() === 'POST')
  await favourite.click()
  await favourited
  const kept = dialog.getByRole('button', { name: 'Remove Cursed Legion from favourite detachments' })
  await expect(kept).toBeVisible()
  await expect(dialog.getByRole('button', { name: /^Select (Cursed Legion|Awakened Dynasty)$/ }).first()).toHaveAccessibleName(
    'Select Cursed Legion',
  )
  await page.goto('/factions/necrons')
  await expect(page.getByRole('link', { name: /^(Cursed Legion|Awakened Dynasty)/ }).first()).toHaveAccessibleName(/^Cursed Legion/)

  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty' })
  await page.getByLabel('Add a unit').fill('')
  const pickerRows = page.getByRole('button', { name: /^Add (Immortals|Necron Warriors)$/ })
  const favouritesFilter = page.getByRole('button', { name: 'Favourites', exact: true })
  await expect(pickerRows.first()).toHaveAccessibleName('Add Immortals')
  await expect(favouritesFilter).toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('button', { name: 'Add Necron Warriors to favourite datasheets', exact: true }).click()
  await expect(pickerRows.first()).toHaveAccessibleName('Add Necron Warriors')
  // The chip becomes a different element once it is available, and its tooltip has to follow it.
  await favouritesFilter.hover()
  await expect(page.getByRole('tooltip')).toHaveText('Show only your favourite datasheets')
  await favouritesFilter.click()
  await expect(pickerRows).toHaveCount(1)
  await favouritesFilter.click()
  await page.goto('/factions/necrons/datasheets')
  await expect(page.getByRole('link', { name: /^(Immortals|Necron Warriors)/ }).first()).toHaveAccessibleName(/^Necron Warriors/)
  await page.goto('/collection')
  await expect(page.getByRole('heading', { name: 'Your shelf is empty', exact: true })).toBeVisible()
})

test('contained faction datasheet rows stay accessible and resize without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 774 })
  await page.goto('/factions/space-marines/datasheets')
  const rows = page.locator('[data-datasheet]')
  const offscreenName = 'Sternguard Veteran Squad'
  const offscreenRow = page.locator(`[data-datasheet="${offscreenName}"]`)
  await expect(offscreenRow).toHaveCount(1)
  expect(await offscreenRow.evaluate((row) => row.getBoundingClientRect().top)).toBeGreaterThan(
    await page.evaluate(() => window.innerHeight),
  )
  const session = await page.context().newCDPSession(page)
  const tree = await session.send('Accessibility.getFullAXTree')
  expect(
    tree.nodes.some(
      (node) => node.role?.value === 'link' && node.name?.value.toLocaleLowerCase().startsWith(offscreenName.toLocaleLowerCase()),
    ),
  ).toBe(true)
  await rows.last().scrollIntoViewIfNeeded()

  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await expect(rows.last()).toBeVisible()
})

test('King of the Colosseum keeps one detachment and its caps, a waived restriction cannot widen the phone roster, and a three-point detachment offers either disposition', async ({
  page,
}) => {
  await signUp(page, 'Richard')
  await page.goto('/rosters/new')
  await pressBattleSize(page, /^King of the Colosseum/)
  await buildFaction(page, 'Necrons')
  const dialog = await openSetupPart(page, 'Detachments')

  const awakened = dialog.getByRole('button', { name: 'Select Awakened Dynasty' })
  const cryptek = dialog.getByRole('button', { name: 'Select Cryptek Conclave' })
  await awakened.click()
  await cryptek.click()

  await expect(dialog.getByRole('button', { name: 'Select Awakened Dynasty', pressed: false })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Select Cryptek Conclave', pressed: true })).toBeVisible()

  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('King of the Colosseum', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'King of the Colosseum' })).toHaveCount(0)
  for (const excluded of ['Imotekh the Stormlord', 'Monolith']) {
    await page.getByLabel('Add a unit').fill(excluded)
    await expect(page.getByRole('button', { name: `Add ${excluded}`, exact: true })).toHaveCount(0)
  }
  await page.getByLabel('Add a unit').fill('Chronomancer')
  const addChronomancer = page.getByRole('button', { name: 'Add Chronomancer', exact: true })
  await addChronomancer.click()
  await expect(page.getByText('1/1 in roster')).toBeVisible()
  await expect(addChronomancer).toBeDisabled()
  await page.getByLabel('Add a unit').fill('Immortals')
  const addImmortals = page.getByRole('button', { name: 'Add Immortals', exact: true })
  await addImmortals.click()
  await expect(page.getByText('1/2 in roster')).toBeVisible()
  await expect(addImmortals).toBeEnabled()
  await addImmortals.click()
  await expect(page.getByText('2/2 in roster')).toBeVisible()
  await expect(addImmortals).toBeDisabled()

  /*
   * A waived restriction is waived wherever the list is read, including on the next
   * document request. Switching Epic Heroes off puts Imotekh back in the book, and the
   * reloaded page does not report the unit the list now allows — the saved roster is
   * priced through a different path from the editing one, and that path forgot the
   * waivers once.
   */
  await page.getByRole('button', { name: 'Format restrictions' }).click()
  await waitForRosterSave(page, () => page.getByRole('menuitemcheckbox', { name: /No Epic Heroes/ }).click())
  await page.keyboard.press('Escape')
  await page.getByLabel('Add a unit').fill('Imotekh the Stormlord')
  const addImotekh = page.getByRole('button', { name: 'Add Imotekh the Stormlord', exact: true })
  await expect(addImotekh).toBeVisible()
  await waitForRosterSave(page, () => addImotekh.click())
  await page.reload()
  await expect(page.locator('[data-unit="Imotekh the Stormlord"]')).toBeVisible()
  await expect(page.getByText('does not allow Epic Heroes')).toHaveCount(0)
  await expect(page.getByText(/switched off: No Epic Heroes$/)).toBeVisible()
  await page.getByRole('button', { name: 'Format restrictions' }).click()
  await waitForRosterSave(page, () => page.getByRole('menuitemcheckbox', { name: /Toughness cap/ }).click())
  await page.keyboard.press('Escape')
  await expect(page.getByText(/2 format restrictions switched off: .*Toughness cap/)).toBeVisible()

  await page.setViewportSize(PHONE)
  await page.getByRole('button', { name: 'Add units', exact: true }).click()
  const mobilePicker = page.getByRole('dialog', { name: 'Add units' })
  await expect(mobilePicker.getByText('2/2 in roster')).toBeVisible()
  await mobilePicker.getByRole('button', { name: 'Close' }).click()

  // A waived format restriction cannot widen the mobile roster.
  const imotekh = page.locator('[data-unit="Imotekh the Stormlord"]')
  await expect(imotekh).toBeVisible()
  await expectNoPageOverflow(page)
  await page.evaluate(() => window.scrollTo({ left: 100, behavior: 'instant' }))
  expect(await page.evaluate(() => window.scrollX)).toBe(0)
  await imotekh.getByRole('button', { name: 'Imotekh the Stormlord', exact: true }).click()
  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(loadout.getByText('Ranged', { exact: true }).first()).toBeVisible()
  await expectNoPageOverflow(page)
  await expectInsideHorizontalBounds(loadout, loadout.locator('[data-slot="unit-profile"] > div:first-child > div'))
  await expectInsideHorizontalBounds(loadout, loadout.locator('[data-slot="datasheet-content"] [class*="grid-cols-6"] > div'))
  await loadout.getByRole('button', { name: 'Back to roster' }).click()
  await expectNoPageOverflow(page)
  await page.setViewportSize({ width: 1440, height: 900 })

  // A three-point detachment at Strike Force lets the player choose either disposition.
  await startRoster(page)
  const choices = await openSetupPart(page, 'Force disposition')
  await expect(choices.locator('button[aria-pressed]')).toHaveText(['Priority Assets', 'Take and Hold'])
  await page.keyboard.press('Escape')
  await waitForRosterSave(page, () => pressDisposition(page, 'Priority Assets'))
  const chosen = (name: string) => page.getByRole('button', { name: `Force disposition: ${name}`, exact: true })
  await expect(chosen('Priority Assets')).toBeVisible()
  await page.reload()
  await expect(chosen('Priority Assets')).toBeVisible()
  await waitForRosterSave(page, () => pressDisposition(page, 'Take and Hold'))
  await page.reload()
  await expect(chosen('Take and Hold')).toBeVisible()
})

test('the rail folds automatically on a roster, not on the page that starts one, until a choice that differs is made', async ({ page }) => {
  const html = page.locator('html')
  await page.goto('/rosters/new')
  await expect(page.getByRole('heading', { name: 'New roster', exact: true })).toBeVisible()
  await expect(html).not.toHaveAttribute('data-rail')
  await openBuilder(page)
  const rail = page.locator('aside[data-web-app-chrome]')
  const toggle = (name: 'Expand' | 'Collapse') => rail.getByRole('button', { name: `${name} navigation`, exact: true }).click()
  const factions = () => rail.getByRole('link', { name: 'Factions', exact: true }).click()
  await expect(html).toHaveAttribute('data-rail', 'collapsed')

  // Opened in the workspace, it stays open through a reload; folded again, it is automatic and opens elsewhere.
  await toggle('Expand')
  await page.reload()
  await expect(html).not.toHaveAttribute('data-rail')
  await toggle('Collapse')
  await factions()
  await expect(html).not.toHaveAttribute('data-rail')

  // Folded where it would be open, it stays folded leaving the workspace too.
  await toggle('Collapse')
  await page.goBack()
  await expect(html).toHaveAttribute('data-rail', 'collapsed')
  await factions()
  await expect(html).toHaveAttribute('data-rail', 'collapsed')
})
