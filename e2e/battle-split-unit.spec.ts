import type { Locator } from '@playwright/test'
import { expect, test } from './test'
import {
  addUnit,
  chooseBattlefield,
  closeSetup,
  openSetup,
  openUnits,
  practiceBattle,
  seededRoster,
  signUp,
  startBattle,
  uniqueName,
  waitForRosterSave,
} from './account'
import { closePicker } from './builder.harness'

const SQUAD = 'Kabalite Warriors'
const row = (army: Locator, name: string) => army.locator(`[data-reserve-unit="${name}"]`)

test('a squad splits between a Venom and the table, changes, rejoins, and plays on as two units', async ({ page }) => {
  test.setTimeout(240_000)
  await signUp(page, uniqueName('Split'))
  const roster = await seededRoster(page, { faction: 'Drukhari', detachment: 'Covenite Coterie', name: 'Split army', limit: 1000 })
  for (const name of [SQUAD, 'Venom', 'Archon']) await addUnit(page, name)
  await closePicker(page)
  await page.locator('[data-unit="Archon"]').getByRole('button', { name: 'Attach to unit: Archon', exact: true }).click()
  await waitForRosterSave(page, () => page.getByRole('menu').getByRole('menuitem', { name: SQUAD, exact: true }).click())
  await practiceBattle(page, roster)
  await chooseBattlefield(page)
  // Both sides play the list, yours first.
  const reserves = await openSetup(page, 'reserves')
  const army = reserves.locator('article').first()

  await row(army, SQUAD)
    .getByRole('button', { name: `Split ${SQUAD}`, exact: true })
    .click()
  const panel = army.getByRole('region', { name: `Split ${SQUAD}`, exact: true })
  const confirm = panel.getByRole('button', { name: 'Split unit', exact: true })
  await expect(confirm).toBeEnabled()
  await panel.getByRole('button', { name: /^Fewer Kabalite Warrior in the Venom$/ }).click()
  await expect(panel.getByText('The halves must be 5 and 5 models.')).toBeVisible()
  await expect(confirm).toBeDisabled()
  await panel.getByRole('button', { name: /^More Kabalite Warrior in the Venom$/ }).click()
  await panel.getByRole('group', { name: 'Archon', exact: true }).getByRole('button', { name: 'Other half', exact: true }).click()
  await confirm.click()

  const [first, second] = [row(army, `${SQUAD}, half 1`), row(army, `${SQUAD}, half 2`)]
  await expect(first.getByRole('button', { name: `Change models in ${SQUAD}, half 1`, exact: true })).toBeFocused()
  await expect(
    army
      .getByRole('group', { name: 'Embarked in Venom', exact: true })
      .and(army.locator('fieldset'))
      .filter({ has: page.locator(`[data-reserve-unit="${SQUAD}, half 1"]`) }),
  ).toBeVisible()
  await expect(second).toContainText('with Archon')

  await first.getByRole('button', { name: `Rejoin ${SQUAD}, half 1`, exact: true }).click()
  await expect(row(army, SQUAD)).toContainText('with Archon')
  await expect(second).toHaveCount(0)
  await row(army, SQUAD)
    .getByRole('button', { name: `Split ${SQUAD}`, exact: true })
    .click()
  await confirm.click()
  await expect(
    army
      .getByRole('group', { name: 'Embarked in Venom', exact: true })
      .and(army.locator('fieldset'))
      .filter({ has: page.locator(`[data-reserve-unit="${SQUAD}, half 1"]`) }),
  ).toBeVisible()
  // The Venom has a sixth place, so the Archon rides with the first half until he is put with the other.
  await expect(first).toContainText('with Archon')
  await first.getByRole('button', { name: `Change models in ${SQUAD}, half 1`, exact: true }).click()
  const changing = army.getByRole('region', { name: `Change ${SQUAD}`, exact: true })
  await changing.getByRole('group', { name: 'Archon', exact: true }).getByRole('button', { name: 'Other half', exact: true }).click()
  await changing.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(second).toContainText('with Archon')

  await closeSetup(reserves)
  await startBattle(page)
  await openUnits(page, 0, roster)
  const fielded = page.locator('[data-army-roster]')
  const half = (at: 1 | 2) => fielded.locator(`[data-unit="${SQUAD}, half ${at}"]`)
  await half(2)
    .getByRole('button', { name: /^Remove a model from / })
    .first()
    .click()
  await expect(half(2).locator('[data-count="models"]').first()).toHaveText('4/5')
  await expect(half(1).locator('[data-count="models"]').first()).toHaveText('5/5')
})
