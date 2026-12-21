import { expect, type Page, test } from './test'
import { PHONE, retryUntilVisible } from './account'
import { guestDraft } from './storage'
import { screenshot } from './screenshots'

const DATASHEET = '/factions/necrons/datasheets/imotekh-the-stormlord'

/** Opens a datasheet and starts a roster from it, giving the unit's name as its page heading prints it. */
async function addFromDatasheet(page: Page, datasheet = DATASHEET) {
  await page.goto(datasheet)
  await page.waitForLoadState('networkidle')
  // Read before the setup dialog opens, which hides the page behind it.
  const name = (await page.getByRole('heading', { level: 1 }).first().textContent())?.trim() ?? ''
  await page.getByRole('button', { name: 'Add to roster', exact: true }).click()
  return name
}

/** Finishes the roster setup a datasheet's Add to roster opened, on a detachment and Take and Hold. */
async function createFromSetup(page: Page, detachment: string) {
  const setup = page.getByRole('dialog', { name: 'Create roster' })
  await setup.getByRole('button', { name: `Select ${detachment}`, exact: true }).click()
  await setup.getByRole('group', { name: 'Force disposition' }).getByRole('button', { name: 'Take and Hold', exact: true }).click()
  await setup.getByRole('button', { name: 'Create roster', exact: true }).click()
}

