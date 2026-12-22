import { expect, test } from './test'
import { addUnit, seededRoster, PHONE, signUp, takeWargear, uniqueName } from './account'
import { closePicker } from './builder.harness'
import { screenshot } from './screenshots'

/** A unit card's wargear line; the separator drawn after all but the last is not read aloud. */
const wargear = (count: number, weapon: string) => new RegExp(`^${count}x ${weapon}(?:\u00a0· )?$`)

test('Fireknife suits keep both weapons and up to two different drones per model', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await signUp(page, uniqueName('Fireknife loadout'))
  await seededRoster(page, { faction: "T'au Empire", detachment: 'Retaliation Cadre' })
  const name = 'Crisis Fireknife Battlesuits'
  await addUnit(page, name)
  await closePicker(page)
  const card = page.locator(`[data-unit="${name}"]`)
  await card.getByRole('button', { name, exact: true }).click()
  const loadout = page.getByRole('complementary', { name: 'Loadout', exact: true })
  // Each model's group is its heading paragraph and the list after it.
  const group = (model: RegExp) => loadout.getByLabel(model).locator('xpath=ancestor::p[1]/..')
  const leader = group(/Shas.vre models/)
  const squad = group(/Shas.ui models/)
  // The leader is one suit: a weapon swap is taken from the dropdown of the weapon it replaces, and each drone is a row
  // of its own, taken or put down by pressing it.
  const row = (where: typeof leader, gear: string) => where.locator(`li[role="button"][aria-label="${gear}"]`)
  const drone = (where: typeof leader, gear: string) => where.getByLabel(`${gear} count`, { exact: true })
  const press = (where: typeof leader, label: string) => where.getByRole('button', { name: label, exact: true })
  const taken = (gear: string) => leader.locator(`li[aria-label="${gear}"]`)

  await expect(card.getByText(wargear(3, 'Missile pod'))).toBeVisible()
  await expect(card.getByText(wargear(3, 'Plasma rifle'))).toBeVisible()
  await takeWargear(leader, 'Plasma rifle')
  await expect(card.getByText(wargear(4, 'Plasma rifle'))).toBeVisible()
  await expect(card.getByText(wargear(2, 'Missile pod'))).toBeVisible()

  await row(leader, 'Gun Drone').click()
  await expect(taken('Gun Drone')).toHaveAttribute('data-taken')
  await row(leader, 'Shield Drone').click()
  await expect(taken('Shield Drone')).toHaveAttribute('data-taken')
  // Two drones fill the suit: a third is not offered until one is put down, rather than trading one away unseen.
  await expect(taken('Marker Drone')).toBeVisible()
  await expect(row(leader, 'Marker Drone')).toHaveCount(0)
  await row(leader, 'Shield Drone').click()
  await row(leader, 'Marker Drone').click()
  await expect(taken('Gun Drone')).toHaveAttribute('data-taken')
  await expect(taken('Marker Drone')).toHaveAttribute('data-taken')
  await expect(taken('Shield Drone')).not.toHaveAttribute('data-taken')
  await expect(card.getByText(wargear(4, 'Plasma rifle'))).toBeVisible()
  await taken('Gun Drone').scrollIntoViewIfNeeded()
  await screenshot(page, 'fireknife-phone.png')

  for (const [gear, amount] of [
    ['Gun Drone', 1],
    ['Marker Drone', 1],
    ['Shield Drone', 2],
  ] as const) {
    for (let index = 0; index < amount; index += 1) {
      await press(squad, `More ${gear}`).click()
      await expect(drone(squad, gear)).toHaveText(String(index + 1))
    }
  }
  await expect(drone(squad, 'Shield Drone')).toHaveText('2')
  await expect(press(squad, 'More Shield Drone')).toBeDisabled()
})
