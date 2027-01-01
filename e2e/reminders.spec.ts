import { expect, test, type Page } from './test'
import { attach, expectNoHorizontalOverflow } from './builder.harness'
import {
  advance,
  chooseBattlefield,
  drawPrompt,
  seededRoster,
  desktopContext,
  beginBattle,
  setupBattle,
  signUp,
  takeTheTurn,
  uniqueName,
  waitForRosterSave,
  takeWargear,
  makeWarlord,
  saveAlert,
  expectNoPageOverflow,
  addUnit,
  practiceBattle,
  PHONE,
  startBattle,
  openUnits,
  attachRoster,
  createBattle,
  openFieldedUnit,
} from './account'
import {
  battleCommands,
  battleIdFor,
  battleLog,
  expectWorkSynced,
  lastPathSegment,
  productOperator,
  seedRoster,
  userIdFor,
} from './storage'
import { screenshot } from './screenshots'
import { catalogue as catalogueDirectory } from './stackEnv'
import { loadSnapshot } from '../scripts/lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, unitNamed } from '../scripts/lib/vsSnapshotPicks'
import { vsRecordFactsOf } from '../src/shared/vsDataLegality'

/** The page fits at desktop and phone widths, leaving the viewport at the phone's. */
async function fitsBothWidths(page: Page) {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expectNoPageOverflow(page)
  }
}

