import { randomUUID } from 'node:crypto'
import { expect, test } from './test'
import {
  attachRoster,
  sideCard,
  createBattle,
  seededRoster,
  expectNoPageOverflow,
  newBattle,
  playTurn,
  PHONE,
  retryUntilVisible,
  scoreboard,
  signUp,
  startBattle,
  takeTheTurn,
  uniqueName,
  closeSetup,
  setupRow,
} from './account'
import { lastPathSegment, productOperator, userIdNamed } from './storage'
import type { Command } from '../src/core/battle'
import { screenshot } from './screenshots'

const GUEST = 'Alex the Guest'

test('New battle seats only accounts', async ({ page }) => {
  await signUp(page, uniqueName('Account host'))
  for (const viewport of [{ width: 1440, height: 900 }, PHONE]) {
    await page.setViewportSize(viewport)
    await newBattle(page)
    // The other side comes in by a link to an account, or is played from this device: on its card, or behind its row on a phone.
    if (viewport === PHONE) {
      const dialog = page.getByRole('dialog', { name: 'Add your opponent', exact: true })
      await retryUntilVisible(dialog, () => setupRow(page, 'place-1').getByRole('button').click())
      await expect(dialog.getByRole('listitem').getByRole('button')).toHaveText([
        /^Share a link/,
        /^Friends & groups/,
        /^Track on this device/,
      ])
      await closeSetup(dialog)
    } else await expect(sideCard(page, 1).getByRole('button')).toHaveText([/Share a link/, /Friends & groups/, /Track here/])
    await expect(page.locator('main')).not.toContainText('Guest')
    await screenshot(page, `new-battle-${viewport.width}.png`)
  }
})

test('a battle that seated a guest before every seat needed an account still opens and plays', async ({ page, browser }) => {
  test.setTimeout(300_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const host = uniqueName('Guest host')
  await signUp(page, host)
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Host army' })
  // Configured as New battle configures any guided duel, then seated with a guest the way earlier releases stored one.
  const operator = await productOperator()
  const template = (await operator.battleByToken(lastPathSegment(await createBattle(page, { practice: true }))))!
  // Older releases seated the whole table at creation, so their opening command counts no open places.
  const { places: _places, ...configure } = template.log[0].command as Extract<Command, { kind: 'configure-battle' }>
  const token = randomUUID()
  await operator.createBattle({
    id: randomUUID(),
    token,
    userId: await userIdNamed(host),
    guestNames: [GUEST],
    initialCommands: [configure],
    now: Date.now(),
  })

  await page.goto(`/battles/${token}`)
  await expect(sideCard(page, 1)).toContainText(`${GUEST}Guest`)
  await expect(sideCard(page, 1).locator('a[href^="/users/"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Invite/ })).toHaveCount(0)
  await attachRoster(page, roster)
  await attachRoster(page, roster, { forPlayer: GUEST })
  await startBattle(page)
  await playTurn(page)
  // The host deals the guest's hand, because nobody else can.
  await expect(page.getByRole('dialog', { name: `${GUEST}’s secondary missions` })).toBeVisible()
  await takeTheTurn(page)
  await expect(scoreboard(page).getByText(`${GUEST}’s turn`, { exact: true })).toBeVisible()
  await screenshot(page, 'guest-battle-desktop.png')
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await screenshot(page, 'guest-battle-phone.png', { fullPage: true })
  await page.setViewportSize({ width: 1440, height: 900 })

  const concede = page.getByRole('menuitem', { name: 'Concede battle', exact: true })
  await retryUntilVisible(concede, () => page.getByRole('button', { name: 'Battle options' }).click())
  await concede.click()
  const confirmation = page.getByRole('alertdialog', { name: 'Concede battle?' })
  await confirmation.getByRole('combobox', { name: 'Who is conceding?' }).click()
  await page.getByRole('option', { name: GUEST, exact: true }).click()
  await confirmation.getByRole('button', { name: 'Concede battle', exact: true }).click()
  await expect(scoreboard(page).getByRole('heading')).toContainText('wins by concession')

  const visitor = await (await browser.newContext()).newPage()
  await visitor.goto(`/battles/${token}`)
  await expect(scoreboard(visitor).getByRole('heading')).toContainText('wins by concession')
  await expect(visitor.locator('main')).toContainText(GUEST)
  await visitor.context().close()
})