/** A reader of one datasheet reaches the builder with that unit, under the roster's own limits. */
test('a visitor starts a roster from a datasheet and is told when it cannot take another copy', async ({ page }) => {
  await addFromDatasheet(page)
  const setup = page.getByRole('dialog', { name: 'Create roster' })
  await expect(setup.getByRole('combobox', { name: 'Faction' })).toHaveText(/Necrons/)
  await createFromSetup(page, 'Awakened Dynasty')
  await expect(page).toHaveURL(/\/rosters\/[^/]+$/)
  await expect(page.locator('[data-unit]').filter({ hasText: 'Imotekh the Stormlord' })).toHaveCount(1)
  // Edits are kept once they settle, so leaving waits for the stored draft to hold the unit.
  await expect.poll(() => guestDraft(page)).toContain('"picks":[{')
  const mode = page.getByRole('group', { name: 'Roster mode' })
  await mode.getByRole('button', { name: 'Read', exact: true }).click()

  // A refused add leaves the list as it was being read.
  await addFromDatasheet(page)
  await page
    .getByRole('dialog', { name: 'Add Imotekh the Stormlord to a roster' })
    .getByRole('link', { name: /Your unsaved roster/ })
    .click()
  await expect(page.getByRole('alert').filter({ hasText: 'The unit was not added' })).toHaveText(
    'The unit was not added. Limit reached: 1 of 1 permitted copies in the roster.',
  )
  await expect(page.locator('[data-unit]').filter({ hasText: 'Imotekh the Stormlord' })).toHaveCount(1)
  await expect(mode.getByRole('button', { name: 'Read', exact: true })).toHaveAttribute('aria-pressed', 'true')

  // One the list takes switches it to Edit, so the new unit's size and wargear can be set. The link opens as a fresh
  // page, as in a new tab, where the add can come before hydration reads the stored Read.
  await addFromDatasheet(page, '/factions/necrons/datasheets/immortals')
  const toRoster = await page
    .getByRole('dialog', { name: 'Add Immortals to a roster' })
    .getByRole('link', { name: /Your unsaved roster/ })
    .getAttribute('href')
  await page.goto(toRoster ?? '')
  await expect(page.locator('[data-unit="Immortals"]')).toHaveCount(1)
  await expect(page.getByText('Switched to Edit to add Immortals', { exact: true })).toBeVisible()
  await expect(mode.getByRole('button', { name: 'Edit', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('a conditional core ability explains its grant first in the reference and roster', async ({ browser }) => {
  const unit = 'Daemon Prince of Nurgle'
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 667 } })
  const page = await context.newPage()
  await page.goto('/factions/death-guard/datasheets/daemon-prince-of-nurgle')

  const tooltip = page.getByRole('tooltip')
  const checkGrant = async () => {
    await expect(tooltip).toContainText(/\b3\b.*Death Guard Infantry.*Attached unit/is, { useInnerText: true })
    await expect(tooltip).toBeInViewport({ ratio: 0.99 })
  }
  await retryUntilVisible(tooltip, () => page.getByRole('button', { name: 'Lone Operative*', exact: true }).tap())
  await checkGrant()
  await page.getByRole('heading', { name: unit, exact: true }).tap()

  await page.getByRole('button', { name: 'Add to roster', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Create roster' })
  await setup.getByRole('button', { name: 'Select Champions of Contagion', exact: true }).click()
  await setup.getByRole('button', { name: 'Create roster', exact: true }).click()
  const row = page.locator(`[data-unit="${unit}"]`)
  await row.getByRole('button', { name: unit, exact: true }).click()
  await page.locator('aside[aria-label="Loadout"]').getByRole('button', { name: 'Lone Operative*', exact: true }).tap()
  await checkGrant()
})

test('a visitor who started a list at the end of a datasheet is offered it again on the home page', async ({ page }) => {
  await page.goto(DATASHEET)
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Add to a list', exact: true }).click()
  await createFromSetup(page, 'Awakened Dynasty')
  await expect(page.locator('[data-unit]').filter({ hasText: 'Imotekh the Stormlord' })).toHaveCount(1)
  await expect.poll(() => guestDraft(page)).toContain('"picks":[{')
  const draftUrl = page.url()

  await page.goto('/')
  await page.getByRole('link', { name: /Continue your Necrons list/ }).click()
  await expect(page).toHaveURL(draftUrl)
})

test('a visitor starts a roster from a faction page with that faction chosen', async ({ page }) => {
  await page.goto('/factions/necrons')
  const setup = page.getByRole('dialog', { name: 'Create roster' })
  await retryUntilVisible(setup, () => page.getByRole('button', { name: 'Start a roster', exact: true }).click())
  await expect(setup.getByRole('combobox', { name: 'Faction' })).toHaveText(/Necrons/)
})

test('a mission page opens a new roster setup on the rosters page', async ({ page }) => {
  await page.goto('/missions/chapter-approved-2026-2027')
  const setup = page.getByRole('dialog', { name: 'Create roster' })
  await retryUntilVisible(setup, () => page.getByRole('link', { name: 'Build a roster' }).click())
  await expect(page).toHaveURL(/\/rosters$/)
  await setup.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'New roster' })).toBeVisible()
  await expect(setup).toBeHidden()
})

test('a datasheet opens the simulator on the side the reader picks', async ({ page }) => {
  await page.goto(DATASHEET)
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Simulate' }).click()
  await page.getByRole('menuitem', { name: 'As defender' }).click()
  await expect(page.getByRole('combobox', { name: 'Defender unit', exact: true })).toHaveText(/Imotekh the Stormlord/)
  await expect(page.getByRole('combobox', { name: 'Attacker unit', exact: true })).toHaveText(/Choose a unit/)
  await expect(page).not.toHaveURL(/from=/)
})

test('Prosecutor Squad fixed weapons remain visible through resizing, reload and view', async ({ page }) => {
  const name = 'Prosecutor Squad'
  await page.setViewportSize({ width: 1440, height: 900 })
  await addFromDatasheet(page, '/factions/adeptus-custodes/datasheets/prosecutor-squad')
  await createFromSetup(page, 'Aquilan Shield')
  const card = page.locator(`[data-unit="${name}"]`)
  await card.getByRole('button', { name, exact: true }).click()
  // Building, each carried weapon is a row with its count; reading, its profile is headed with it.
  const ranged = page.getByLabel('Boltgun count', { exact: true })
  const stock = page.getByLabel('Gun Stock count', { exact: true })
  await expect(ranged).toBeVisible()
  await expect(stock).toBeVisible()
  await screenshot(page, 'prosecutor-squad-editor.png')
  await expect(ranged).toHaveText('4')
  await expect(stock).toHaveText('4')
  await page.getByRole('button', { name: `More models in ${name}`, exact: true }).click()
  await expect(page.getByLabel(`${name} models`, { exact: true })).toHaveText('5')
  await expect(ranged).toHaveText('5')
  await expect(stock).toHaveText('5')
  await expect.poll(() => guestDraft(page)).toContain('"adeptus-custodes.prosecutor-squad.prosecutors":5')
  await page.setViewportSize(PHONE)
  await expect(ranged).toBeVisible()
  await expect(stock).toBeVisible()
  await page.getByRole('button', { name: 'Back to roster', exact: true }).click()
  await page.reload()
  await card.getByRole('button', { name, exact: true }).click()
  await expect(ranged).toHaveText('5')
  await expect(stock).toHaveText('5')
  await page.getByRole('button', { name: 'Back to roster', exact: true }).click()
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await card.getByRole('button', { name, exact: true }).click()
  await expect(page.getByRole('heading', { name: '5× Boltgun', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '5× Gun Stock', exact: true })).toBeVisible()
})

test(`Eradicator melta profiles remain visible through reload and view`, async ({ page }) => {
  // As its source spells it: BSData's Eradicator Squad with Melta Rifles, VS Data's with melta rifles.
  const name = await addFromDatasheet(page, '/factions/space-marines/datasheets/eradicator-squad-with-melta-rifles')
  expect(name).toMatch(/^Eradicator Squad with melta rifles$/i)
  await createFromSetup(page, 'Assault Brethren')
  const card = page.locator(`[data-unit="${name}"]`)
  await card.getByRole('button', { name, exact: true }).click()
  const rifles = page.getByRole('listitem', { name: /Melta rifle/i }).first()
  const multi = page.getByRole('listitem', { name: /Multi-melta/i }).first()
  await expect(rifles.getByText('HUNTER:Monster/Vehicle', { exact: true })).toBeVisible()
  await expect(multi.getByText('HUNTER:Monster/Vehicle', { exact: true })).toBeVisible()
  await expect(rifles.getByText('2 profiles', { exact: true })).toBeVisible()
  await expect(multi.getByText('2 profiles', { exact: true })).toBeVisible()
  await screenshot(rifles, 'melta-rifle-editor.png')
  await screenshot(multi, 'multi-melta-editor.png')
  await expect.poll(() => guestDraft(page)).toContain('"picks":[{')
  await page.reload()
  await card.getByRole('button', { name, exact: true }).click()
  await expect(rifles.getByText('HUNTER:Monster/Vehicle', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await card.getByRole('button', { name, exact: true }).click()
  const viewedRifles = page.getByRole('region', { name: /Melta rifle profiles/i })
  await expect(viewedRifles.getByText('HUNTER:Monster/Vehicle', { exact: true }).first()).toBeVisible()
})
