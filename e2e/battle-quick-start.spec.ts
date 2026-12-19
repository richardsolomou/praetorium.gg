import { newBattle, signUp, uniqueName } from './account'
import { expect, test } from './test'

// The quick start fields the sample's armies, so this also fails when a catalogue update drops one of their picks.
test('a new draft skips setup into round 1 of a practice battle with the sample armies', async ({ page }) => {
  await signUp(page, uniqueName('Quick'))
  await newBattle(page)
  await page.getByRole('button', { name: 'Skip setup with sample armies' }).click()
  const scoreboard = page.locator('[data-scoreboard]').first()
  await expect(scoreboard.locator('h1')).toContainText('Command phase', { ignoreCase: true })
  await expect(scoreboard.locator('[data-stat="round"]')).toHaveText('1')
  // A stored battle: a reload opens it where it stands, both armies fielded.
  await page.reload()
  await expect(scoreboard.locator('[data-stat="round"]')).toHaveText('1')
  const main = page.locator('main').first()
  await expect(main).toContainText('Space Marines')
  await expect(main).toContainText('Tyranids')
})
