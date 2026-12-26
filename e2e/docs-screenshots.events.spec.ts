import { test } from './test'
import { retryUntilVisible, signInAsPreview, signUp } from './account'
import { capture, docsScreenshots } from './docsScreenshots'
import { SCREENSHOT_SCALE } from '../src/client/features/docs/screenshotSizes'

docsScreenshots()

test('group screenshots', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/groups/preview-group', { waitUntil: 'networkidle' })
  const newGame = page.getByRole('dialog', { name: 'New game', exact: true })
  await retryUntilVisible(newGame, () => page.getByRole('button', { name: 'New game', exact: true }).click({ timeout: 1_000 }))
  await capture('groups-new-game', newGame, newGame.getByRole('switch', { name: 'Hide lists until everyone has sealed' }))
})

test('tournament screenshots', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/tournaments/preview-tournament-swiss', { waitUntil: 'networkidle' })
  const armies = page.locator('[data-sealed-event-armies]')
  await capture('tournament-rosters', armies, armies.getByLabel(/Simulate/).first(), { padded: true })
  const enterScore = page.getByRole('button', { name: /^Enter score for table/ }).first()
  const round = page.locator('main *').filter({ hasText: 'Round 2' }).filter({ has: enterScore }).last()
  await capture('tournament-round', round, enterScore, { padded: true })
  const clock = page.getByRole('button', { name: 'Start the clock' })
  await capture('tournament-round-tools', clock.locator('xpath=..'), clock, { padded: true })
})

test('battle screenshots', async ({ browser }) => {
  let page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  await signUp(page, 'Docs player')
  await page.goto('/battles', { waitUntil: 'networkidle' })
  const importer = page.getByRole('dialog', { name: 'Import battles' })
  await retryUntilVisible(importer, () => page.getByRole('button', { name: 'Import battles', exact: true }).click({ timeout: 1_000 }))
  await capture('import-battles-dialog', importer, importer.getByLabel('BattleBase username'))
  await page.keyboard.press('Escape')

  page = await (
    await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SCREENSHOT_SCALE, reducedMotion: 'reduce' })
  ).newPage()
  await signInAsPreview(page)
  await page.goto('/battles/preview-tournament-swiss-battle-1-1', { waitUntil: 'networkidle' })
  const events = page.locator('[data-battle-events]')
  // The timeline is pinned to the window's foot and would cover the events.
  await page.addStyleTag({ content: '[data-replay-timeline] { display: none !important; }' })
  await capture('after-the-game-events', events, events.getByText('CP only', { exact: true }), { padded: true })
})
