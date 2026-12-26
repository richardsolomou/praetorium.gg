import { expect, test } from './test'
import { signUp, renameRoster, addUnit, buildFaction, openSetupPart, retryUntilVisible } from './account'
import { capture, docsScreenshots } from './docsScreenshots'

docsScreenshots()

test('build an army screenshots', async ({ page }) => {
  await signUp(page, 'Docs player')
  await page.goto('/rosters/new')
  await buildFaction(page, 'Space Marines')
  const setup = await openSetupPart(page, 'Detachments')
  const gladius = setup.getByRole('button', { name: 'Select Gladius Task Force', exact: true })
  await gladius.click()
  await capture('build-an-army-setup', page.locator('body'), page.locator('[data-slot="roster-setup-bar"]'))
  await setup.getByRole('button', { name: 'Done', exact: true }).click()
  await renameRoster(page, 'Gladius strike force')

  const picker = page.getByLabel('Add a unit')
  if (!(await picker.isVisible())) await page.getByRole('button', { name: 'Add units', exact: true }).click()
  await expect(picker).toBeVisible()
  await addUnit(page, 'Intercessor Squad')
  await addUnit(page, 'Captain')
  await addUnit(page, 'Ancient')
  await page.getByLabel('Add a unit').fill('')
  await page.setViewportSize({ width: 1280, height: 620 })
  const pickerPane = page.locator('div[data-onboarding="roster-picker"]')
  const filters = pickerPane.locator('div.overflow-x-auto').filter({ has: page.getByRole('button', { name: 'Points fit' }) })
  await capture('build-an-army-picker', pickerPane, filters)
  await pickerPane.getByRole('button', { name: 'Format restrictions' }).click()
  await capture('build-an-army-format-restrictions', pickerPane, page.getByRole('menuitemcheckbox', { name: /Detachment points/ }))
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1280, height: 900 })

  const loadout = page.locator('aside[data-pane="loadout"]')
  await page.locator('[data-unit="Intercessor Squad"]').getByRole('button', { name: 'Intercessor Squad', exact: true }).click()
  await expect(page.getByLabel('Intercessor Squad models')).toHaveText('5')
  await page.setViewportSize({ width: 1280, height: 560 })
  await capture('build-an-army-loadout', loadout, loadout.locator('[data-pane-actions]'))
  await page.setViewportSize({ width: 1280, height: 900 })

  const list = page.locator('[data-onboarding="roster-list"]')
  await page.locator('[data-unit="Ancient"]').getByRole('button', { name: 'Attach to unit: Ancient' }).click()
  await capture('build-an-army-attach', list, page.getByRole('menu'))
  await page.keyboard.press('Escape')

  await page.setViewportSize({ width: 760, height: 620 })
  await loadout.getByRole('button', { name: 'Back to roster', exact: true }).click()
  await expect(loadout).toBeHidden()
  const footer = page.locator('footer').filter({ hasText: 'must be attached to a Bodyguard unit' })
  await capture('build-an-army-validation', footer, footer.locator('ul'))
})

test('combat patrol screenshot', async ({ page }) => {
  await page.setViewportSize({ width: 520, height: 1600 })
  await page.goto('/rosters/new')
  await retryUntilVisible(page.getByText('1 Combat Patrol', { exact: true }).first(), async () => {
    await page.getByText('Strike Force', { exact: true }).first().click()
    await page.getByText('Combat Patrol', { exact: true }).first().click()
  })
  await page.getByRole('button', { name: 'Build Necrons', exact: true }).first().click()
  const units = page.locator('[data-slot="roster-units"] section').filter({ has: page.getByRole('heading', { name: /^Units/ }) })
  await expect(units).toContainText('Necron Warriors')
  await capture('combat-patrol-list', units, undefined, { padded: true })
})
