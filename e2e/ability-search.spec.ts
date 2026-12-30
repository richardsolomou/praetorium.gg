import { expect, test } from './test'
import { retryUntilVisible } from './account'
import { openBuilder } from './builder.harness'

test('a roster and its faction’s datasheets are searched by what abilities do, as the site is', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page)
  // Only the summary of Hard-wired for Destruction says it.
  await page.getByLabel('Add a unit').fill('objective control')
  await expect(page.getByRole('button', { name: 'Add Lokhust Destroyers', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Immortals', exact: true })).toHaveCount(0)
  await page.goto('/factions/necrons/datasheets')
  const destroyers = page.getByRole('main').getByRole('link', { name: /^Lokhust Destroyers/ })
  await retryUntilVisible(destroyers.filter({ hasText: 'Hard-wired for Destruction' }), () =>
    page.getByLabel('Find a datasheet').fill('objective control'),
  )
})
