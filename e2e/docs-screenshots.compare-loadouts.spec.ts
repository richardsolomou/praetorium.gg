import { expect, test } from './test'
import { closeCombatBreakdown, openCombatBreakdown, combatSettled } from './combat'
import { capture, docsScreenshots } from './docsScreenshots'

docsScreenshots()

test('compare loadouts in the unit simulator', async ({ page }) => {
  await page.goto('/simulator')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Try an example', exact: true }).click()
  await combatSettled(page)
  const attacker = page.getByRole('region', { name: 'Attacker', exact: true })

  const addMember = page.getByRole('combobox', { name: 'Attacker add attached unit', exact: true })
  await expect(attacker.locator('[data-combat-member="Lieutenant"]')).toBeVisible()
  // The example's squad is full, so one place is freed for the button to fill.
  await attacker.getByRole('button', { name: 'Remove attacker Lieutenant', exact: true }).click()
  await expect(addMember).toBeEnabled()
  await page.evaluate(() => window.scrollTo(0, 0))
  await capture('compare-loadouts-add-member', attacker, addMember)

  await page.evaluate(() => window.scrollTo(0, 0))
  await attacker.getByRole('button', { name: 'Optimization options', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Optimize for ranged', exact: true })).toBeVisible()
  await capture('compare-loadouts-optimize', attacker, attacker.getByRole('button', { name: 'Optimize', exact: true }))
  await page.keyboard.press('Escape')

  await openCombatBreakdown(page)
  await combatSettled(page)
  const summary = page.locator('[data-results-summary]')
  await summary.getByRole('region', { name: 'Shooting by weapon', exact: true }).locator('summary').first().click()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await capture('compare-loadouts-weapons', summary.getByRole('region', { name: 'Shooting by weapon', exact: true }), undefined, {
    padded: true,
  })
  await closeCombatBreakdown(page)
})
