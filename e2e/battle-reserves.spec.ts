import { expect, test } from './test'
import {
  advance,
  chooseBattlefield,
  seededRoster,
  closeSetup,
  openSetup,
  playTurn,
  retryUntilVisible,
  sealableRoster,
  signUp,
  startBattle,
  takeTheTurn,
  uniqueName,
  addUnit,
  practiceBattle,
  playerPanel,
} from './account'

test('a saved Fortification plan opens and infantry can still start in Strategic Reserves', async ({ page }) => {
  await signUp(page, uniqueName('Starting reserves'))
  const roster = await seededRoster(page, {
    faction: 'Astra Militarum',
    detachment: 'Combined Arms',
    limit: 1000,
    picks: [
      {
        entryId: '2c5d-9f8f-b19d-53be',
        vs: { models: { 'astra-militarum.aegis-defence-line.aegis-defence-line': 1 }, options: {} },
        startsIn: 'strategic-reserves',
      },
    ],
  })
  await addUnit(page, 'Cadian Shock Troops')
  await addUnit(page, 'Cadian Castellan')
  const opponentRoster = 'Infantry opponent'
  await sealableRoster(page, opponentRoster, { limit: 1000, extraUnit: 'Immortals' })
  await practiceBattle(page, roster, { opponentRoster })
  await chooseBattlefield(page)
  const reserves = await openSetup(page, 'reserves')
  const army = reserves.locator('article').first()
  await expect(army.getByText(/your plan puts it in strategic reserves/i)).toHaveCount(1)
  await expect(army.locator('[data-reserve-unit="Aegis Defence Line"]')).toBeVisible()
  await expect(army.getByRole('button', { name: 'Hold back: Aegis Defence Line', exact: true })).toHaveCount(0)
  await army.getByRole('button', { name: 'Hold back: Cadian Shock Troops', exact: true }).click()
  await expect(army.getByRole('button', { name: 'Deploy: Cadian Shock Troops', exact: true })).toBeVisible()
})

test('units in reserves can be simulated, and arrive from the prompt in round 2', async ({ page }) => {
  test.setTimeout(180_000)
  const player = uniqueName('Arrival')
  await signUp(page, player)
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Canoptek Court', name: 'Arriving army', limit: 1000 })
  await addUnit(page, 'Immortals')
  await addUnit(page, 'Ophydian Destroyers')
  await practiceBattle(page, roster)
  await chooseBattlefield(page)
  const reserves = await openSetup(page, 'reserves')
  const reserved = reserves.locator('article').first()
  await reserved.getByRole('button', { name: 'Hold back: Immortals', exact: true }).click()
  await expect(reserved.getByRole('button', { name: 'Deploy: Immortals', exact: true })).toBeVisible()
  await reserved.getByRole('button', { name: 'Deep strike: Ophydian Destroyers', exact: true }).click()
  await expect(reserved.getByRole('button', { name: 'Deploy: Ophydian Destroyers', exact: true })).toBeVisible()
  await closeSetup(reserves)
  await startBattle(page, player)

  const panel = playerPanel(page, 0)
  await expect(panel.getByRole('button', { name: `Simulate ${player}'s combat`, exact: true })).toBeVisible()
  const units = panel.getByRole('button', { name: `Units: ${roster}`, exact: true })
  const fielded = page.locator('[data-army-roster]')
  await units.click()
  await expect(fielded.locator('[data-unit="Ophydian Destroyers"]')).toContainText('Deep strike')
  await fielded.getByRole('button', { name: 'Close', exact: true }).click()

  const prompt = page.getByRole('dialog', { name: 'Units from reserves', exact: true })
  await advance(page)
  // Neither unit may arrive in round 1, so nobody asks.
  await expect(page.locator('[data-scoreboard] h1')).toHaveText(/movement/i)
  await expect(prompt).toBeHidden()
  for (let phase = 0; phase < 5; phase += 1) await advance(page)
  await takeTheTurn(page)
  await playTurn(page)
  await takeTheTurn(page)
  await advance(page)

  await expect(prompt.getByRole('checkbox')).toHaveCount(2)
  await expect(prompt.getByRole('button', { name: 'Keep all in reserves', exact: true })).toBeVisible()
  await prompt.getByRole('checkbox', { name: 'Ophydian Destroyers' }).check()
  await prompt.getByRole('button', { name: 'Bring in 1', exact: true }).click()
  await expect(prompt).toBeHidden()
  await expect(page.getByText(`${player} sets up their Ophydian Destroyers on the battlefield`)).toBeVisible()
  await page.reload()
  // A mission choice skipped before the reload is offered again.
  await takeTheTurn(page)
  await retryUntilVisible(fielded, () => units.click({ timeout: 2_000 }))
  await expect(fielded.locator('[data-unit="Ophydian Destroyers"]')).not.toContainText('Deep strike')
  await expect(prompt).toBeHidden()
  await fielded.getByRole('button', { name: 'Set up Immortals on the battlefield', exact: true }).click()
  await expect(fielded.locator('[data-unit="Immortals"]')).not.toContainText('Strategic reserves')
})
