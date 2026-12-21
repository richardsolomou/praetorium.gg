import { expect, test } from './test'
import { retryUntilVisible, scrollSearchResultIntoView, nextFrames, spelled } from './account'
import { screenshot } from './screenshots'

test('global search retains page shortcuts before a query is entered', async ({ page }) => {
  await page.goto('/search')
  await retryUntilVisible(page.getByRole('combobox'), () =>
    page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
  )
  await expect(page.getByRole('option', { name: /^Home / })).toBeVisible()
  await page.getByRole('combobox').press('Enter')
  await expect(page).toHaveURL('/')
})

test('global search closes when the page changes without a pick', async ({ page }) => {
  const openSearch = () =>
    retryUntilVisible(page.getByRole('combobox'), () =>
      page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
    )
  await page.goto('/docs')
  await openSearch()
  // Holding the server's answers keeps Factions loading, the case where the router has not yet resolved the new page.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/_serverFn/**', async (route) => {
    await held
    await route.continue().catch(() => {})
  })
  await page.getByRole('option', { name: /^Factions / }).click()
  await expect(page).toHaveURL('/factions')
  await expect(page.getByRole('combobox')).toBeHidden()
  // The back button stands in for any link outside the dialog, such as an onboarding step's.
  await openSearch()
  // A CSS locator, since the open dialog hides the page from role queries; Docs still showing means Factions is loading.
  await expect(page.locator('h1').first()).toHaveText('Docs')
  await page.goBack()
  await expect(page).toHaveURL('/docs')
  await expect(page.getByRole('combobox')).toBeHidden()
  release()
})

test(`browser unit search opens datasheets and preserves the query`, async ({ page, request }) => {
  const response = await request.get('/search?q=Immortals')
  expect(await response.text()).toMatch(/href="[^"]*\/datasheets\/immortals"/)
  await page.goto('/search?q=Immortals')
  const search = page.getByRole('searchbox', { name: 'Search Praetorium', exact: true })
  await expect(search).toHaveValue('Immortals')
  const result = page
    .getByRole('main')
    .getByRole('link', { name: /Immortals/ })
    .first()
  await expect(result).toBeVisible()
  await screenshot(page, 'search-page.png', { fullPage: true })
  await result.click()
  await expect(page.getByRole('heading', { name: 'Immortals', exact: true })).toBeVisible()
  await page.goBack()
  await expect(search).toHaveValue('Immortals')
  await page.reload()
  await expect(result).toBeVisible()
  await expect(async () => {
    await search.fill('')
    await search.fill('Overlord')
    await expect(page).toHaveURL(/\/search\?q=Overlord$/, { timeout: 1_000 })
  }).toPass()
  await expect(page).toHaveURL(/\/search\?q=Overlord$/)
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: /Overlord/ })
      .first(),
  ).toBeVisible()
  await page.reload()
  await expect(search).toHaveValue('Overlord')
  await search.fill('zzzzzzzzzzzzzz')
  await expect(page.getByRole('heading', { name: 'No results found' })).toBeVisible()
  await search.fill('')
  await expect(page.getByText('Enter at least two characters to search.')).toBeVisible()
})

test('browser search decodes unit names and offers typo matches', async ({ page }) => {
  await page.goto(`/search?q=${encodeURIComponent("C'tan Shard of the Nightbringer")}`)
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: spelled("C'tan Shard of the Nightbringer") })
      .first(),
  ).toBeVisible()
  await page.goto('/search?q=Immortls')
  await expect(page.getByRole('heading', { name: 'Close matches' })).toBeVisible()
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: /Immortals/ })
      .first(),
  ).toBeVisible()
  const search = page.getByRole('searchbox', { name: 'Search Praetorium', exact: true })
  await search.fill('')
  await search.pressSequentially("C'tan Shard of the Nightbringer", { delay: 30 })
  await expect(search).toHaveValue("C'tan Shard of the Nightbringer")
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: spelled("C'tan Shard of the Nightbringer") })
      .first(),
  ).toBeVisible()
})

