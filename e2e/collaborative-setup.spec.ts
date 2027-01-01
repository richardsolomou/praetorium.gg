import type { Locator } from '@playwright/test'
import { expect, test } from './test'
import {
  attachRoster,
  chooseBattlefield,
  createBattle,
  createRoster,
  seededRoster,
  closeSetup,
  openArmy,
  openSetup,
  setupRow,
  sideCard,
  signUp,
  uniqueName,
  makeWarlord,
  expectNoPageOverflow,
  addUnit,
  PHONE,
  chooseArmy,
} from './account'
import { screenshot } from './screenshots'

test('battle setup stays shared and does not wait for the other device', async ({ browser }) => {
  const alice = await (await browser.newContext()).newPage()
  const bobContext = await browser.newContext()
  const bob = await bobContext.newPage()
  const aliceName = uniqueName('Alice')
  const bobName = uniqueName('Bob')

  await signUp(bob, bobName)
  const bobRoster = await createRoster(bob, { faction: 'Death Guard', detachment: 'Shamblerot Vectorium', name: 'Bob army' })
  await signUp(alice, aliceName)
  const aliceRoster = await createRoster(alice, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Alice army' })
  await addUnit(alice, 'Immortals')
  const incursionRoster = await seededRoster(alice, {
    faction: 'Necrons',
    detachment: 'Canoptek Court',
    name: 'Alice Incursion army',
    limit: 1000,
  })
  const url = await createBattle(alice, { opponent: bob })
  const initialResponse = await alice.request.get(url)
  expect(await initialResponse.text()).not.toContain(aliceRoster)
  await alice.reload()

  const start = alice.locator('[data-start-battle]')
  // Two armies, the missions, battlefield, attacker, reserves, deployment and pre-battle moves; the opponent has joined.
  await expect(start).toContainText('8 left to set up')
  // Listed from the start, with nothing to press until the armies are in.
  for (const part of ['missions', 'battlefield', 'reserves', 'deploy', 'moves']) {
    await expect(setupRow(alice, part)).toBeVisible()
    await expect(setupRow(alice, part).getByRole('button')).toHaveCount(0)
  }
  // Nothing is required, so the battle can start from here.
  await expect(start.getByRole('button', { name: 'Start battle', exact: true })).toBeEnabled()
  // The lists set the battle's size unless the table names one.
  await expect(setupRow(alice, 'size')).toContainText('Set by the armies')
  await expect(chooseArmy(alice)).toBeVisible()
  // A duel may play Combat Patrol beside the one standard pack, which it starts on, or none.
  const packs = await openSetup(alice, 'pack')
  await expect(packs.getByRole('group', { name: 'Mission pack' }).getByRole('button')).toHaveCount(3)
  await expect(packs.getByRole('button', { name: /^Combat Patrol/ })).toHaveAttribute('aria-pressed', 'false')
  await closeSetup(packs)
  await alice.setViewportSize(PHONE)
  await expectNoPageOverflow(alice)
  await screenshot(alice, 'setup-combined-phone.png', { fullPage: true })
  await alice.setViewportSize({ width: 1440, height: 900 })

  await chooseArmy(alice).click()
  const rosterChooser = alice.getByRole('dialog', { name: 'Choose your roster' })
  await expect(rosterChooser.getByText(aliceRoster, { exact: true })).toBeVisible()
  await expect(rosterChooser.getByText(incursionRoster, { exact: true })).toBeVisible()
  await alice.keyboard.press('Escape')
  await expect(rosterChooser).toBeHidden()
  await attachRoster(alice, aliceRoster)
  await expect(sideCard(bob, 0).getByText(aliceRoster, { exact: true })).toBeVisible()
  await expect(start).toContainText('7 left to set up')
  // Another account's army is theirs to choose.
  await expect(chooseArmy(alice, 1)).toHaveCount(0)
  await attachRoster(bob, bobRoster)
  await expect(setupRow(alice, 'size')).toContainText('2,000 points')
  await expect(setupRow(bob, 'size')).toContainText('2,000 points')
  await expect(setupRow(alice, 'missions')).toBeVisible()
  await expect(setupRow(alice, 'battlefield').getByRole('button')).toHaveCount(1)

  await attachRoster(alice, incursionRoster)
  await expect(sideCard(bob, 0).getByText(incursionRoster, { exact: true })).toBeVisible()
  // A smaller list plays short against the bigger one rather than holding the battle up.
  const short = `${aliceName} brings 1,000 points and plays short.`
  await expect(alice.getByText(short)).toBeVisible()
  await expect(bob.getByText(short)).toBeVisible()
  await expect(setupRow(alice, 'size')).toContainText('2,000 points')
  await expect(sideCard(alice, 1).getByText(bobRoster, { exact: true })).toBeVisible()
  await expect(aliceCard.getByText('0 of 1,000 pts · 0 units', { exact: true })).toBeVisible()
  await expect(sideCard(alice, 1).getByText('0 of 2,000 pts · 0 units', { exact: true })).toBeVisible()
  await screenshot(alice, 'setup-mismatched-desktop.png', { fullPage: true })
  await alice.setViewportSize(PHONE)
  await screenshot(alice, 'setup-short-phone.png', { fullPage: true })
  await alice.setViewportSize({ width: 1440, height: 900 })
  await attachRoster(alice, aliceRoster)
  await expect(setupRow(bob, 'size')).toContainText('2,000 points')

  await (await openArmy(alice)).getByRole('button', { name: `Change army for ${aliceName}` }).click()
  const rosterChooserAgain = alice.getByRole('dialog', { name: 'Choose your roster' })
  await expect(rosterChooserAgain).toBeVisible()
  await expect(rosterChooserAgain.getByText(/^Necrons\b/).first()).toBeVisible()
  await expect(rosterChooserAgain.getByText(/Awakened Dynasty/).first()).toBeVisible()
  await screenshot(alice, 'setup-roster-dialog.png', { fullPage: true })
  await alice.setViewportSize(PHONE)
  await expectNoPageOverflow(alice)
  await screenshot(alice, 'setup-roster-dialog-phone.png', { fullPage: true })
  await alice.setViewportSize({ width: 1440, height: 900 })
  await alice.keyboard.press('Escape')
  await expect(rosterChooserAgain).toBeHidden()
  await closeSetup(await openArmy(alice))

  await chooseBattlefield(alice)
  await expect(setupRow(bob, 'battlefield')).toHaveAttribute('data-done', 'true')
  // Pressing the board chooses it, so reading it is its own button.
  const layouts = await openSetup(alice, 'battlefield')
  await layouts
    .getByRole('button', { name: /^Enlarge terrain layout / })
    .first()
    .click()
  const normalLayout = alice.getByRole('dialog').filter({ has: alice.getByText('Distance printed on the card') })
  await expect(normalLayout.getByRole('img')).toBeVisible()
  await expect(normalLayout.getByText('Distance printed on the card')).toBeVisible()
  // Layout A of Disruption against Priority Assets, the first disposition Awakened Dynasty offers.
  await expect(normalLayout.locator('line[marker-end]')).toHaveCount(48)
  await normalLayout.getByRole('button', { name: 'Other terrain', exact: true }).click()
  await expect(normalLayout.getByText('Placement order', { exact: false })).toBeVisible()
  await screenshot(alice, 'setup-battlefield-dialog.png', { fullPage: true })
  await alice.setViewportSize(PHONE)
  await expectNoPageOverflow(alice)
  await screenshot(alice, 'setup-battlefield-dialog-phone.png', { fullPage: true })
  await alice.setViewportSize({ width: 1440, height: 900 })
  await alice.keyboard.press('Escape')
  await expect(normalLayout).toBeHidden()
  await closeSetup(layouts)

  // Both devices answer at once, and the one that loses the race keeps the answer the other gave.
  const [bobAttacker, aliceAttacker] = await Promise.all([openSetup(bob, 'attacker'), openSetup(alice, 'attacker')])
  const defending = (dialog: Locator) =>
    dialog.getByRole('group', { name: 'Defender' }).getByRole('button', { name: new RegExp(aliceName) })
  await Promise.all([
    defending(bobAttacker).click(),
    defending(aliceAttacker)
      .click({ timeout: 10_000 })
      .catch(() => {}),
  ])
  for (const page of [alice, bob]) await expect(setupRow(page, 'attacker')).toContainText(`${bobName} attacks`)
  await expect(alice.getByText('Your opponent got there first. Try that again.')).toBeHidden()
  await expect(bob.getByText('Your opponent got there first. Try that again.')).toBeHidden()
  await expect(bobAttacker).toBeHidden()
  const answered = await openSetup(bob, 'attacker')
  await expect(defending(answered)).toContainText('Defender · deploys first')
  await expect(answered.getByRole('button', { name: new RegExp(bobName) })).toContainText('Attacker · deploys second')
  await screenshot(bob, 'setup-defender.png', { fullPage: true })
  await bob.close()

  // One device settles both sides' derived cards, so an absent opponent cannot block setup.
  if (await aliceAttacker.isVisible()) await closeSetup(aliceAttacker)
  await expect(start).toHaveAttribute('data-scoring', 'dealt')
  // Both sides are drawn, and either can be changed from this device.
  const missions = await openSetup(alice, 'missions')
  await expect(missions.getByText(aliceName, { exact: true })).toHaveCount(1)
  await expect(missions.getByText(bobName, { exact: true })).toHaveCount(1)
  await expect(missions.getByRole('button', { name: /^Fixed/ })).toHaveCount(2)
  await expect(missions.getByRole('button', { name: /^Tactical/ })).toHaveCount(2)
  await screenshot(alice, 'setup-missions.png', { fullPage: true })
  await expect(setupRow(alice, 'missions')).toHaveAttribute('data-done', 'false')
  await missions.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(setupRow(alice, 'missions')).toHaveAttribute('data-done', 'true')

  const reserves = await openSetup(alice, 'reserves')
  const army = reserves.locator('article').first()
  await expect(army.getByText('0/1000 reserve points')).toBeVisible()
  await army.getByRole('button', { name: 'Hold back: Immortals', exact: true }).click()
  await expect(army.getByText(/[1-9]\d*\/1000 reserve points/)).toBeVisible()
  await screenshot(alice, 'setup-reserves.png', { fullPage: true })
  await alice.setViewportSize(PHONE)
  await expectNoPageOverflow(alice)
  await screenshot(alice, 'setup-reserves-phone.png', { fullPage: true })
  // Done moves the step under what is left, for both players, and it stays there.
  await reserves.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(reserves).toBeHidden()
  await alice.reload()
  await expect(setupRow(alice, 'attacker')).toBeVisible()
  await expect(setupRow(alice, 'reserves')).toHaveAttribute('data-done', 'true')
  await expect(setupRow(alice, 'reserves')).toContainText('Immortals in strategic reserves')
  await expect(start).toContainText('1 left to set up')
  // The opponent comes back to what was ticked while they were away.
  const returned = await bobContext.newPage()
  await returned.goto(url)
  await expect(setupRow(returned, 'reserves')).toHaveAttribute('data-done', 'true')

  // Either player ticks a unit off, and the other sees it without a reload.
  const back = await openSetup(alice, 'reserves')
  await back.getByRole('button', { name: 'Deploy: Immortals', exact: true }).click()
  await expect(back.getByText('0/1000 reserve points')).toBeVisible()
  await closeSetup(back)
  const [aliceDeploy, bobDeploy] = [await openSetup(alice, 'deploy'), await openSetup(returned, 'deploy')]
  await bobDeploy.locator('[data-unit-tick]').click()
  await expect(aliceDeploy.locator('[data-unit-tick]')).toHaveAttribute('aria-pressed', 'true')
  await expect(setupRow(alice, 'deploy')).toHaveAttribute('data-done', 'false')
  await bobDeploy.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(setupRow(alice, 'deploy')).toHaveAttribute('data-done', 'true')
})

test('both devices settle mandatory tactical cards without racing', async ({ browser }) => {
  const alice = await (await browser.newContext()).newPage()
  const bob = await (await browser.newContext()).newPage()
  const aliceName = uniqueName('Alice')
  const bobName = uniqueName('Bob')

  await signUp(bob, bobName)
  const bobRoster = await seededRoster(bob, {
    faction: 'Death Guard',
    detachment: 'Shamblerot Vectorium',
    name: 'Bob KOTC army',
    limit: 600,
  })
  for (const unit of ['Plague Marines', 'Lord of Virulence']) {
    await addUnit(bob, unit)
  }
  await bob.locator('[data-unit="Lord of Virulence"]').getByRole('button', { name: 'Lord of Virulence', exact: true }).click()
  await makeWarlord(bob, 'Lord of Virulence')
  await signUp(alice, aliceName)
  const aliceRoster = await seededRoster(alice, {
    faction: 'Necrons',
    detachment: 'Awakened Dynasty',
    name: 'Alice KOTC army',
    limit: 600,
  })
  for (const unit of ['Immortals', 'Overlord']) {
    await addUnit(alice, unit)
  }
  await alice.locator('[data-unit="Overlord"]').getByRole('button', { name: 'Overlord', exact: true }).click()
  await makeWarlord(alice, 'Overlord')
  await createBattle(alice, { opponent: bob })

  await attachRoster(alice, aliceRoster)
  await attachRoster(bob, bobRoster)
  await expect(sideCard(alice, 1).getByText(bobRoster, { exact: true })).toBeVisible()
  await expect(setupRow(alice, 'size')).toContainText('600 points')
  const layouts = await openSetup(alice, 'battlefield')
  const battlefields = [
    'King of the Colosseum 2.0',
    'King of the Colosseum 1.0',
    ...['A', 'B', 'C'].map((letter) => `Combat Patrol Deployment ${letter}`),
  ]
  for (const name of battlefields) await expect(alice.getByRole('button', { name: `Select ${name}`, exact: true })).toBeVisible()
  await alice.getByRole('button', { name: 'Select King of the Colosseum 2.0', exact: true }).click()
  await expect(layouts).toBeHidden()
  await expect(setupRow(alice, 'battlefield')).toHaveAttribute('data-done', 'true')
  await openSetup(alice, 'battlefield')
  await screenshot(alice, 'setup-colosseum-battlefield.png', { fullPage: true })
  await alice.getByRole('button', { name: 'Enlarge King of the Colosseum 2.0 battlefield' }).click()
  const map = alice.getByRole('dialog').filter({ has: alice.getByText('Deployment depth') })
  await expect(map.getByRole('img')).toBeVisible()
  await expect(map.getByText('Deployment depth')).toBeVisible()
  await expect(map.locator('line[marker-end]')).toHaveCount(28)
  await expect(map.getByText('≈ Approximate placement · nearest ⅛″')).toBeVisible()
  await expect(map.locator('svg text').filter({ hasText: /^≈/ })).toHaveCount(26)
  await expect(map.getByText('Measure to the marked wall corners', { exact: false })).toBeVisible()
  await expect(map.locator('svg text').filter({ hasText: /^8″$/ })).toHaveCount(2)
  await map.locator('[data-slot="dialog-body"]').evaluate((body) => {
    body.scrollTop = 0
  })
  await screenshot(alice, 'setup-colosseum-measurements.png', { fullPage: true })
  await alice.setViewportSize(PHONE)
  await expectNoPageOverflow(alice)
  await screenshot(alice, 'setup-colosseum-measurements-phone.png', { fullPage: true })
  await alice.keyboard.press('Escape')
  await screenshot(alice, 'setup-colosseum-battlefield-phone.png', { fullPage: true })
  await alice.setViewportSize({ width: 1440, height: 900 })
  await expect(map).toBeHidden()
  await closeSetup(layouts)
  const bobLayouts = await openSetup(bob, 'battlefield')
  await expect(bobLayouts.getByRole('button', { name: 'Selected King of the Colosseum 2.0', exact: true })).toBeVisible()
  await closeSetup(bobLayouts)
  for (const page of [alice, bob]) await expect(page.locator('[data-start-battle]')).not.toContainText('Dealing')
  const missions = await openSetup(alice, 'missions')
  await expect(missions.getByText(aliceName, { exact: true })).toHaveCount(1)
  await expect(missions.getByText(bobName, { exact: true })).toHaveCount(1)
  await expect(missions.getByRole('button', { name: /^Tactical/ })).toHaveCount(2)
  await expect(missions.getByRole('button', { name: /^Fixed/ })).toHaveCount(0)
  await expect(alice.getByText('Your opponent got there first. Try that again.')).toBeHidden()
  await expect(bob.getByText('Your opponent got there first. Try that again.')).toBeHidden()
  await screenshot(alice, 'setup-mandatory-secondaries.png', { fullPage: true })
})
