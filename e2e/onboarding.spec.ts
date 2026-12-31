import { necronsOfficial } from '../src/core/rosterText.necrons.fixture'
import { expect, test, type Page } from './test'
import { ROSTER_WIDE } from './builder.harness'
import {
  attachRoster,
  beginBattle,
  chooseUnit,
  createBattle,
  createRoster,
  signUpThroughForm,
  takeTheTurn,
  uniqueName,
  waitForRosterSave,
  makeWarlord,
  playBothSides,
  desktopContext,
  buildFaction,
  pressBattleSize,
  pressDetachments,
  retryUntilVisible,
} from './account'
import { screenshot } from './screenshots'

const prompt = (page: Page) => page.getByRole('note', { name: 'Getting started' })

/** Starts a guide from the question-mark button on its own page. */
async function launch(page: Page, path: string, guide: string) {
  if (new URL(page.url()).pathname !== path) await page.goto(path)
  await page.getByRole('button', { name: guide, exact: true }).click()
}

async function next(page: Page, title: string) {
  await expect(prompt(page).getByRole('heading', { name: title, exact: true })).toBeVisible()
  await prompt(page).getByRole('button', { name: 'Next', exact: true }).click()
}

async function army(page: Page, name?: string) {
  const created = await createRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force', name })
  await page.getByLabel('Add a unit').fill('Captain')
  await waitForRosterSave(page, () => page.getByRole('button', { name: 'Add Captain', exact: true }).click())
  await page.locator('[data-unit="Captain"]').click()
  await makeWarlord(page, 'Captain')
  return created
}

async function practiceBattleGuide(page: Page, name: string) {
  await page.goto('/battles')
  await launch(page, '/battles', 'Battle guide')
  await expect(prompt(page)).toContainText('Open a table')
  await createBattle(page)
  // Nothing in setup is required, so the guide points at the list once and then at the button that starts the battle.
  await next(page, 'Fill in what you like')
  await playBothSides(page)
  await attachRoster(page, name)
  await attachRoster(page, name, { side: 1 })
  await expect(prompt(page)).toContainText('Start when you are ready')
  await expect(page.locator('[data-start-battle]')).not.toContainText('Dealing')
  await beginBattle(page)
  // The opening hand can arrive just after the battle starts, so the turn waits for it or the command phase.
  await expect(
    page
      .getByRole('dialog', { name: /secondary missions$/ })
      .or(page.getByRole('heading', { name: 'command phase' }))
      .first(),
  ).toBeVisible()
  await takeTheTurn(page)
  await next(page, 'Follow the score')
  await next(page, 'Advance phases and undo')
  await expect(page.locator('[data-onboarding="battle-live-side"]')).toBeVisible()
  await next(page, 'Use your army and mission controls')
  await expect(page.locator('[data-onboarding="battle-live-options"]')).toBeVisible()
  await next(page, 'Reminders and battle options')
  await expect(page.locator('[data-onboarding="battle-live-report"]')).toBeVisible()
  await expect(prompt(page)).toContainText('Read the battle back')
  await prompt(page).getByRole('button', { name: 'Finish tour' }).click()
  await expect(prompt(page)).toBeHidden()
  await screenshot(page, 'battle-help.png')
}

test(`the simulator guide finishes and stays closed after a reload`, async ({ page }) => {
  await signUpThroughForm(page, uniqueName('Simulator Guide'))
  await launch(page, '/simulator', 'First matchup guide')
  await expect(prompt(page)).toContainText('Choose an attacker')
  await chooseUnit(page, 'Attacker', 'Space Marines', 'Intercessor Squad')
  await expect(prompt(page)).toContainText('Choose a defender')
  await chooseUnit(page, 'Defender', 'Tyranids', 'Termagants')
  await expect(prompt(page)).toContainText('Read the odds')
  await screenshot(page, 'simulator-guide.png')
  await next(page, 'Read the odds')
  await next(page, 'Compare wargear')
  await expect(prompt(page)).toContainText('Optimize the loadout')
  await prompt(page).getByRole('button', { name: 'Finish tour' }).click()
  await expect(prompt(page)).toBeHidden()
  await page.reload()
  await expect(page.getByRole('button', { name: 'First matchup guide', exact: true })).toBeVisible()
  await expect(prompt(page)).toBeHidden()
})

