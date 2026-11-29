import { expect, test } from './test'
import { visitorSetup, chooseRosterAction, expectNoPageOverflow, chooseFaction } from './account'
import { add, expectNoHorizontalOverflow } from './builder.harness'
import { guestDraft } from './storage'
import { screenshot } from './screenshots'

test(`Telemon bundles select and persist`, async ({ page }) => {
  const setup = await visitorSetup(page)
  await chooseFaction(setup, 'Adeptus Custodes')
  await setup.getByRole('button', { name: 'Select Aquilan Shield', exact: true }).click()
  await setup.getByRole('group', { name: 'Force disposition' }).getByRole('button', { name: 'Take and Hold' }).click()
  await setup.getByRole('button', { name: 'Create roster' }).click()
  await add(page, 'Telemon Heavy Dreadnought')

  const card = page.locator('[data-unit="Telemon Heavy Dreadnought"]')
  await card.getByRole('button', { name: 'Telemon Heavy Dreadnought', exact: true }).click()
  const loadout = page.locator('aside[aria-label="Loadout"]')
  // VS Data prints the guns as one option that replaces the dual caestus fists, as the app does, so the fists are what
  // the Telemon carries until one is taken.
  const swaps = [
    { gun: 'Adrathic Desolator', swap: 'Adrathic Desolator and Caestus Fist' },
    { gun: 'Arachnus Storm Cannon', swap: 'Arachnus Storm Cannon and Caestus Fist' },
    { gun: 'Iliastus Accelerator Culverin', swap: 'Caestus Fist and Iliastus Accelerator Culverin' },
  ]
  for (const { swap } of swaps) await expect(loadout.getByRole('button', { name: `More ${swap}`, exact: true })).toBeEnabled()
  await expect(card).toContainText('Dual Caestus Fists')
  await expect(card).toContainText('2x Twin Neutronium Cascade Projectors')
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
  await screenshot(page, `telemon-dual.png`)

  let taken: string | undefined
  for (const { gun, swap } of swaps) {
    const before = await guestDraft(page)
    await loadout.getByRole('button', { name: `More ${swap}`, exact: true }).click()
    await expect(loadout.getByLabel(`${swap} count`, { exact: true })).toHaveText('1')
    // One gun at a time: the option holds one replacement, so taking another puts the last one down.
    if (taken) await expect(loadout.getByLabel(`${taken} count`, { exact: true })).toHaveText('0')
    // One of each, so the card names them without the count it gives a doubled weapon.
    await expect(card).toContainText(gun)
    await expect(card).not.toContainText(`2x ${gun}`)
    await expect(card).not.toContainText('Dual Caestus Fists')
    // The swap replaces one of the two projectors as well as the fists.
    await expect(card).toContainText('Twin Neutronium Cascade Projectors')
    await expect(card).not.toContainText('2x Twin Neutronium Cascade Projectors')
    await expect.poll(() => guestDraft(page)).not.toBe(before)
    taken = swap
  }
  await expectNoHorizontalOverflow(loadout)
  await screenshot(page, `telemon-gun.png`)
  await page.reload()
  await expect(card).toContainText('Iliastus Accelerator Culverin')
  await card.getByRole('button', { name: 'Telemon Heavy Dreadnought', exact: true }).click()
  await expect(loadout.getByLabel(`${taken} count`, { exact: true })).toHaveText('1')
  await loadout.getByRole('button', { name: `Fewer ${taken}`, exact: true }).click()
  await expect(card).toContainText('Dual Caestus Fists')
  await expect(card).toContainText('2x Twin Neutronium Cascade Projectors')
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await expect(loadout.getByRole('button', { name: /^More / })).toHaveCount(0)
  await chooseRosterAction(page, 'Export')
  const exported = page.getByRole('dialog', { name: 'Export roster' }).locator('pre')
  await expect(exported).toContainText('2x Twin Neutronium Cascade Projectors')
  await expect(exported).not.toContainText('Iliastus Accelerator Culverin')
})