/** Turns off the battle's action reminders from its options menu. */
async function turnOffActionReminders(page: Page) {
  await page.getByRole('button', { name: 'Battle options' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Action reminders' }).click()
  await page.keyboard.press('Escape')
}

/** Adds a Warlord Plasmancer to the open roster, leading Immortals, and leaves its loadout open. */
async function addPlasmancer(page: Page) {
  await addUnit(page, 'Plasmancer')
  await page
    .getByRole('button', { name: /^Plasmancer/ })
    .first()
    .click()
  await makeWarlord(page, 'Plasmancer')
  // A Support unit must join a Bodyguard unit for the list to be legal to field.
  await addUnit(page, 'Immortals')
  await waitForRosterSave(page, () => attach(page, 'Plasmancer', 'Immortals'))
}

async function startReminderBattle(page: Page, roster: string, firstSide?: string) {
  await practiceBattle(page, roster)
  await chooseBattlefield(page)
  await expect(page.locator('[data-start-battle]')).not.toContainText('Dealing')
  await beginBattle(page, firstSide)
}

/** Ends the first player's turn, then the second's up to its Fight phase, straight in the log. */
async function playToFight(log: Awaited<ReturnType<typeof battleLog>>, phasesLeft: number) {
  for (let phase = 0; phase < phasesLeft; phase += 1) await log.append(log.first, { kind: 'advance' })
  await log.append(log.second, { kind: 'settle-opponent-turn' })
  for (let phase = 0; phase < 4; phase += 1) await log.append(log.second, { kind: 'advance' })
}

test('roster reminders cover selected rules and advances from another device', async ({ browser }) => {
  test.setTimeout(180_000)
  const page = await (await browser.newContext(desktopContext)).newPage()
  const opponent = await (await browser.newContext(desktopContext)).newPage()
  const opponentName = uniqueName('Reminder opponent')
  await signUp(opponent, opponentName)
  const opponentRoster = await seededRoster(opponent, {
    faction: 'Death Guard',
    detachment: 'Shamblerot Vectorium',
    name: 'Reminder opponent test',
  })
  await signUp(page, uniqueName('Reminder player'))
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Reminder test' })

  await addPlasmancer(page)
  const plasmancer = page.locator('[data-unit="Plasmancer"]')

  const enhancements = page.getByRole('group', { name: 'Plasmancer Enhancements' })
  await waitForRosterSave(page, () => enhancements.getByRole('button', { name: 'Select Nether-realm Casket' }).click())
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(enhancements)
  await page.setViewportSize(desktopContext.viewport)
  const enhancementAlert = enhancements.getByLabel('Set alert for Nether-realm Casket')
  await enhancementAlert.hover()
  await expect(page.getByRole('tooltip')).toHaveText('Set alert for Nether-realm Casket')
  await enhancementAlert.click()
  await expect(page.getByRole('dialog', { name: 'Nether-realm Casket' })).toBeVisible()
  await page.getByRole('dialog', { name: 'Nether-realm Casket' }).getByRole('button', { name: 'Cancel' }).click()

  await page.getByLabel('Set alert for Living Lightning').click()

  const editor = page.getByRole('dialog', { name: 'Living Lightning' })
  await expect(editor).toBeVisible()
  await expect(editor.getByText('Alert: Start of your Shooting phase')).toBeVisible()
  await saveAlert(editor, 'Living Lightning')
  await expect(plasmancer.getByLabel('1 alert set for Plasmancer')).toBeVisible()
  await page.getByLabel('Edit alert for Living Lightning').click()
  await editor.getByRole('button', { name: 'Add trigger' }).click()
  await editor.getByRole('combobox', { name: 'When' }).nth(1).click()
  await page.getByRole('option', { name: 'Start of phase' }).click()
  await editor.getByRole('combobox', { name: 'Phase' }).nth(1).click()
  await page.getByRole('option', { name: 'Fight' }).click()
  await editor.getByRole('combobox', { name: 'Whose turn' }).nth(1).click()
  await page.getByRole('option', { name: 'Either turn' }).click()
  await expect(editor.getByText('Alert: Start of either Fight phase')).toBeVisible()
  await saveAlert(editor, 'Living Lightning')
  await expect(plasmancer.getByLabel('2 alerts set for Plasmancer')).toBeVisible()
  await page.getByLabel('Edit alert for Living Lightning').click()
  await editor.getByRole('button', { name: 'Add trigger' }).click()
  await editor.getByRole('combobox', { name: 'When' }).nth(2).click()
  await page.getByRole('option', { name: 'End of phase' }).click()
  await editor.getByRole('combobox', { name: 'Phase' }).nth(2).click()
  await page.getByRole('option', { name: 'Movement' }).click()
  await editor.getByRole('combobox', { name: 'Whose turn' }).nth(2).click()
  await page.getByRole('option', { name: 'Your turn' }).click()
  await expect(editor.getByText('Alert: End of your Movement phase')).toBeVisible()

  await page.setViewportSize(PHONE)
  await expect(editor).toBeVisible()
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(editor)
  await editor.getByRole('button', { name: 'Save alert' }).scrollIntoViewIfNeeded()
  await expect(editor.getByRole('button', { name: 'Save alert' })).toBeVisible()
  await page.setViewportSize(desktopContext.viewport)

  await saveAlert(editor, 'Living Lightning')
  await expect(plasmancer.getByLabel('3 alerts set for Plasmancer')).toBeVisible()
  await expect(page.getByRole('button', { name: /all alerts/i })).toHaveCount(0)
  await page.reload()
  await expect(page.locator('[data-unit="Plasmancer"]').getByLabel('3 alerts set for Plasmancer')).toBeVisible()

  await setupBattle(page, opponent, {
    hostRoster: roster,
    guestRoster: opponentRoster,
    openingSecondaries: ['Cleanse', 'Assassination'],
  })

  await page.getByRole('button', { name: 'Battle options' }).click()
  const actionReminders = page.getByRole('menuitemcheckbox', { name: 'Action reminders' })
  await expect(actionReminders).toHaveAttribute('aria-checked', 'true')
  await actionReminders.click()
  await page.reload()
  await page.getByRole('button', { name: 'Battle options' }).click()
  await expect(actionReminders).toHaveAttribute('aria-checked', 'false')
  await actionReminders.click()
  await page.keyboard.press('Escape')
  await expect(actionReminders).toBeHidden()
  await page.setViewportSize(PHONE)
  await page.getByRole('tab', { name: 'Battle', exact: true }).click()
  await page.getByRole('button', { name: 'Battle options' }).click()
  await expect(actionReminders).toBeVisible()
  await expectNoPageOverflow(page)
  await page.keyboard.press('Escape')
  await expect(actionReminders).toBeHidden()
  await page.setViewportSize(desktopContext.viewport)
  await advance(page, { dismissReminders: false })
  await expect(opponent.getByRole('heading', { name: 'movement phase' })).toBeVisible()
  // The phase ends while the player is away from the battle, and its alert waits for their return.
  const battle = page.url()
  await page.goto('/')
  await advance(opponent, { dismissReminders: false })
  await expect(opponent.getByRole('heading', { name: 'shooting phase' })).toBeVisible()
  await page.goto(battle)

  const reminder = page.getByRole('dialog', { name: 'Battle reminder' })
  await expect(reminder).toContainText('End of your Movement phase')
  await reminder.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await expect(reminder).toContainText('Living Lightning')
  await expect(reminder.getByRole('heading', { name: 'Cleanse', exact: true })).toBeVisible()
  await expect(reminder).toContainText('Start of your Shooting phase')
  await screenshot(reminder, 'cleanse-shooting.png')
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(reminder)
  const hide = reminder.getByRole('button', { name: 'Hide Living Lightning for a period' })
  const dismiss = reminder.getByRole('button', { name: 'Dismiss', exact: true })
  await expect(hide).toBeVisible()
  await expect(dismiss).toBeVisible()
  expect((await hide.boundingBox())?.height).toBe((await dismiss.boundingBox())?.height)
  await page.setViewportSize(desktopContext.viewport)
  await hide.click()
  await page.getByRole('menuitem', { name: 'This turn' }).click()
  await expect(reminder.getByRole('heading', { name: 'Cleanse', exact: true })).toBeVisible()
  // An action's reminder closes on its own once the other device ends the phase it starts in.
  await advance(opponent)
  await expect(page.getByRole('heading', { name: 'charge phase' })).toBeVisible()
  await expect(reminder).toBeHidden()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'charge phase' })).toBeVisible()

  await advance(page, { dismissReminders: false })
  await expect(page.getByRole('heading', { name: 'fight phase' })).toBeVisible()
  await expect(reminder).toBeHidden()
  await expectWorkSynced(page)
  // The opponent's Fight phase starts and ends while the player is away, and its start alert waits for their return.
  await page.goto('/')
  await playToFight(await battleLog(opponent), 2)
  await opponent.reload()
  await advance(opponent)
  await expect(opponent.getByRole('heading', { name: 'end phase' })).toBeVisible()
  await page.goto(battle)
  await expect(reminder).toContainText("Start of opponent's Fight phase")

  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(reminder)

  const opponentReminder = opponent.getByRole('dialog', { name: 'Battle reminder' })
  while (await opponentReminder.isVisible()) {
    await opponentReminder.getByRole('button', { name: 'Dismiss', exact: true }).click()
  }
  await openUnits(opponent, 0, roster)
  await opponent.locator('[data-army-roster] [data-unit="Plasmancer"]').getByRole('button', { name: 'Mark Plasmancer destroyed' }).click()
  await expect(reminder).toBeHidden()
})

