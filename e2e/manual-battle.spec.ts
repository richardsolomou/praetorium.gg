import { expect, test, type Page } from './test'
import {
  advance,
  attachRoster,
  createBattle,
  seededRoster,
  beginBattle,
  setupRow,
  signUp,
  uniqueName,
  expectNoPageOverflow,
  desktopContext,
  scoreboard,
  playerPanel,
} from './account'
import { battleLog } from './storage'

/** Picks a total straight from the stepper's number, as a player adding five points does. */
async function setTally(page: Page, side: 0 | 1, label: string, points: number) {
  await playerPanel(page, side)
    .getByRole('combobox', { name: `Set ${label}` })
    .click()
  await page.getByRole('option', { name: String(points), exact: true }).click()
}

test('a table keeps score by hand in a battle without a mission pack', async ({ page }) => {
  test.setTimeout(240_000)
  const phone = { width: 390, height: 900 }
  await page.setViewportSize(desktopContext.viewport)
  const host = uniqueName('Manual host')
  await signUp(page, host)
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Manual list' })
  await createBattle(page, { practice: true, manual: true })

  await expect(setupRow(page, 'battlefield')).toHaveCount(0)
  await attachRoster(page, roster)
  await attachRoster(page, roster, { side: 1 })
  await expect(setupRow(page, 'missions')).toHaveCount(0)
  await expectNoPageOverflow(page)
  await page.setViewportSize(phone)
  await expectNoPageOverflow(page)
  await page.setViewportSize(desktopContext.viewport)
  await beginBattle(page)

  await expect(page.getByRole('heading', { name: 'command phase' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(playerPanel(page, 0).locator('[data-stat="cp"]')).toHaveText('0')

  await setTally(page, 0, `primary VP for ${host}`, 5)
  await expect(playerPanel(page, 0).locator('[data-stat="vp"]')).toHaveText('5')
  await playerPanel(page, 0)
    .getByRole('button', { name: `More CP for ${host}` })
    .click()
  await expect(playerPanel(page, 0).locator('[data-stat="cp"]')).toHaveText('1')
  await playerPanel(page, 0)
    .getByRole('button', { name: `More CP for ${host}` })
    .click()
  await expect(playerPanel(page, 0).locator('[data-stat="cp"]')).toHaveText('2')
  await playerPanel(page, 0)
    .getByRole('button', { name: `Fewer CP for ${host}` })
    .click()
  await expect(playerPanel(page, 0).locator('[data-stat="cp"]')).toHaveText('1')
  await playerPanel(page, 1)
    .getByRole('button', { name: `More secondary VP for ${roster}` })
    .click()
  await expect(playerPanel(page, 1).locator('[data-stat="vp"]')).toHaveText('1')

  const note = 'Objective three contested by both sides'
  await page.getByRole('button', { name: 'Write a note' }).click()
  await page.getByLabel('Battle note').fill(note)
  await page.getByRole('button', { name: 'Add note' }).click()
  await expect(page.locator('[data-battle-report-scroll]')).toContainText(`notes: ${note}`)
  await expect(page.locator('[data-battle-report-scroll]')).not.toContainText('gain 1 CP')
  await expectNoPageOverflow(page)

  await page.setViewportSize(phone)
  await page.getByRole('tab', { name: 'Your side' }).click()
  await expect(playerPanel(page, 0).locator('[data-stat="vp"]')).toHaveText('5')
  await playerPanel(page, 0)
    .getByRole('button', { name: `More CP for ${host}` })
    .click()
  await expect(playerPanel(page, 0).locator('[data-stat="cp"]')).toHaveText('2')
  await playerPanel(page, 0)
    .getByRole('button', { name: `Fewer CP for ${host}` })
    .click()
  await expect(playerPanel(page, 0).locator('[data-stat="cp"]')).toHaveText('1')
  await page.getByRole('tab', { name: 'Opponent' }).click()
  await expect(playerPanel(page, 1).locator('[data-stat="vp"]')).toHaveText('1')
  await page.getByRole('tab', { name: 'Battle', exact: true }).click()
  await expect(page.locator('[data-battle-report-scroll]')).toContainText(`notes: ${note}`)
  await expect(page.locator('[data-battle-report-scroll]')).not.toContainText('gain 1 CP')
  await expectNoPageOverflow(page)
  await page.setViewportSize(desktopContext.viewport)

  for (let step = 0; step < 12; step += 1) await advance(page)
  await expect(scoreboard(page).locator('[data-stat="round"]')).toHaveText('2')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await setTally(page, 1, `primary VP for ${roster}`, 5)
  await expect(playerPanel(page, 1).locator('[data-stat="vp"]')).toHaveText('6')

  await page.reload()
  await expect(scoreboard(page).locator('[data-stat="round"]')).toHaveText('2')
  await expect(playerPanel(page, 0).locator('[data-stat="vp"]')).toHaveText('5')
  await expect(playerPanel(page, 1).locator('[data-stat="vp"]')).toHaveText('6')
  await expect(playerPanel(page, 0).locator('[data-stat="cp"]')).toHaveText('1')

  await page.getByRole('button', { name: 'Battle options' }).click()
  await page.getByRole('menuitem', { name: 'End practice battle' }).click()
  const finishPractice = page.getByRole('alertdialog', { name: 'End practice battle?' })
  await expect(finishPractice.getByRole('button', { name: 'End practice battle' })).toBeVisible()
  await finishPractice.getByRole('button', { name: 'Keep playing' }).click()
  await expect(finishPractice).toBeHidden()

  // Manual turns are bare phase advances, which battle.manual.test.ts already plays to the end, so seed them.
  const log = await battleLog(page)
  for (let step = 0; step < 47; step += 1) await log.append(Math.floor(step / 6) % 2 ? log.second : log.first, { kind: 'advance' })
  await page.reload()
  await expect(scoreboard(page).locator('[data-stat="round"]')).toHaveText('5')
  await page.getByRole('button', { name: 'Pass the turn' }).click()

  await expect(scoreboard(page)).toContainText(`${roster} wins`)
  await expect(page.getByRole('navigation', { name: 'Battle replay timeline' })).toBeVisible()
  await expect(page.locator('dl').filter({ hasText: 'Mission pack' }).first()).toContainText('None')
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    await page.reload()
    await expect(scoreboard(page)).toContainText(`${roster} wins`)
    await expectNoPageOverflow(page)
  }

  await page.goto('/battles')
  const card = page.locator('[data-battle-shelf="Last played"] article').first()
  for (const viewport of [phone, desktopContext.viewport]) {
    await page.setViewportSize(viewport)
    await expect(card).toContainText('Scored by hand')
    await expect(card).toContainText('You')
  }
})

test('the note pencil reveals and refocuses a draft from Turn times', async ({ page }) => {
  test.setTimeout(180_000)
  await signUp(page, uniqueName('Note host'))
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Note list' })
  await createBattle(page, { practice: true, manual: true })
  await attachRoster(page, roster, { side: 0 })
  await attachRoster(page, roster, { side: 1 })
  await beginBattle(page)

  const times = page.getByRole('tab', { name: 'Turn times', exact: true })
  const pencil = page.getByRole('button', { name: 'Write a note' })
  const editor = page.getByLabel('Battle note')
  await times.click()
  await expect(page.getByRole('tabpanel', { name: 'Turn times' })).toBeVisible()
  await pencil.click()
  await expect(editor).toBeFocused()
  await editor.fill('Objective three contested by both sides')

  await times.click()
  await expect(editor).toBeHidden()
  await pencil.click()
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue('Objective three contested by both sides')
})
