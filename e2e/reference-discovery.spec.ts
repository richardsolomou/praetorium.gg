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

test('faction search explains structured matches', async ({ page }) => {
  await page.setViewportSize(desktopContext.viewport)
  await page.goto('/factions/necrons/datasheets')
  const search = page.getByRole('textbox', { name: 'Find a datasheet' })
  const technomancer = page.locator('[data-datasheet="Technomancer"]')

  await retryUntilVisible(technomancer.getByText('Matches Cryptek keyword · Staff of light weapon'), async () => {
    await search.fill('')
    await search.fill('cryptek staff')
  })
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    await expect(technomancer).toContainText('Matches Cryptek keyword · Staff of light weapon')
    await expect(technomancer.locator('mark')).toHaveText(['Cryptek', 'Staff'])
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
