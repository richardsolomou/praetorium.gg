import { expect, test } from './test'
import { seededRoster, signUp, uniqueName, addUnit, practiceBattle, PHONE } from './account'
import { lastPathSegment } from './storage'

test('a fielded roster opens as the frozen read-only roster view', async ({ page }) => {
  await signUp(page, uniqueName('Snapshot'))
  const rosterName = await seededRoster(page, { faction: 'Death Guard', detachment: 'Shamblerot Vectorium', name: 'Fielded Death Guard' })
  await addUnit(page, 'Lord of Virulence')
  const rosterId = lastPathSegment(page.url())

  const battleUrl = await practiceBattle(page, rosterName)
  // Every army in opens the steps that wait on them.
  await expect(page.locator('#setup-mission')).toHaveAttribute('data-locked', 'false')
  const token = lastPathSegment(battleUrl)
  await page.goto(`/rosters/${rosterId}?battle=${token}`)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  const rosterUrl = page.url()
  await page.setViewportSize(PHONE)
  await page.evaluate(() => {
    document.documentElement.dataset.nativeApp = 'true'
  })

  await expect(page.getByLabel('List name')).toHaveValue(rosterName)
  await expect(page.getByLabel('List name')).toHaveAttribute('readonly', '')
  await expect(page.getByText('Characters', { exact: true })).toBeVisible()
  // The shelf's own count, which the list header's unit total repeats for a one-unit list.
  await expect(
    page
      .locator('section')
      .filter({ has: page.getByText('Characters', { exact: true }) })
      .getByText('1 unit', { exact: true }),
  ).toBeVisible()
  await expect(page.locator('[data-stat="points"]')).toContainText('/2000')
  await expect(page.locator('[data-unit="Lord of Virulence"]')).toContainText('Lord of Virulence')
  const unit = page.locator('[data-unit="Lord of Virulence"]')
  // A reader may report the unit, never change the list.
  await unit.getByRole('button', { name: 'Unit actions for Lord of Virulence' }).click()
  await expect(page.getByRole('menuitem', { name: 'Something wrong?' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Delete unit' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await unit.getByRole('button', { name: 'Lord of Virulence', exact: true }).click()
  const loadout = page.locator('[data-pane="loadout"]')
  await expect(loadout).toBeVisible()
  await expect(page.locator('[data-slot="unit-profile"]')).toBeVisible()
  // The installed app opens the sheet over the roster, not in a new tab.
  const fullDatasheet = page.getByRole('link', { name: 'Open full datasheet', exact: true })
  await expect(fullDatasheet).toBeVisible()
  await expect(fullDatasheet).not.toHaveAttribute('target', '_blank')
  await expect(page.locator('pre')).toHaveCount(0)

  await page.goBack()
  await expect(page).toHaveURL(rosterUrl)
  await expect(loadout).toBeHidden()
  await expect(unit).toBeVisible()

  await expect(page.getByRole('button', { name: 'Back to battle' })).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(`/battles/${token}`)
  await expect(page.getByRole('heading', { name: 'Set up the battle' })).toBeVisible()
})
