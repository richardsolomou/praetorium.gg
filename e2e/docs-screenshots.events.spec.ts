import { test } from './test'
import { retryUntilVisible, signInAsPreview, signUp } from './account'
import { capture, docsScreenshots } from './docsScreenshots'
import { SCREENSHOT_SCALE } from '../src/client/features/docs/screenshotSizes'

docsScreenshots()

test('battle screenshots', async ({ browser }) => {
  let page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  await signUp(page, 'Docs player')
  await page.goto('/battles', { waitUntil: 'networkidle' })
  const importer = page.getByRole('dialog', { name: 'Import battles' })
  const item = page.getByRole('menuitem', { name: 'Import battles', exact: true })
  await retryUntilVisible(item, () => page.getByRole('button', { name: 'More for battles', exact: true }).click({ timeout: 1_000 }))
  await item.click()
  await capture('import-battles-dialog', importer, importer.getByLabel('Best Coast Pairings profile link'))
  await page.keyboard.press('Escape')

  page = await (
    await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SCREENSHOT_SCALE, reducedMotion: 'reduce' })
  ).newPage()
  await signInAsPreview(page)
  await page.goto('/battles/preview-group-battle-preview-opponent', { waitUntil: 'networkidle' })
  const events = page.locator('[data-battle-events]')
  // The timeline is pinned to the window's foot and would cover the events.
  await page.addStyleTag({ content: '[data-replay-timeline] { display: none !important; }' })
  await capture('after-the-game-events', events, events.getByText('CP only', { exact: true }), { padded: true })
})
