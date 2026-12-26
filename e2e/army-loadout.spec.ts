import { expect, test } from './test'
import { refuseWrites, retryUntilVisible } from './account'
import { screenshot } from './screenshots'

// The finished battle opens the same dialog as the running one, so only one of them is read on a phone too.
for (const [token, widths] of [
  ['preview-casual-strike-force', [1440, 390]],
  ['preview-tournament-battle-duel', [1440]],
] as const) {
  test(`spectators inspect army loadouts in ${token}`, async ({ page }) => {
    await page.goto(`/battles/${token}`)
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 })
      await expect(page.getByRole('link', { name: /^Roster: / }).first()).toHaveAttribute('href', new RegExp(`\\?battle=${token}$`))
      const open = page.getByRole('button', { name: /^Units: / }).first()
      await expect(open).toHaveText('Units')
      const army = page.locator('[data-army-roster]')
      await retryUntilVisible(army, () => open.click())
      await expect(army.getByRole('button', { name: /^Simulate/ }).first()).toBeVisible()
      if (width < 860) {
        // A full-screen phone dialog rises from below, so its place is read once it has settled.
        await expect.poll(async () => (await army.boundingBox())?.y).toBe(0)
        await expect.poll(async () => (await army.boundingBox())?.x).toBe(0)
        const bounds = (await army.boundingBox())!
        expect(bounds.width).toBe(width)
        expect(bounds.y + bounds.height).toBe((await page.locator('[data-native-app-tabs]').boundingBox())!.y)
      }
      const unit = army.locator('[data-army-list] [data-unit]').first()
      const select = unit.locator('button[aria-pressed]')
      await select.click()
      const loadout = army.locator('[data-army-loadout]')
      await expect(loadout.locator('[data-slot="unit-profile"]')).toBeVisible()
      await expect(loadout.getByRole('heading', { name: 'Loadout', exact: true })).toBeVisible()
      // The roster editor's datasheet, detachment rules and keywords included.
      await expect(loadout.locator('[data-slot="datasheet-content"]')).toContainText('Abilities')
      await expect(loadout.locator('[data-slot="datasheet-content"]')).toContainText('Detachment:')
      await expect(army.getByRole('button', { name: /^Mark .* destroyed$/ })).toHaveCount(0)
      await expect(loadout.getByRole('combobox')).toHaveCount(0)
      await expect(loadout.locator('[data-slot="scroll-area"]')).toHaveCount(0)
      const overflowing = await army.evaluate((element) =>
        [element, ...element.querySelectorAll('[data-slot="dialog-body"], [data-unit], [data-army-loadout]')].some(
          (node) => node.scrollWidth > node.clientWidth,
        ),
      )
      expect(overflowing).toBe(false)
      await screenshot(page, `army-loadout-${token}-${width}.png`)
      const list = army.locator('[data-army-list]')
      const second = list.locator('[data-unit]').nth(1).locator('button[aria-pressed]')
      if (width >= 860) {
        // The army stays beside the datasheet, so changing unit neither scrolls nor reflows the list.
        await expect(list).toBeVisible()
        const secondBefore = (await second.boundingBox())!
        await second.click()
        await expect(second).toHaveAttribute('aria-pressed', 'true')
        await expect(select).toHaveAttribute('aria-pressed', 'false')
        await expect(loadout).toHaveCount(1)
        await expect(army.locator('[data-army-detail] [data-unit]')).toHaveCount(0)
        await expect(loadout.locator('[data-slot="unit-profile"]')).toBeVisible()
        await expect.poll(async () => Math.abs((await second.boundingBox())!.y - secondBefore.y)).toBeLessThan(2)
        await page.keyboard.press('Escape')
        await expect(army).toBeHidden()
      } else {
        // A compact screen shows only the datasheet in place of the list, and goes back to it from the header.
        await expect(list).toBeHidden()
        await expect(army.locator('[data-army-detail] [data-unit]')).toHaveCount(0)
        await army.getByRole('button', { name: /^Back to / }).click()
        await expect(list).toBeVisible()
        await expect(loadout).toHaveCount(0)
        await expect(select).toBeInViewport()
        await army.getByRole('button', { name: 'Close', exact: true }).click()
        await expect(army).toBeHidden()
      }
    }
  })
}

test('an unavailable loadout leaves the frozen army readable', async ({ page }) => {
  await page.goto('/battles/preview-casual-strike-force')
  const army = page.locator('[data-army-roster]')
  await retryUntilVisible(army, () => page.getByRole('button', { name: 'Units: Taktikal Stompa 2K' }).click())
  await refuseWrites(page)
  await army.getByRole('button', { name: 'Ghazghkull Thraka', exact: true }).click()
  await expect(army.getByRole('alert')).toContainText('This loadout could not be loaded')
  await expect(army.locator('[data-army-list] [data-unit="Ghazghkull Thraka"]')).toContainText('Mork’s Roar')
  await expect(army.getByRole('button', { name: 'Close' })).toBeEnabled()
})
