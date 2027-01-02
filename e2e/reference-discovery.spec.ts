import { expect, test } from './test'
import { retryUntilVisible, expectNoPageOverflow, desktopContext } from './account'
import { screenshot } from './screenshots'
import { canonicalDetachmentName } from '../src/core/detachmentName'

const phone = { width: 390, height: 900 }

// VS Data spells it Brood Brothers Auxilia and BSData Brood Brother Auxilia: an address under either finds it.
test('the prepared reference API includes Brood Brother Auxilia', { tag: '@catalogue' }, async ({ page, request }) => {
  const response = await request.get('/api/reference/v1/detachments/genestealer-cults/brood-brother-auxilia')
  expect(response.status()).toBe(200)
  const { data } = await response.json()
  expect({
    name: canonicalDetachmentName(data.name),
    rules: data.rules.length,
    stratagems: data.stratagems.length,
    enhancements: data.enhancements.length,
  }).toEqual({
    name: 'Brood Brothers Auxilia',
    rules: 2,
    stratagems: 6,
    enhancements: 4,
  })
  await page.goto('/factions/genestealer-cults/detachments/brood-brother-auxilia')
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    await expect(page.getByRole('heading', { level: 1, name: data.name, exact: true })).toBeVisible()
    await expectNoPageOverflow(page)
    await screenshot(page, `prepared-detachment-${viewport.width}.png`, { fullPage: true })
  }
})

// Addresses either catalogue gave keep opening a page: a unit VS Data files under one faction alone, a faction's second
// copy of a unit that took an id suffix, and a Detachment VS Data spells as two words.
test('old reference addresses open their page', { tag: '@catalogue' }, async ({ page }) => {
  for (const [address, heading] of [
    ['/factions/death-guard/datasheets/hell-talon-legends', 'Hell Talon [Legends]'],
    ['/factions/salamanders/datasheets/watch-captain-artemis', 'Watch Captain Artemis'],
  ]) {
    const response = await page.goto(address)
    expect(response?.status()).toBe(200)
    await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible()
  }
  const response = await page.goto('/factions/adeptus-mechanicus/detachments/haloscreed-battleclade')
  expect(response?.status()).toBe(200)
  const heading = page.getByRole('heading', { level: 1 }).first()
  await expect(heading).toBeVisible()
  expect(canonicalDetachmentName((await heading.textContent())?.trim() ?? '')).toBe('Haloscreed Battle Clade')
})

test('faction search explains structured matches', async ({ page }) => {
  await page.setViewportSize(desktopContext.viewport)
  await page.goto('/factions/necrons/datasheets')
  const search = page.getByRole('textbox', { name: 'Find a datasheet' })
  const technomancer = page.locator('[data-datasheet="Technomancer"]')

  await retryUntilVisible(technomancer.getByText('Matches CRYPTEK keyword · Staff of light weapon'), async () => {
    await search.fill('')
    await search.fill('cryptek staff')
  })
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    await expect(technomancer).toContainText('Matches CRYPTEK keyword · Staff of light weapon')
    await expect(technomancer.locator('mark')).toHaveText(['CRYPTEK', 'Staff'])
    await screenshot(page, `reference-search-${viewport.width}.png`, { fullPage: true })
    await expectNoPageOverflow(page)
  }

  for (const viewport of [phone, desktopContext.viewport]) {
    await page.setViewportSize(viewport)
    await search.fill('Rites of Reanimation')
    await expect(technomancer).toContainText('Matches Rites of Reanimation ability')
    await search.fill('Technomancer')
    await expect(technomancer).toBeVisible()
    await expect(technomancer).not.toContainText('Matches')
    await search.fill('NoSuchDatasheet')
    await expect(page.getByRole('heading', { name: 'No datasheets match' })).toBeVisible()
    await page.getByRole('button', { name: 'Empty the datasheet filter' }).click()
    await expect(technomancer).toBeVisible()
    await expect(technomancer).not.toContainText('Matches')
  }

  await technomancer.getByRole('link', { name: /^Technomancer/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Technomancer', exact: true })).toBeVisible()
  await page.reload()
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    await expect(page.getByRole('heading', { level: 1, name: 'Technomancer', exact: true })).toBeVisible()
  }
})

test('a table cut off on a phone fades only where more is out of view', async ({ page }) => {
  await page.setViewportSize(phone)
  await page.goto('/missions/chapter-approved-2026-2027')
  const matrix = page.locator('#matrix [data-scroll-fade="x"]')
  const fades = () =>
    matrix.evaluate((element) => {
      const { maskImage } = getComputedStyle(element)
      // The browser writes `transparent` as black with no alpha, first for the start and last for the end.
      return { start: /right, rgba\(0, 0, 0, 0\)/.test(maskImage), end: maskImage.endsWith('rgba(0, 0, 0, 0) 100%)') }
    })
  await expect.poll(fades).toEqual({ start: false, end: true })
  await matrix.evaluate((element) => element.scrollBy({ left: 100 }))
  await expect.poll(fades).toEqual({ start: true, end: true })
  await matrix.evaluate((element) => element.scrollBy({ left: element.scrollWidth }))
  await expect.poll(fades).toEqual({ start: true, end: false })
  await page.setViewportSize(desktopContext.viewport)
  await expect.poll(fades).toEqual({ start: false, end: false })
})

for (const [list, path, picker] of [
  ['a list of keywords', '/factions/chaos-daemons/datasheets', /Keyword/],
  ['a long list of units', '/simulator', /^Attacker unit$/],
] as const)
  test(`the arrow keys keep the highlighted row of ${list} clear of the fade`, async ({ page }) => {
    await page.setViewportSize(desktopContext.viewport)
    await page.goto(path)
    const option = page.getByRole('option').first()
    await retryUntilVisible(option, () => page.getByRole('combobox', { name: picker }).first().click())
    const covered = () =>
      page.locator('[role=option][data-highlighted]').evaluate((row) => {
        const scroller = row.closest('[data-scroll-fade]')!
        const fade = 2.5 * parseFloat(getComputedStyle(document.documentElement).fontSize)
        return {
          scrolled: scroller.scrollTop > 0,
          covered: scroller.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom < fade - 1,
        }
      })
    for (let press = 0; press < 20; press++) await page.keyboard.press('ArrowDown')
    await expect.poll(covered).toEqual({ scrolled: true, covered: false })
  })
