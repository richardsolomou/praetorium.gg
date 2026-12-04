import { expect, test } from './test'
import { expectNoPageOverflow } from './account'
import { screenshot } from './screenshots'

test(`Marine chapter detachment navigation survives reload @catalogue`, async ({ page }) => {
  const chapter = 'salamanders'
  const detachment = "Forgefather's Seekers"
  await page.goto(`/factions/${chapter}`)
  const list = page.getByRole('region', { name: 'Detachments', exact: true })
  await expect(list.locator('h2 > .readout')).toHaveText('1')
  await expect(list.getByRole('link', { name: /^Gladius Task Force/ })).toHaveCount(0)
  await screenshot(page, `marine-${chapter}.png`, { fullPage: true })
  await list.getByRole('link', { name: new RegExp(`^${detachment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).click()
  await expect(page.getByRole('heading', { level: 1, name: detachment, exact: true })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/factions/${chapter}/.*detachments/`))
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: detachment, exact: true })).toBeVisible()
  await screenshot(page, `marine-${chapter}-detachment.png`, { fullPage: true })
  await page.goto('/factions/space-marines')
  const parentList = page.getByRole('region', { name: 'Detachments', exact: true })
  await expect(parentList.getByRole('link', { name: /^Forgefather's Seekers/ })).toHaveCount(0)
  await parentList.getByRole('link', { name: /^Gladius Task Force/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Gladius Task Force', exact: true })).toBeVisible()
  await expectNoPageOverflow(page)
})