// roundReminderMoment in reminders.test.ts places the boundaries for either first side.
test('round alerts fire once at both boundaries when your opponent takes the first turn', async ({ page }) => {
  const playerName = uniqueName('Round alerts')
  await signUp(page, playerName)
  const roster = await seededRoster(page, { faction: 'Aeldari', detachment: 'Warhost', name: 'Battle Focus alerts' })
  await waitForRosterSave(page, () => page.getByRole('button', { name: 'Add Asurmen', exact: true }).first().click())
  await page.locator('[data-unit="Asurmen"]').getByRole('button', { name: 'Asurmen', exact: true }).click()
  await page.getByLabel('Set alert for Battle Focus').click()
  const editor = page.getByRole('dialog', { name: 'Battle Focus', exact: true })
  await expect(editor.getByText('Alert: Start of round', { exact: true })).toBeVisible()
  await expect(editor.getByText('Alert: End of round', { exact: true })).toBeVisible()
  await expect(editor.getByRole('combobox', { name: 'Phase' }).first()).toBeDisabled()
  await expect(editor.getByRole('combobox', { name: 'Whose turn' }).first()).toBeDisabled()
  await editor.getByRole('combobox', { name: 'When' }).first().click()
  await page.getByRole('option', { name: 'Start of turn', exact: true }).click()
  await expect(editor.getByRole('combobox', { name: 'Whose turn' }).first()).toBeEnabled()
  await editor.getByRole('combobox', { name: 'When' }).first().click()
  await page.getByRole('option', { name: 'Start of round', exact: true }).click()
  await fitsBothWidths(page)
  await page.setViewportSize(desktopContext.viewport)
  await saveAlert(editor, 'Battle Focus')
  await page.reload()
  await page.locator('[data-unit="Asurmen"]').getByRole('button', { name: 'Asurmen', exact: true }).click()
  await page.getByLabel('Edit alert for Battle Focus').click()
  await expect(editor.getByText('Alert: Start of round', { exact: true })).toBeVisible()
  await expect(editor.getByText('Alert: End of round', { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click()

  await startReminderBattle(page, roster, roster)

  // The round's alert waits behind the opening hand rather than covering it.
  const reminder = page.getByRole('dialog', { name: 'Battle reminder', exact: true })
  await expect(drawPrompt(page)).toBeVisible()
  await expect(reminder).toBeHidden()
  await takeTheTurn(page)
  await expect(reminder.getByText('Start of round', { exact: true })).toBeVisible()
  await expect(reminder.getByRole('heading', { name: 'Battle Focus', exact: true })).toBeVisible()
  await fitsBothWidths(page)
  await page.setViewportSize(desktopContext.viewport)
  await reminder.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'command phase' })).toBeVisible()
  await expect(reminder).toBeHidden()
  await turnOffActionReminders(page)
  await expectWorkSynced(page)
  await playToFight(await battleLog(page), 6)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'fight phase' })).toBeVisible()
  await expect(reminder).toBeHidden()
  await advance(page, { dismissReminders: false })
  await expect(reminder.getByText('End of round', { exact: true })).toBeVisible()
  await reminder.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await page.reload()
  await expect(reminder).toBeHidden()
  await page.getByRole('button', { name: 'Undo latest action', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'fight phase' })).toBeVisible()
  await advance(page, { dismissReminders: false })
  await expect(reminder.getByText('End of round', { exact: true })).toBeVisible()
  await reminder.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await advance(page, { dismissReminders: false })
  await takeTheTurn(page)
  await expect(reminder.getByText('Start of round', { exact: true })).toBeVisible()
  await expect(page.locator('[data-stat="round"]')).toHaveText('2')
})

