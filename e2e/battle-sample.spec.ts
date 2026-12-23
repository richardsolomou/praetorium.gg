import { confirmScoring, retryUntilVisible } from './account'
import { expect, test } from './test'

// The sample's armies are named by catalogue entry IDs, so this also fails when a catalogue update drops one of them:
// the page then says the sample isn't available instead of opening the board.
test('the sample battle opens mid-game, plays, undoes and starts over without storing anything', async ({ page }) => {
  const writes: string[] = []
  const storedReads: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (!url.includes('/_serverFn/')) return
    // The sample's own steps send the commands played so far; any other write would store something. The datasheets
    // read behind the army-wide pick rows posts its picks (`pickIndices`) only because they outgrow a URL, and so does the
    // price read (`includeUnitLimits`) that places each battle unit on its line.
    const body = request.postData() ?? ''
    const read = ['commands', 'pickIndices', 'includeUnitLimits'].some((key) => body.includes(key))
    if (request.method() !== 'GET' && !read) writes.push(url)
    // A read of a stored battle names its token, and the sample's must never be looked up as one.
    if (request.method() === 'GET' && decodeURIComponent(url).includes('"s":"sample"')) storedReads.push(url)
  })
  await page.goto('/battles')
  await page.getByRole('link', { name: 'See a sample' }).first().click()
  await expect(page).toHaveURL(/\/battles\/sample$/)
  const heading = page.locator('[data-scoreboard] h1')
  await expect(heading).toContainText('command phase')
  await expect(page.locator('[data-scoreboard] [data-stat="round"]')).toHaveText('2')
  await expect(page.locator('[data-scoreboard] [data-stat="vp"]').first()).not.toHaveText('0')
  // The board opens ready to play, with nothing left to draw or settle.
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // The cheat sheet names each unit and marks the phase the battle is in.
  await page
    .getByRole('button', { name: /^Cheat sheet for/ })
    .first()
    .click()
  const sheet = page.locator('[data-army-cheat-sheet]')
  await expect(sheet.locator('[data-cheat-unit]').first()).toBeVisible()
  await expect(sheet.locator('dt[data-now]').first()).toContainText('Command')
  await sheet.getByRole('button', { name: 'Combat Doctrines' }).click()
  const summary = page.getByRole('dialog', { name: 'Combat Doctrines' })
  await expect(summary.getByText('Devastator Doctrine')).toBeVisible()
  await summary.getByRole('button', { name: 'Close' }).click()
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toHaveCount(0)

  await page.getByRole('button', { name: 'End the command phase' }).click()
  await confirmScoring(page.getByRole('dialog', { name: /^Scoring end of command phase/ }), 'End the phase')
  await expect(heading).toContainText('movement phase')
  await page.locator('[data-turn-control]').getByRole('button', { name: 'Undo latest action' }).click()
  await expect(heading).toContainText('command phase')

  // Ending the game leaves the tracker, so the end page keeps the score and takes the last step back itself.
  await page.getByRole('button', { name: 'Battle options' }).click()
  await page.getByRole('menuitem', { name: 'End practice battle' }).click()
  await page.getByRole('alertdialog', { name: 'End practice battle?' }).getByRole('button', { name: 'End practice battle' }).click()
  await expect(page.getByText('That’s the end of the battle')).toBeVisible()
  await expect(page.locator('[data-scoreboard]')).toBeVisible()
  // A step that fails says so there, and the same press works once the service answers again.
  let failed = false
  await page.route('**/_serverFn/**', (route) => {
    if (failed || !route.request().postData()?.includes('commands')) return route.fallback()
    failed = true
    return route.abort()
  })
  await page.getByRole('button', { name: 'Undo the last step' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'didn’t answer' })).toBeVisible()
  await page.unrouteAll()
  await page.getByRole('button', { name: 'Undo the last step' }).click()
  await expect(heading).toContainText('command phase')

  await page.getByRole('button', { name: 'Start over' }).click()
  await expect(heading).toContainText('command phase')
  await expect(page.getByRole('button', { name: 'Start over' })).toHaveCount(0)
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('sample')))).toEqual([])
  await page.getByRole('link', { name: 'Done' }).click()
  await expect(page).toHaveURL(/\/battles$/)
  expect(writes).toEqual([])
  expect(storedReads).toEqual([])
})

test('a cheat sheet whose datasheets fail to load says so and loads when it is opened again', async ({ page }) => {
  // The battle reads the same datasheets as it opens, so only a first read that fails leaves the sheet without them.
  await page.route('**/_serverFn/**', (route) => (route.request().postData()?.includes('pickIndices') ? route.abort() : route.fallback()))
  await page.goto('/battles/sample')
  const sheet = page.locator('[data-army-cheat-sheet]')
  const open = page.getByRole('button', { name: /^Cheat sheet for/ }).first()
  await retryUntilVisible(sheet, () => open.click({ timeout: 2_000 }))
  await expect(sheet.getByText('could not be loaded')).toBeVisible()
  await sheet.getByRole('button', { name: 'Close' }).click()
  await page.unrouteAll()
  await open.click()
  await expect(sheet.locator('[data-cheat-unit]').first()).toBeVisible()
})
