import { expect, test } from './test'
import { chooseRosterAction, signUp, openImport } from './account'
import { capture, docsScreenshots } from './docsScreenshots'
import { necronsOfficial } from '../src/core/rosterText.necrons.fixture'

docsScreenshots()

test('import a roster', async ({ page }) => {
  await signUp(page, 'Docs importer')
  const dialog = await openImport(page)

  await dialog.getByLabel('Roster text').fill(necronsOfficial)
  await dialog.getByRole('button', { name: 'Import pasted roster', exact: true }).click()
  await dialog.getByRole('button', { name: 'Import roster', exact: true }).click()
  await page.waitForURL(/\/rosters\/[^/]+$/)
  await expect(page.locator('[data-unit]')).toHaveCount(7)

  await chooseRosterAction(page, 'Exchange code')
  const exchange = page.getByRole('dialog', { name: 'Exchange code' })
  await expect(exchange.getByRole('img', { name: /^Exchange QR code for / })).toBeVisible()
  await capture('import-a-roster-exchange-code', exchange, exchange.getByRole('button', { name: 'Copy code' }))
  await exchange.getByRole('button', { name: 'Close' }).first().click()

  await chooseRosterAction(page, 'Export as text')
  const exported = page.getByRole('dialog', { name: 'Export as text' })
  await expect(exported.locator('pre')).toContainText('Nekrosor Ammentar')
})
