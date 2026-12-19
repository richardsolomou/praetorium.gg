import { expect, test, type Locator, type Page } from './test'
import { addUnit, playerPanel, practiceBattle, retryUntilVisible, seededRoster, signUp, startBattle, uniqueName } from './account'

const coldFervour = (datasheet: Locator) =>
  datasheet.getByRole('group', { name: 'Switches', exact: true }).getByRole('button', { name: 'Cold Fervour', exact: true })

/** Presses a switch and waits until the player's account holds the pick, so a reload reads it back. */
async function pressSaved(page: Page, toggle: Locator) {
  const saved = page.waitForResponse(
    (response) => response.ok() && Boolean(response.request().postData()?.includes('"lineUp"')) && response.request().method() === 'POST',
  )
  await toggle.click()
  await saved
}

/**
 * An army-wide Detachment rule such as Cold Fervour is one pick for the whole army, shown as a switch on each datasheet
 * it reaches: turned on from one unit, it is on for the others, and a reload keeps it, in the builder and in a battle.
 */
test('an army-wide switch follows across units and survives a reload', async ({ page }) => {
  await signUp(page, uniqueName('Army switch'))
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Cursed Legion', name: 'Army switch' })
  await addUnit(page, 'Immortals')
  await addUnit(page, 'Necron Warriors')

  const loadout = page.locator('aside[aria-label="Loadout"]')
  // A press before hydration opens nothing, so the datasheet is opened until it shows the unit's own models.
  const inBuilder = (unit: string) =>
    retryUntilVisible(loadout.getByLabel(`${unit} models`), () =>
      page.locator(`[data-unit="${unit}"]`).getByRole('button', { name: unit, exact: true }).click(),
    )
  await inBuilder('Immortals')
  await expect(coldFervour(loadout)).toHaveAttribute('aria-pressed', 'false')
  await pressSaved(page, coldFervour(loadout))
  await expect(coldFervour(loadout)).toHaveAttribute('aria-pressed', 'true')
  await inBuilder('Necron Warriors')
  await expect(coldFervour(loadout)).toHaveAttribute('aria-pressed', 'true')
  // The pick changes what the other unit's weapons do too, not only how its switch looks.
  await expect(loadout.getByRole('button', { name: /modified from \d+ by Cold Fervour/ }).first()).toBeVisible()
  await page.reload()
  for (const unit of ['Necron Warriors', 'Immortals']) {
    await inBuilder(unit)
    await expect(coldFervour(loadout)).toHaveAttribute('aria-pressed', 'true')
  }

  await practiceBattle(page, roster)
  await startBattle(page)
  const army = page.locator('[data-army-roster]')
  const battleLoadout = army.locator('[data-army-loadout]')
  const inBattle = async (unit: string) => {
    await retryUntilVisible(army, () =>
      playerPanel(page, 0)
        .getByRole('button', { name: `Units: ${roster}`, exact: true })
        .click(),
    )
    const select = army.locator(`[data-army-list] [data-unit="${unit}"] button[aria-pressed]`).first()
    await select.click()
    await expect(select).toHaveAttribute('aria-pressed', 'true')
    await expect(battleLoadout.locator('[data-slot="unit-profile"]')).toBeVisible()
  }
  await inBattle('Immortals')
  // A battle fielding a saved roster reads that roster's picks, so it opens with the switch the builder turned on.
  await expect(coldFervour(battleLoadout)).toHaveAttribute('aria-pressed', 'true')
  await pressSaved(page, coldFervour(battleLoadout))
  await expect(coldFervour(battleLoadout)).toHaveAttribute('aria-pressed', 'false')
  await inBattle('Necron Warriors')
  await expect(coldFervour(battleLoadout)).toHaveAttribute('aria-pressed', 'false')
  await page.reload()
  for (const unit of ['Necron Warriors', 'Immortals']) {
    await inBattle(unit)
    await expect(coldFervour(battleLoadout)).toHaveAttribute('aria-pressed', 'false')
  }
})
