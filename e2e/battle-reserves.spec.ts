import { expect, test } from './test'
import {
  advance,
  chooseBattlefield,
  seededRoster,
  closeSetup,
  openSetup,
  playTurn,
  retryUntilVisible,
  signUp,
  startBattle,
  takeTheTurn,
  uniqueName,
  addUnit,
  practiceBattle,
  playerPanel,
} from './account'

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
  await reserved.getByRole('button', { name: 'Start Immortals in Strategic reserves', exact: true }).click()
  await expect(reserved.getByRole('button', { name: 'Start Immortals in Battlefield', exact: true })).toBeVisible()
  await reserved.getByRole('button', { name: 'Start Ophydian Destroyers in Deep strike', exact: true }).click()
  await expect(reserved.getByRole('button', { name: 'Start Ophydian Destroyers in Battlefield', exact: true })).toBeVisible()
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
  await expect(prompt).toContainText('Units arrive from round 2')
  await prompt.getByRole('button', { name: 'Keep all in reserves', exact: true }).click()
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
