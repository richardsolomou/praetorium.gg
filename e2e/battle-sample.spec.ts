import { confirmScoring } from './account'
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

  // The log fills the column beside the longer side, and never makes the page longer than it.
  const bottomOf = async (selector: string) =>
    Math.max(...(await page.locator(selector).evaluateAll((found) => found.map((each) => each.getBoundingClientRect().bottom))))
  await expect
    .poll(async () => Math.abs((await bottomOf('[data-battle-report-scroll]')) - (await bottomOf('[data-panel="player"]'))))
    .toBeLessThan(2)

  // Each side lists what its units do in this phase and still have to come, and a line opens its rule.
  const reminders = page.locator('[data-phase-reminders]')
  await expect(reminders.last()).toContainText('Later this turn')
  await reminders.first().getByRole('button', { name: 'Combat Doctrines' }).click()
  const rule = page.getByRole('dialog', { name: 'Combat Doctrines' })
  await expect(rule.getByText('Devastator Doctrine')).toBeVisible()
  await rule.getByRole('button', { name: 'Close' }).click()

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

test('a battle whose datasheets fail to load says its reminders are missing', async ({ page }) => {
  await page.route('**/_serverFn/**', (route) => (route.request().postData()?.includes('pickIndices') ? route.abort() : route.fallback()))
  await page.goto('/battles/sample')
  await expect(page.locator('[data-phase-reminders]').first()).toContainText('could not be loaded')
})