test('the search page shows the same results as global autocomplete', async ({ page }) => {
  await page.goto('/search?q=Necrons')
  await expect(page.getByRole('heading', { name: 'Factions', exact: true })).toBeVisible()
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: /^Necrons/ })
      .first(),
  ).toBeVisible()
  await retryUntilVisible(page.getByRole('combobox'), () =>
    page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
  )
  await page.getByRole('combobox').fill('Necrons')
  await expect(page.getByRole('option').first()).toBeVisible()
  await expect(
    page
      .getByRole('option')
      .filter({ has: page.locator('[data-faction-mark]') })
      .first(),
  ).toBeVisible()
  const options = page.getByRole('option')
  await expect(options.first()).toHaveAttribute('aria-setsize', /[5-9]\d|\d{3,}/)
  expect(await options.count()).toBeLessThan(50)
  await page.getByRole('combobox').press('Control+End')
  const lastOption = page.getByRole('option', { selected: true })
  await expect(lastOption).toBeInViewport()
  const lastLabel = await lastOption.textContent()
  await screenshot(page, 'virtual-global-end.png')
  await page.keyboard.press('Escape')
  const scroller = page.getByRole('region', { name: 'Search results' })
  expect(await scroller.getByRole('link').count()).toBeLessThan(50)
  await scroller.evaluate((element) => {
    element.parentElement!.scrollTop = element.parentElement!.scrollHeight
  })
  await expect(scroller.getByRole('link').last()).toHaveText(lastLabel!.trim())
  await screenshot(page, 'virtual-page-end.png')
  await page.getByRole('searchbox', { name: 'Search Praetorium', exact: true }).fill('Awakened Dynasty')
  const detachments = page.getByRole('region', { name: 'Search results' })
  await expect(detachments.locator('[data-faction-mark]').first()).toBeVisible()
  await screenshot(page, 'detachment-page.png')
  await retryUntilVisible(page.getByRole('combobox'), () =>
    page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
  )
  await page.getByRole('combobox').fill('Awakened Dynasty')
  await expect(page.getByRole('option', { name: /Awakened Dynasty/ }).locator('[data-faction-mark]')).toBeVisible()
  await screenshot(page, 'detachment-global.png')
  await page.keyboard.press('Escape')
  await page.getByRole('searchbox', { name: 'Search Praetorium', exact: true }).fill('Factions')
  await expect(page.getByRole('heading', { name: 'Pages', exact: true })).toBeVisible()
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: /Factions/ })
      .first(),
  ).toBeVisible()
})

test(`enhancement and stratagem names open their detachment`, async ({ page }) => {
  await page.goto('/search?q=Superior%20Creation')
  const result = page
    .getByRole('main')
    .getByRole('link', { name: /Auric Champions/ })
    .first()
  await expect(result).toBeVisible()
  await screenshot(page, 'enhancement-search.png')
  await result.click()
  await expect(page.getByRole('heading', { name: 'Auric Champions', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Superior Creation', exact: true })).toBeVisible()
  await retryUntilVisible(page.getByRole('combobox'), () =>
    page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
  )
  await page.getByRole('combobox').fill('Superior Creation')
  await expect(page.getByRole('option', { name: /Auric Champions/ }).first()).toBeVisible()
  await page.getByRole('combobox').press('Enter')
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await expect(page.getByRole('heading', { name: 'Auric Champions', exact: true })).toBeVisible()
  await page.goto('/search?q=Gilded%20Champion')
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: /Auric Champions/ })
      .first(),
  ).toBeVisible()
  await retryUntilVisible(page.getByRole('combobox'), () =>
    page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
  )
  await page.getByRole('combobox').fill('Gilded Champion')
  await expect(page.getByRole('option', { name: /Auric Champions/ }).first()).toBeVisible()
  await screenshot(page, 'stratagem-global.png')
})

// Game Datacards rules text is published only as tokens, so search matches stratagems by name rather than by what they say.
test('stratagem names and weapon traits explain their matches', async ({ page }) => {
  for (const [query, unit, reason] of [
    ['Duty Unto Death', /Auric Champions/, 'Duty Unto Death stratagem'],
    ['Immortals Lethal Hits', /Immortals/, 'Lethal Hits weapon keyword'],
  ] as const) {
    await page.goto(`/search?q=${encodeURIComponent(query)}`)
    const result = page.getByRole('main').getByRole('link', { name: unit }).first()
    await scrollSearchResultIntoView(page, result)
    await expect(result).toContainText(reason)
    await retryUntilVisible(page.getByRole('combobox'), () =>
      page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
    )
    await page.getByRole('combobox').fill(query)
    const option = page.getByRole('option', { name: unit }).first()
    await scrollSearchResultIntoView(page, option)
    await expect(option).toContainText(reason)
  }
})

