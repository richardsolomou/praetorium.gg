import { expect, test } from './test'
import { visitorSetup, chooseRosterAction, expectNoPageOverflow, chooseFaction, takeWargear } from './account'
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
  // VS Data prints each gun as one option that replaces the dual caestus fists and a projector, as the app does, so the
  // fists are what the Telemon carries until one is taken. Each option is in the fists' dropdown, named in full.
  const options = {
    'Adrathic Desolator': 'Adrathic Desolator and Caestus Fist',
    'Arachnus Storm Cannon': 'Arachnus Storm Cannon and Caestus Fist',
    'Iliastus Accelerator Culverin': 'Caestus Fist and Iliastus Accelerator Culverin',
  }
  const guns = Object.keys(options) as (keyof typeof options)[]
  const fists = 'Dual Caestus Fists and Twin Neutronium Cascade Projectors'
  const take = (name: string) => takeWargear(loadout, name)
  await loadout.getByRole('combobox', { name: `Change ${fists}`, exact: true }).click()
  for (const gun of guns) await expect(page.getByRole('option', { name: options[gun], exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card).toContainText('Dual Caestus Fists')
  await expect(card).toContainText('2x Twin Neutronium Cascade Projectors')
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
  await screenshot(page, `telemon-dual.png`)

  let taken: string | undefined
  for (const gun of guns) {
    const before = await guestDraft(page)
    await take(options[gun])
    // One gun at a time: the option holds one replacement, so taking another puts the last one down.
    if (taken) await expect(card).not.toContainText(taken)
    // One of each, so the card names them without the count it gives a doubled weapon.
    await expect(card).toContainText(gun)
    await expect(card).not.toContainText(`2x ${gun}`)
    await expect(card).not.toContainText('Dual Caestus Fists')
    // The swap replaces one of the two projectors as well as the fists.
    await expect(card).toContainText('Twin Neutronium Cascade Projectors')
    await expect(card).not.toContainText('2x Twin Neutronium Cascade Projectors')
    await expect.poll(() => guestDraft(page)).not.toBe(before)
    taken = gun
  }
  await expectNoHorizontalOverflow(loadout)
  await screenshot(page, `telemon-gun.png`)
  await page.reload()
  await expect(card).toContainText('Iliastus Accelerator Culverin')
  await card.getByRole('button', { name: 'Telemon Heavy Dreadnought', exact: true }).click()
  // Taking the fists back puts the gun down.
  await take(fists)
  await expect(card).toContainText('Dual Caestus Fists')
  await expect(card).toContainText('2x Twin Neutronium Cascade Projectors')
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await expect(loadout.getByRole('button', { name: /^More / })).toHaveCount(0)
  await chooseRosterAction(page, 'Export')
  const exported = page.getByRole('dialog', { name: 'Export roster' }).locator('pre')
  await expect(exported).toContainText('2× Twin Neutronium Cascade Projectors')
  await expect(exported).not.toContainText('Iliastus Accelerator Culverin')
})