for (const signedIn of [false, true]) {
  test(`import guidance starts without an army and follows review for ${signedIn ? 'an account' : 'a visitor'}`, async ({ page }) => {
    await page.setViewportSize({ width: signedIn ? 1440 : 390, height: 900 })
    if (signedIn) await signUpThroughForm(page, uniqueName('Import Guide'))
    else await page.goto('/')
    await page.goto('/rosters')
    await page.getByRole('button', { name: 'Import roster', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Import roster', exact: true })
    await dialog.getByRole('button', { name: 'Import guide', exact: true }).click()
    await expect(prompt(page)).toContainText('Paste your army')
    await dialog.getByLabel('Roster text, share links or exchange code').fill('not an army export')
    await dialog.getByRole('button', { name: 'Import pasted roster' }).click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await expect(prompt(page)).toContainText('Paste your army')
    await dialog.getByLabel('Roster text, share links or exchange code').fill(necronsOfficial)
    await dialog.getByRole('button', { name: 'Import pasted roster' }).click()
    await expect(prompt(page)).toContainText('Check what matched')
    await dialog.getByRole('button', { name: 'Edit pasted text' }).click()
    await expect(prompt(page)).toContainText('Paste your army')
    await dialog.getByRole('button', { name: 'Import pasted roster' }).click()
    await expect(prompt(page)).toContainText('Check what matched')
    // The export comes from an older build of the official app's data than the rules, so the review checks its units but
    // not their prices, and every entry matches.
    await dialog.getByRole('button', { name: signedIn ? 'Import roster' : 'Open imported draft', exact: true }).click()
    await expect(page.locator('[data-unit]')).toHaveCount(7)
    await expect(prompt(page)).toContainText('Your imported army')
    await prompt(page).getByRole('button', { name: 'Finish tour' }).click()
    await expect(prompt(page)).toBeHidden()
    if (!signedIn) {
      await page.goto('/rosters')
      await page.getByRole('button', { name: 'Build guide', exact: true }).click()
      await expect(prompt(page)).toContainText('Your roster')
      await expect(page.locator('[data-unit]')).toHaveCount(7)
      await prompt(page).getByRole('button', { name: 'Finish tour' }).click()
      await page.getByRole('button', { name: 'Save roster', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Save your roster' })).toBeVisible()
      await expect(page.getByText('Until saving succeeds, the draft stays on this device.', { exact: false })).toBeVisible()
      await screenshot(page, 'guest-save-guidance.png')
    }
  })
}

test('the practice battle guide follows setup into live play', async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await signUpThroughForm(page, uniqueName('Battle Guide'))
  const name = await army(page)
  // A phone moves the live steps' anchors behind its tabs, which a desktop shows all at once.
  await page.setViewportSize({ width: 390, height: 900 })
  await practiceBattleGuide(page, name)
})

test('the first-army guide stops after adding a unit', async ({ page }) => {
  await page.setViewportSize(desktopContext.viewport)
  await signUpThroughForm(page, uniqueName('First Army Guide'))
  await launch(page, '/rosters', 'Build guide')
  await page.getByRole('link', { name: 'New roster', exact: true }).click()
  await expect(prompt(page)).toContainText('Choose the army')
  await buildFaction(page, 'Space Marines')
  for (const width of [1440, ROSTER_WIDE]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(prompt(page)).toContainText('Pick a detachment')
  }
  await page.setViewportSize(desktopContext.viewport)
  await pressDetachments(page, 'Gladius Task Force')
  await expect(prompt(page)).toContainText('Set the battle size')
  await waitForRosterSave(page, () => pressBattleSize(page, /^Onslaught/))
  await next(page, 'The unit picker')
  await page.getByLabel('Add a unit').fill('Captain')
  await next(page, 'Find a unit fast')
  await waitForRosterSave(page, () => page.getByRole('button', { name: 'Add Captain', exact: true }).click())
  await page.getByLabel('Add a unit').fill('Intercessor Squad')
  await expect(prompt(page)).toContainText('Your roster')
  const addBodyguard = page.getByRole('button', { name: 'Add Intercessor Squad', exact: true })
  const bodyguardReceivesPointer = () =>
    addBodyguard.evaluate((button) => {
      const { x, y, width: buttonWidth, height } = button.getBoundingClientRect()
      return button.contains(document.elementFromPoint(x + buttonWidth / 2, y + height / 2))
    })
  for (const width of [ROSTER_WIDE, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(addBodyguard).toBeEnabled()
    await expect.poll(bodyguardReceivesPointer).toBe(true)
  }
  await waitForRosterSave(page, () => addBodyguard.click())
  await page.setViewportSize({ width: 1100, height: 900 })
  await page.getByRole('button', { name: 'Add units', exact: true }).click()
  await page.getByLabel('Add a unit').fill('Intercessor Squad')
  const drawer = page.getByRole('dialog', { name: 'Add units', exact: true })
  await expect.poll(async () => (await drawer.boundingBox())?.x ?? -1).toBe(0)
  const pickerRow = page.locator('[data-picker-unit="Intercessor Squad"]')
  await expect.poll(async () => (await pickerRow.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(0)
  await expect
    .poll(async () => {
      const box = await pickerRow.boundingBox()
      return box ? box.x + box.width : Infinity
    })
    .toBeLessThanOrEqual(1100)
  await expect(addBodyguard).toBeEnabled()
  await expect.poll(bodyguardReceivesPointer).toBe(true)
  await addBodyguard.click({ trial: true })
  await waitForRosterSave(page, () => addBodyguard.click())
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.setViewportSize(desktopContext.viewport)
  await expect(prompt(page)).toContainText('Your roster')
  await prompt(page).getByRole('button', { name: 'Finish tour' }).click()
  await expect(prompt(page)).toBeHidden()
})

// One guide runs on a phone, where its anchors move into the application's own navigation.
test('the group guide follows creation onto the new group', async ({ page }) => {
  await signUpThroughForm(page, uniqueName('Group Guide'))
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/friends')
  const create = page.getByRole('dialog', { name: 'Who do you play with?' })
  await retryUntilVisible(create, () => page.getByRole('button', { name: 'New group', exact: true }).click({ timeout: 1_000 }))
  await create.getByRole('button', { name: 'Group guide', exact: true }).click()
  await create.getByLabel('Name (optional)').fill(uniqueName('Guided group'))
  await expect(prompt(page)).toContainText('Pick who is in it')
  await page.locator('[data-onboarding="group-create"]').click()
  await expect(page).toHaveURL(/\/groups\/[^/]+$/)
  await next(page, 'Who is here')
  await expect(prompt(page)).toContainText('Play together')
  await prompt(page).getByRole('button', { name: 'Finish tour' }).click()
  await expect(prompt(page)).toBeHidden()
})

test('the friend guide on a phone opens and closes the sheet its steps are in', async ({ page }) => {
  await signUpThroughForm(page, uniqueName('Friend Guide'))
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/friends')
  const sheet = page.getByRole('dialog', { name: 'Add a friend', exact: true })
  await retryUntilVisible(sheet, () => page.getByRole('button', { name: 'Add friend', exact: true }).click({ timeout: 1_000 }))
  await sheet.getByRole('button', { name: 'Friend guide', exact: true }).click()
  await next(page, 'Find a player')
  await expect(sheet).toHaveCount(0)
  // Nobody has asked, so the step about requests is passed over.
  await next(page, 'Who you can play')
  await expect(sheet.getByRole('button', { name: 'Create invite link' })).toBeVisible()
  await prompt(page).getByRole('button', { name: 'Finish tour' }).click()
  await expect(prompt(page)).toBeHidden()
})

test('reference help stays on the current page', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/factions')
    await page.getByRole('button', { name: 'Search help', exact: true }).click()
    await expect(prompt(page)).toContainText('Search everything')
    await expect(page).toHaveURL(/\/factions$/)
    await expect(page.locator('[data-onboarding="global-search"][data-onboarding-active="true"]')).toBeVisible()
    await prompt(page).getByRole('button', { name: 'Finish tour' }).click()
    await expect(prompt(page)).toBeHidden()
  }
})
