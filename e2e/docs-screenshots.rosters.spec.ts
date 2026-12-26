import { test } from './test'
import { addUnit, seededRoster, openLibraryShare, signUp } from './account'
import { capture, docsScreenshots } from './docsScreenshots'

docsScreenshots()

test('roster library screenshots', async ({ page }) => {
  test.setTimeout(180_000)
  await signUp(page, 'Docs player')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Necron army' })
  await addUnit(page, 'Necron Warriors')
  await seededRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force', name: 'Gladius strike force' })
  await addUnit(page, 'Intercessor Squad')
  await addUnit(page, 'Captain')

  await page.locator('[data-unit="Intercessor Squad"]').getByRole('button', { name: 'Intercessor Squad', exact: true }).click()
  const loadout = page.locator('aside[data-pane="loadout"]')
  await page.setViewportSize({ width: 1280, height: 560 })
  await capture('simulate-from-roster', loadout, loadout.getByRole('button', { name: 'Simulate combat' }).first())
  await page.setViewportSize({ width: 1280, height: 900 })

  await page.goto('/rosters')
  const share = await openLibraryShare(page, 'Gladius strike force')
  // The test server's own address would read as the link to share.
  await share.locator('input[readonly]').evaluate((input) => {
    ;(input as HTMLInputElement).value = (input as HTMLInputElement).value.replace(/^https?:\/\/[^/]+/, 'https://praetorium.gg')
  })
  await capture('copy-and-share-dialog', share, share.locator('fieldset').filter({ hasText: 'Who can open it' }))
})