test('both searches debounce typing for 250 milliseconds and retain prior results', async ({ page }) => {
  await page.goto('/search?q=Superior%20Creation')
  const result = page
    .getByRole('main')
    .getByRole('link', { name: /Auric Champions/ })
    .first()
  await expect(result).toContainText('Superior Creation enhancement')
  await retryUntilVisible(page.getByRole('combobox'), () =>
    page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
  )
  await page.getByRole('combobox').fill('Superior Creation')
  await expect(page.getByRole('option').first()).toContainText('Superior Creation enhancement')
  await page.clock.install()
  await page.getByRole('combobox').fill('Gilded Champion')
  await page.clock.runFor(200)
  await expect(page.getByRole('option').first()).toContainText('Superior Creation enhancement')
  await page.clock.runFor(100)
  await expect(page.getByRole('option').first()).toContainText('Gilded Champion stratagem')
  await page.keyboard.press('Escape')
  await page.getByRole('searchbox', { name: 'Search Praetorium', exact: true }).fill('Gilded Champion')
  await page.clock.runFor(200)
  await expect(result).toContainText('Superior Creation enhancement')
  await page.clock.runFor(100)
  await expect(result).toContainText('Gilded Champion stratagem')
})

test('search remembers opened results on this device until they are removed', async ({ page }) => {
  await page.goto('/search')
  const openSearch = () =>
    retryUntilVisible(page.getByRole('combobox'), () =>
      page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
    )
  const recent = page.getByRole('region', { name: 'Recent' })
  for (const name of ['Immortals', 'Overlord']) {
    await openSearch()
    await page.getByRole('combobox').fill(name)
    await scrollSearchResultIntoView(page, page.getByRole('option', { name: new RegExp(name) }).first())
    await page
      .getByRole('option', { name: new RegExp(name) })
      .first()
      .click()
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  }
  await page.reload()
  await openSearch()
  await expect(recent.getByRole('button', { name: /^(Immortals|Overlord)/ })).toHaveText([/^Overlord/, /^Immortals/])
  await recent.getByRole('button', { name: 'Remove Overlord from recent searches' }).click()
  await expect(recent.getByRole('button', { name: /^(Immortals|Overlord)/ })).toHaveText([/^Immortals/])
  // Removing an entry keeps a keyboard user's place on its neighbour.
  await expect(recent.getByRole('button', { name: /^Immortals/ })).toBeFocused()
  await screenshot(page, 'recent-searches.png')
  await recent.getByRole('button', { name: /^Immortals/ }).click()
  await expect(page.getByRole('heading', { name: 'Immortals', exact: true })).toBeVisible()
  await page.goto('/search')
  await expect(
    page
      .getByRole('main')
      .getByRole('region', { name: 'Recent' })
      .getByRole('link', { name: /^Immortals/ }),
  ).toBeVisible()
  await page.getByRole('main').getByRole('button', { name: 'Clear' }).click()
  await expect(page.getByRole('region', { name: 'Recent' })).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('searchbox', { name: 'Search Praetorium' })).toBeFocused()
})

test.describe('resizing at 390px', () => {
  test.use({ hasTouch: true })
  test('search selection remains usable through resizing at 390px', async ({ page }) => {
    const resizeErrors: string[] = []
    page.on('pageerror', (error) => {
      if (error.message.includes('ResizeObserver')) resizeErrors.push(error.message)
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/search?q=Necrons')
    const results = page.getByRole('region', { name: 'Search results' })
    await expect(results.getByRole('link').first()).toBeVisible()
    for (let cycle = 0; cycle < 3; cycle++) {
      for (const next of [390, 1280, 860, 600, 390, 1440]) {
        await page.setViewportSize({ width: next, height: cycle % 2 ? 500 : 844 })
        await nextFrames(page)
      }
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await retryUntilVisible(page.getByRole('combobox'), () =>
      page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).click(),
    )
    const search = page.getByRole('combobox')
    await search.fill('Immortals')
    const option = page.getByRole('option', { name: /^Immortals/ }).first()
    await expect(option).toBeVisible()
    await screenshot(page, 'resized-global-search.png')
    await option.tap()
    await expect(page.getByRole('heading', { name: 'Immortals', exact: true })).toBeVisible()
    expect(resizeErrors).toEqual([])
  })
})
