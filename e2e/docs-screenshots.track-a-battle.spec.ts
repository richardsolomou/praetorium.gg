import { capture, docsScreenshots } from './docsScreenshots'
import { expect, test } from './test'
import {
  advance,
  advanceButton,
  attachRoster,
  beginBattle,
  seededRoster,
  newBattle,
  sideCard,
  playBothSides,
  signUp,
  startBattle,
  playerPanel,
} from './account'

docsScreenshots()

test('track a battle', async ({ page }) => {
  test.setTimeout(300_000)
  await signUp(page, 'Aurelia')
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Necron army' })

  await newBattle(page)
  await expect(sideCard(page, 1).getByRole('button', { name: 'Share a link' })).toBeVisible()
  // The page below the app's own frame, down to where the list ends.
  await capture('track-a-battle-new-battle', page.locator('[data-battle-tracker]'))

  // Started before either army is in, then both go in: the battle offers to deal the mission cards.
  await beginBattle(page)
  await attachRoster(page, roster, { side: 0 })
  await attachRoster(page, roster, { side: 1 })
  const offer = page.locator('[data-deal-missions="offer"]')
  await capture('track-a-battle-deal-missions', offer, offer.getByRole('button', { name: 'Deal mission cards' }))

  await newBattle(page)
  await playBothSides(page)
  await attachRoster(page, roster, { side: 0 })
  await attachRoster(page, roster, { side: 1 })
  const start = page.locator('[data-start-battle]')
  // The deployment steps ticked off, so the count is what the table still chooses.
  for (const box of await page.getByRole('button', { name: /^(Reserves|Deployment|Pre-battle moves) done$/ }).all()) await box.click()
  await expect(start).toContainText('2 left to set up')
  await capture('track-a-battle-start', start, start.getByRole('button', { name: 'Start battle' }), { padded: true })

  await startBattle(page)
  await capture('track-a-battle-phase', page.locator('[data-turn-control]'), advanceButton(page))

  const side = playerPanel(page, 0)
  await capture('track-a-battle-stratagems', side, side.getByRole('button', { name: 'Use Command Re-roll for 1 CP', exact: true }))

  await advance(page)
  await page.getByRole('button', { name: 'Battle options' }).click()
  const options = page.locator('[data-slot="dropdown-menu-content"]')
  await expect(options.getByRole('menuitem', { name: 'Record a missed action' })).toBeVisible()
  await capture('track-a-battle-battle-options', options, options.getByRole('menuitem', { name: 'Record a missed action' }), {
    padded: true,
  })
  await page.keyboard.press('Escape')
  await expect(options).toBeHidden()

  for (let phase = 0; phase < 4; phase += 1) await advance(page)
  await advanceButton(page).click()
  const scoring = page.getByRole('dialog', { name: /^Scoring end of turn/ })
  await expect(scoring).toBeVisible()
  await capture('track-a-battle-scoring', scoring, scoring.getByText('Did not score (or chose not to)').first().locator('..'))
})