test('a start-of-phase alert shows again after undoing back into its phase', async ({ page }) => {
  await signUp(page, uniqueName('Undo alerts'))
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Undo alerts' })
  await addPlasmancer(page)
  await page.getByLabel('Set alert for Living Lightning').click()
  await saveAlert(page.getByRole('dialog', { name: 'Living Lightning' }), 'Living Lightning')

  await practiceBattle(page, roster)
  await startBattle(page)
  await turnOffActionReminders(page)
  await advance(page, { dismissReminders: false })
  await advance(page, { dismissReminders: false })
  const reminder = page.getByRole('dialog', { name: 'Battle reminder', exact: true })
  await expect(reminder.getByRole('heading', { name: 'Living Lightning', exact: true })).toBeVisible()
  await reminder.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await advance(page, { dismissReminders: false })
  await expect(page.getByRole('heading', { name: 'charge phase' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo latest action', exact: true }).click()

  await expect(reminder.getByRole('heading', { name: 'Living Lightning', exact: true })).toBeVisible()
  await page.setViewportSize(PHONE)
  const hide = reminder.getByRole('button', { name: 'Hide Living Lightning for a period' })
  const dismiss = reminder.getByRole('button', { name: 'Dismiss', exact: true })
  await expect(hide).toBeVisible()
  await expect(dismiss).toBeVisible()
  expect((await hide.boundingBox())?.height).toBe((await dismiss.boundingBox())?.height)
  await dismiss.click()
  await page.setViewportSize(desktopContext.viewport)
  await expect(page.getByRole('heading', { name: 'shooting phase' })).toBeVisible()
})

test('a parked Kaptaris reminder accepts a unit choice and holds the phase until answered', async ({ page, context }) => {
  test.setTimeout(120_000)
  // Keep the command online so a failed send exercises the retry in the tracker.
  await context.route('**/offline-reference*', (route) => route.abort('internetdisconnected'))
  const { email } = await signUp(page, uniqueName('Shadowkeeper'))
  const { catalogue } = loadSnapshot(catalogueDirectory)
  const name = 'Shadowkeepers'
  const unit = 'Custodian Guard Sodality'
  const ability = 'Favoured Ka’tah: Kaptaris'
  const ruleRecord = 'ability:adeptus-custodes.martial-katah'
  const catalogueId = bookNamed(catalogue, 'Imperium - Adeptus Custodes')
  const detachment = catalogue.detachments.get(catalogueId)!.options.find((each) => each.name === name)!
  const detachmentIds = [detachment.id]
  const pick = firstPick(catalogue, { catalogueId, detachmentIds }, unitNamed(catalogue, catalogueId, unit))
  const alert = vsRecordFactsOf(catalogue, 'ability:adeptus-custodes.shadowkeepers.favoured-katah-kaptaris')?.reminder
  if (!alert) throw new Error('The catalogue is missing the Kaptaris reminder')
  const operator = await productOperator()
  await operator.saveAbilityReminder(
    await userIdFor(email),
    { key: `detachment:${detachment.id}/favoured-katah-kaptaris`, ability, description: '', timings: alert.timings },
    Date.now(),
  )
  const setup = { automaticName: false, limit: 1000 }
  await seedRoster(email, {
    ...setup,
    name,
    catalogueId,
    detachmentId: JSON.stringify(detachmentIds),
    disposition: 'take-and-hold',
    picks: JSON.stringify([pick]),
  })
  const opponent = 'Necrons'
  const opponentId = bookNamed(catalogue, 'Xenos - Necrons')
  const enemy = catalogue.detachments.get(opponentId)!.options.find((each) => each.name === 'Awakened Dynasty')!
  await seedRoster(email, {
    ...setup,
    name: opponent,
    catalogueId: opponentId,
    detachmentId: JSON.stringify([enemy.id]),
    disposition: 'reconnaissance',
    picks: '[]',
  })
  await createBattle(page, { practice: true, manual: true })
  await attachRoster(page, name)
  await attachRoster(page, opponent, { side: 1 })
  await beginBattle(page)
  for (let phase = 0; phase < 4; phase++) await advance(page, { dismissReminders: false })

  const fight = page.getByRole('button', { name: 'End the fight phase', exact: true })
  const reminder = page.getByRole('dialog', { name: 'Battle reminder', exact: true })
  const condition = 'If the unit picked Kaptaris'
  const resume = page.getByRole('button', { name: 'Return to prompt', exact: true })
  const openChoice = async (option: string) => {
    await reminder.getByRole('button', { name: 'Minimize dialog', exact: true }).click()
    await expect(fight).toBeDisabled()
    const sheet = await openFieldedUnit(page, name, unit)
    return sheet.getByRole('button', { name: option, exact: true })
  }
  const closeUnits = async () => {
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-army-roster]')).toBeHidden()
  }
  await expect(reminder).toContainText(condition)
  const kaptaris = await openChoice('Kaptaris')
  const rpc = '**/_serverFn/**'
  await page.route(rpc, (route) =>
    route.request().postData()?.includes('use-army-choice') ? route.abort('internetdisconnected') : route.continue(),
  )
  await kaptaris.click()
  await expect(page.getByText('Check your connection and try again.', { exact: true })).toBeVisible()
  await expect(kaptaris).toHaveAttribute('aria-pressed', 'false')
  await page.unroute(rpc)
  await kaptaris.click()
  const battle = await battleIdFor(lastPathSegment(page.url()))
  const lastPick = async () => (await battleCommands(battle)).findLast(({ body }) => body.kind === 'use-army-choice')?.body
  await expect.poll(lastPick).toMatchObject({ ruleRecord, unitOptionId: 'kaptaris' })
  await closeUnits()
  await resume.click()
  await expect(reminder).toContainText(ability)
  await expect(reminder).not.toContainText(condition)

  const alternative = await openChoice('Dacatarai')
  await alternative.click()
  await expect.poll(lastPick).toMatchObject({ ruleRecord, unitOptionId: 'dacatarai' })
  await closeUnits()
  await expect(resume).toBeHidden()
  await expect(fight).toBeEnabled()
  await page.getByRole('button', { name: 'Undo latest action', exact: true }).click()
  await expect(reminder).toContainText(ability)
  await expect(reminder).not.toContainText(condition)

  const clear = await openChoice('Kaptaris')
  await clear.click()
  await expect.poll(lastPick).toMatchObject({ ruleRecord, unitOptionId: null })
  await closeUnits()
  await resume.click()
  await expect(reminder).toContainText(condition)
  await reminder.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await expect(fight).toBeEnabled()
})

test('a detachment rule alert covers the whole army', async ({ page }) => {
  await signUp(page, uniqueName('Detachment alerts'))
  await seededRoster(page, { faction: 'Necrons', detachment: 'Cursed Legion', name: 'Detachment rule alerts' })
  await waitForRosterSave(page, () => page.getByRole('button', { name: 'Add Skorpekh Lord', exact: true }).first().click())
  await waitForRosterSave(page, () => page.getByRole('button', { name: 'Add Immortals', exact: true }).first().click())
  await page.locator('[data-unit="Skorpekh Lord"]').getByRole('button', { name: 'Skorpekh Lord', exact: true }).click()
  await page.getByLabel('Set alert for Cold Fervour').click()
  const editor = page.getByRole('dialog', { name: 'Cold Fervour', exact: true })
  await editor.getByRole('combobox', { name: 'When' }).first().click()
  await page.getByRole('option', { name: 'Start of round', exact: true }).click()
  await saveAlert(editor, 'Cold Fervour')
  await page.reload()
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(page.getByLabel('Edit alert for Cold Fervour')).toBeVisible()
})

test('an alert set in one roster follows the player into another and fires in battle', async ({ page }) => {
  await signUp(page, uniqueName('Shared alerts'))
  const unit = 'Catacomb Command Barge'
  const addBarge = async (name: string) => {
    const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name })
    await addUnit(page, unit)
    await page.locator(`[data-unit="${unit}"]`).getByRole('button', { name: unit, exact: true }).click()
    // VS Data and the catalogue capitalise the orb differently, so it is taken by either spelling.
    await waitForRosterSave(page, () => takeWargear(page.locator('aside[aria-label="Loadout"]'), /^Resurrection orb$/i))
    return roster
  }
  await addBarge('First alerts')
  // VS Data and the catalogue capitalise the orb differently, so the alert goes by whichever name the page shows.
  const alert = page.getByLabel(/^Set alert for Resurrection orb$/i)
  const ability = (await alert.getAttribute('aria-label'))!.replace('Set alert for ', '')
  await alert.click()
  const editor = page.getByRole('dialog', { name: ability, exact: true })
  await expect(editor).toContainText('every unit with this ability in all your rosters')
  await expect(editor.getByText('Alert: End of any phase', { exact: true })).toBeVisible()
  await expect(editor.getByRole('combobox', { name: 'Phase', exact: true }).locator('[data-slot="select-value"]')).toHaveText('Any phase')
  await expect(editor.getByLabel('Show while unit is destroyed')).not.toBeChecked()
  await fitsBothWidths(page)
  await saveAlert(editor, ability)
  await page.setViewportSize(desktopContext.viewport)
  // The phone layout's pane leaves the address once the page is wide again; creating the next roster first races that navigation.
  await expect(page).not.toHaveURL(/#roster-pane$/)
  await expect(page.locator(`[data-unit="${unit}"]`).getByLabel(`1 alert set for ${unit}`)).toBeVisible()

  const second = await addBarge('Second alerts')
  await expect(page.getByLabel(`Edit alert for ${ability}`)).toBeVisible()
  await expect(page.locator(`[data-unit="${unit}"]`).getByLabel(`1 alert set for ${unit}`)).toBeVisible()

  await practiceBattle(page, second)
  await startBattle(page)
  await turnOffActionReminders(page)
  const reminder = page.getByRole('dialog', { name: 'Battle reminder', exact: true })
  for (const phase of ['Command', 'Movement']) {
    await page.getByRole('button', { name: `End the ${phase.toLowerCase()} phase`, exact: true }).click()
    await expect(reminder.getByRole('heading', { name: ability, exact: true })).toBeVisible()
    await expect(reminder).toContainText(`End of your ${phase} phase`)
    await reminder.getByRole('button', { name: 'End the phase', exact: true }).click()
    await expect(reminder).toBeHidden()
  }
})

test('an alert for the end of the opponent’s Fight phase shows before the turn that follows asks anything', async ({ browser }) => {
  test.setTimeout(180_000)
  const page = await (await browser.newContext(desktopContext)).newPage()
  const opponent = await (await browser.newContext(desktopContext)).newPage()
  await signUp(opponent, uniqueName('Fight end opponent'))
  const opponentRoster = await seededRoster(opponent, { faction: 'Death Guard', detachment: 'Shamblerot Vectorium' })
  await signUp(page, uniqueName('Fight end player'))
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Fight end alerts' })
  await addPlasmancer(page)
  await page.getByLabel('Set alert for Living Lightning').click()
  const editor = page.getByRole('dialog', { name: 'Living Lightning' })
  await editor.getByRole('combobox', { name: 'When' }).first().click()
  await page.getByRole('option', { name: 'End of phase', exact: true }).click()
  await editor.getByRole('combobox', { name: 'Phase' }).first().click()
  await page.getByRole('option', { name: 'Fight', exact: true }).click()
  await editor.getByRole('combobox', { name: 'Whose turn' }).first().click()
  await page.getByRole('option', { name: 'Opponent’s turn', exact: true }).click()
  await expect(editor.getByText("Alert: End of opponent's Fight phase")).toBeVisible()
  await saveAlert(editor, 'Living Lightning')

  // The opponent hosts, so theirs is the first turn.
  await setupBattle(opponent, page, { hostRoster: opponentRoster, guestRoster: roster })
  for (let phase = 0; phase < 4; phase += 1) await advance(opponent)
  await expect(page.getByRole('heading', { name: 'fight phase' })).toBeVisible()
  // The opponent ends the Fight phase and passes the turn while the player is away.
  const battle = page.url()
  await page.goto('/')
  await advance(opponent)
  await advance(opponent)
  // The player's draw also opens on the opponent's device and hides the board from role queries, so read the phase itself.
  await expect(opponent.locator('[data-scoreboard] h1')).toContainText('command phase', { ignoreCase: true })
  await page.goto(battle)

  const reminder = page.getByRole('dialog', { name: 'Battle reminder', exact: true })
  const nextPrompt = page.getByRole('dialog', { name: /^Scoring end of their turn|secondary missions$/ })
  await expect(reminder).toContainText("End of opponent's Fight phase")
  await expect(reminder.getByRole('heading', { name: 'Living Lightning', exact: true })).toBeVisible()
  await screenshot(page, 'fight-end-alert-before-scoring.png')
  // Nothing is owed for the first turn, so a device settles it on its own; the alert then still holds back the draw.
  await expect(page.getByText('Finish the previous turn’s scoring first.', { exact: true })).toBeHidden()
  await expect(reminder).toBeVisible()
  await expect(nextPrompt).toBeHidden()
  await reminder.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await expect(reminder).toBeHidden()
  await expect(nextPrompt.first()).toBeVisible()
})

test('a unit that can leave as the opponent’s turn ends goes into reserves before the next draw', async ({ browser }) => {
  test.setTimeout(180_000)
  const page = await (await browser.newContext(desktopContext)).newPage()
  const opponent = await (await browser.newContext(desktopContext)).newPage()
  await signUp(opponent, uniqueName('Reserves opponent'))
  const opponentRoster = await seededRoster(opponent, { faction: 'Death Guard', detachment: 'Shamblerot Vectorium' })
  await signUp(page, uniqueName('Reserves player'))
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Tunnelling Horrors' })
  await addPlasmancer(page)
  await waitForRosterSave(page, () => addUnit(page, 'Ophydian Destroyers'))

  // The opponent hosts, so theirs is the first turn.
  await setupBattle(opponent, page, { hostRoster: opponentRoster, guestRoster: roster })
  for (let phase = 0; phase < 4; phase += 1) await advance(opponent)
  await expect(page.getByRole('heading', { name: 'fight phase' })).toBeVisible()
  await advance(opponent)
  await advance(opponent)

  const prompt = page.getByRole('dialog', { name: 'Units to reserves', exact: true })
  const draw = drawPrompt(page)
  await expect(prompt).toContainText("End of opponent's turn")
  await expect(prompt.getByRole('checkbox')).toHaveCount(1)
  await expect(prompt.getByRole('button', { name: 'Keep all', exact: true })).toBeVisible()
  await expect(draw).toBeHidden()
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(prompt)
  await screenshot(page, 'units-to-reserves.png')
  await page.setViewportSize(desktopContext.viewport)

  await prompt.getByRole('checkbox', { name: 'Ophydian Destroyers' }).check()
  await prompt.getByRole('button', { name: 'Move 1 to reserves', exact: true }).click()
  await expect(prompt).toBeHidden()
  await expect(draw).toBeVisible()
  await page.reload()
  await expect(draw).toBeVisible()
  await expect(prompt).toBeHidden()
  const { id } = await battleLog(page)
  const moves = (await battleCommands(id)).map(({ body }) => body).filter((body) => body.kind === 'set-unit-formation')
  expect(moves).toMatchObject([{ formation: 'strategic-reserves' }])
})
