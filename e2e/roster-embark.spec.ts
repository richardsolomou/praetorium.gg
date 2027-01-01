import type { Locator } from '@playwright/test'
import { expect, type Page, test } from './test'
import {
  addUnit,
  chooseRosterAction,
  desktopContext,
  openSetup,
  PHONE,
  planStart,
  practiceBattle,
  retryUntilVisible,
  seededRoster,
  signUp,
  startGroup,
  uniqueName,
  waitForRosterSave,
} from './account'
import { annotateUnit, attach, closePicker, expectNoHorizontalOverflow, shot } from './builder.harness'
import { screenshot } from './screenshots'

const SQUAD = 'Intercessor Squad'

const closeDialog = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()

const turnChoice = (dialog: Locator) => dialog.getByRole('group', { name: 'First turn' }).getByRole('button')

const startsIn = (army: Locator, transport: string) => army.getByRole('group', { name: `Embarked in ${transport}`, exact: true })

/** Your side of the Reserves step, with your roster's starting plan used. */
async function usedPlan(page: Page) {
  const reserves = (await openSetup(page, 'reserves')).locator('article').first()
  await reserves.getByRole('button', { name: 'Use starting plan', exact: true }).click()
  await expect(reserves.getByRole('button', { name: 'Use starting plan', exact: true })).toHaveCount(0)
  return reserves
}

test('the deployment checklist identifies two Land Raiders by their passengers', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await signUp(page, uniqueName('Land Raider passengers'))
  const roster = await seededRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force' })
  for (const name of ['Land Raider', 'Land Raider', SQUAD, 'Terminator Squad', 'Scout Squad']) await addUnit(page, name)
  await closePicker(page)
  for (const [unit, number] of [
    [SQUAD, 1],
    ['Terminator Squad', 2],
  ] as const) {
    await page.getByRole('button', { name: `Embark in transport: ${unit}`, exact: true }).click()
    await waitForRosterSave(page, () =>
      page.getByRole('menuitem', { name: `Embark ${unit} in Land Raider #${number}`, exact: true }).click(),
    )
  }
  await practiceBattle(page, roster)
  await usedPlan(page)
  await closeDialog(page)
  // Both sides play the list, yours first.
  const deploy = (await openSetup(page, 'deploy')).locator('article').first()
  const first = deploy.getByRole('button', { name: `Land Raider #1 Embarked: ${SQUAD}`, exact: true })
  const second = deploy.getByRole('button', { name: 'Land Raider #2 Embarked: Terminator Squad', exact: true })
  await expect(first).toBeVisible()
  await expect(second).toBeVisible()
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(second).toHaveAttribute('aria-pressed', 'false')
  await first.scrollIntoViewIfNeeded()
  await screenshot(page, 'land-raiders-phone.png')
  // Reading a unit's datasheet leaves its tick alone, and Back returns to the checklist.
  await deploy.getByRole('button', { name: 'Land Raider datasheet', exact: true }).last().click()
  const sheet = page.locator('[data-unit-sheet]')
  await expect(sheet).toContainText('Godhammer Lascannon')
  await page.goBack()
  await expect(sheet).toHaveCount(0)
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(second).toHaveAttribute('aria-pressed', 'false')
  await closeDialog(page)

  // Whoever goes first moves first, so the list waits for the roll and opens on that side; starting the battle keeps the answer.
  const moves = await openSetup(page, 'moves')
  await expect(turnChoice(moves)).toHaveCount(2)
  await expect(moves.getByText('Scout Squad', { exact: true })).toHaveCount(0)
  await turnChoice(moves).last().click()
  await expect(moves.getByText('Scout Squad', { exact: true }).filter({ visible: true })).toHaveCount(1)
  await expect(moves.getByRole('tab', { selected: true })).toContainText('Opponent')
  await moves.getByRole('button', { name: 'Done', exact: true }).click()
  await page.getByRole('button', { name: 'Start battle', exact: true }).click()
  const start = page.getByRole('dialog', { name: 'Who goes first?', exact: true })
  await expect(turnChoice(start).last()).toHaveAttribute('aria-pressed', 'true')

  // Either window changes the one answer.
  await turnChoice(start).last().click()
  await start.getByRole('button', { name: 'Close', exact: true }).click()
  await turnChoice(await openSetup(page, 'moves'))
    .first()
    .click()
  await closeDialog(page)
  await page.getByRole('button', { name: 'Start battle', exact: true }).click()
  await expect(turnChoice(start).first()).toHaveAttribute('aria-pressed', 'true')
})

/** The roster's cards, with the picker or loadout put away on a phone. */
async function cards(page: Page) {
  await closePicker(page)
  const back = page.locator('[data-pane="loadout"]').getByRole('button', { name: 'Back to roster' })
  if (await back.isVisible()) await back.click()
  await page.waitForLoadState('networkidle')
  return { squad: page.locator(`[data-unit="${SQUAD}"]`), rhino: page.locator('[data-unit="Rhino"]') }
}

test('custom names distinguish planned squads and attached units on a phone', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: PHONE })).newPage()
  await signUp(page, uniqueName('Named passengers'))
  const roster = await seededRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force', name: 'Named Marines' })
  for (const name of [SQUAD, SQUAD, 'Rhino', 'Captain']) await addUnit(page, name)
  const { squad, rhino } = await cards(page)

  for (const [card, name, nickname] of [
    [squad.first(), SQUAD, 'Alpha'],
    [squad.nth(1), SQUAD, 'Bravo'],
    [rhino, 'Rhino', 'Ironclad'],
    [page.locator('[data-unit="Captain"]'), 'Captain', 'Commander'],
  ] as const) {
    await card.getByRole('button', { name, exact: true }).click()
    await annotateUnit(page, 'Custom name', nickname)
    await cards(page)
  }
  await page.locator('[data-unit="Captain"]').getByRole('button', { name: 'Attach to unit: Captain', exact: true }).click()
  await waitForRosterSave(page, () =>
    page
      .getByRole('menu')
      .getByRole('menuitem', { name: `Alpha · ${SQUAD}`, exact: true })
      .click(),
  )
  const alpha = `Alpha · ${SQUAD} #1 with Commander · Captain`
  const dialog = await planStart(page, alpha, 'Embarked in Ironclad · Rhino')
  await expect(startGroup(dialog, 'Battlefield').getByRole('button', { name: `Move Bravo · ${SQUAD} #2`, exact: true })).toBeVisible()
  await expectNoHorizontalOverflow(dialog)
  await shot(dialog, 'roster-plan-reserves-phone.png')
  await closeDialog(page)
  const led = page.locator('section[aria-label]').filter({ has: page.locator('[data-unit="Captain"]') })
  await expect(led.locator('[data-unit-actions]')).toContainText('Embarked inIronclad · Rhino')

  await page.reload()
  await cards(page)
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await expect(led.locator('[data-unit-actions]')).toContainText('Embarked inIronclad · Rhino')
  await shot(led, 'roster-plan-attached-phone.png')
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'))
  await expectNoHorizontalOverflow(led)
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))

  await practiceBattle(page, roster)
  const reserves = await usedPlan(page)
  await expect(startsIn(reserves, 'Ironclad · Rhino')).toContainText(`Alpha · ${SQUAD} #1`)
  await expect(startsIn(reserves, 'Ironclad · Rhino')).toHaveCount(1)
  const squads = reserves.locator(`[data-reserve-unit="${SQUAD}"]`)
  await expect(squads.getByText(new RegExp(`^(Alpha|Bravo) · ${SQUAD} #[12]$`))).toHaveText([`Bravo · ${SQUAD} #2`, `Alpha · ${SQUAD} #1`])
  await expect(squads.getByText('with Commander · Captain', { exact: true })).toBeVisible()
  await shot(reserves, 'roster-plan-used-phone.png')
})

test('a roster’s plan stays its owner’s, places nobody by itself, and is used with one press', async ({ browser }) => {
  test.setTimeout(240_000)
  const page = await (await browser.newContext(desktopContext)).newPage()
  await signUp(page, uniqueName('Plan'))
  const roster = await seededRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force', name: 'Planned Marines' })
  for (const name of [SQUAD, 'Rhino', 'Terminator Squad']) await addUnit(page, name)
  const { squad, rhino } = await cards(page)
  await waitForRosterSave(page, () => squad.getByRole('button', { name: `Embark in Rhino: ${SQUAD}`, exact: true }).click())
  const carries = page.locator('[data-unit-carries]')
  await expect(carries).toHaveText(`Carries${SQUAD}`)
  await shot(squad, 'roster-embark-card.png')
  await shot(rhino, 'roster-embark-transport.png')
  const dialog = await planStart(page, 'Terminator Squad', 'Deep strike')
  await expect(startGroup(dialog, 'Embarked in Rhino')).toContainText('5/12 models')
  await shot(dialog, 'roster-plan-reserves.png')
  const shown = dialog.getByRole('switch', { name: 'Show to others', exact: true })
  await expect(shown).not.toBeChecked()

  await closeDialog(page)
  await expect(squad.locator('[data-unit-start]')).toHaveText('Embarked inRhinoRemove')
  await expect(page.locator('[data-unit="Terminator Squad"] [data-unit-start]')).toHaveText('Deep strike')
  await expect(rhino.locator('[data-unit-start]')).toHaveCount(0)
  await page.reload()
  await expect((await cards(page)).squad.locator('[data-unit-start]')).toHaveText('Embarked inRhinoRemove')
  await expect(carries).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  await expect(carries).toBeHidden()
  await expect(squad.locator('[data-unit-start]')).toBeHidden()
  await page.emulateMedia({ media: null })
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await expect(squad.locator('[data-unit-start]')).toHaveText('Embarked inRhino')
  await expect(carries).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(carries).toBeVisible()
  const address = page.url()

  // Anyone with a public roster's address, signed out.
  const reader = await (await browser.newContext(desktopContext)).newPage()
  const opened = async () => {
    await reader.goto(address)
    await expect(reader.locator(`[data-unit="${SQUAD}"]`)).toBeVisible()
    await reader.waitForLoadState('networkidle')
    return reader.locator('[data-unit-start]').count()
  }
  expect(await opened()).toBe(0)
  await planStart(page, 'Rhino', 'Strategic reserves')
  // Its passengers go with it, under it.
  await expect(startGroup(startGroup(dialog, 'Strategic reserves'), 'Embarked in Rhino')).toContainText(SQUAD)
  await waitForRosterSave(page, () => shown.click(), 'startingPlanShown')
  expect(await opened()).toBe(3)
  await expect(reader.locator('[data-unit-carries]')).toHaveCount(0)
  await closeDialog(page)

  await practiceBattle(page, roster)
  const both = (await openSetup(page, 'reserves')).locator('article')
  const reserves = both.first()
  await expect(startsIn(reserves, 'Rhino')).toHaveCount(0)
  await shot(reserves, 'roster-plan-setup.png')
  await reserves.getByRole('button', { name: 'Use starting plan', exact: true }).click()
  await expect(startsIn(reserves, 'Rhino')).toHaveCount(1)
  await shot(reserves, 'roster-plan-used.png')
  // The list this player also brought for the other side waits for its own press.
  const other = both.nth(1)
  await expect(startsIn(other, 'Rhino')).toHaveCount(0)
  await other.getByRole('button', { name: 'Use starting plan', exact: true }).click()
  await expect(startsIn(other, 'Rhino')).toHaveCount(1)

  await reserves
    .getByRole('button', { name: `Remove ${SQUAD} from Rhino`, exact: true })
    .first()
    .click()
  await expect(startsIn(reserves, 'Rhino')).toHaveCount(0)
  await expect(startsIn(other, 'Rhino')).toHaveCount(1)
})

test('an attached unit is joined and embarked from its outline, where a full transport says why it can’t take another', async ({
  browser,
}) => {
  test.setTimeout(240_000)
  const page = await (await browser.newContext(desktopContext)).newPage()
  await signUp(page, uniqueName('Outlined'))
  await seededRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force', name: 'Outlined Marines' })
  for (const name of [SQUAD, 'Captain', 'Ancient', 'Hellblaster Squad', 'Assault Intercessor Squad']) await addUnit(page, name)
  await cards(page)
  await expect(page.locator('[data-unit="Hellblaster Squad"]').getByRole('button', { name: /^Attach unit/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Embark/ })).toHaveCount(0)
  await addUnit(page, 'Rhino')
  const { rhino } = await cards(page)
  await attach(page, 'Captain', SQUAD)

  const led = page.locator('section[aria-label]').filter({ has: page.locator('[data-unit="Captain"]') })
  const bar = led.locator('[data-unit-actions]')
  await bar.getByRole('button', { name: `Attach unit: ${SQUAD}`, exact: true }).click()
  await waitForRosterSave(page, () => page.getByRole('menu').getByRole('menuitem', { name: 'Ancient', exact: true }).click())
  await expect(led.locator('[data-unit="Ancient"]')).toBeVisible()
  await expect(bar.getByRole('button', { name: `Attach unit: ${SQUAD}`, exact: true })).toHaveCount(0)

  await waitForRosterSave(page, () => bar.getByRole('button', { name: `Embark in Rhino: ${SQUAD}`, exact: true }).click())
  await expect(bar).toHaveText('Embarked inRhinoRemove')
  await expect(led.locator('[data-unit]').filter({ hasText: /Embark/ })).toHaveCount(0)
  await rhino.getByRole('button', { name: 'Embark unit: Rhino', exact: true }).click()
  await waitForRosterSave(page, () => page.getByRole('menuitem', { name: 'Embark Hellblaster Squad in Rhino', exact: true }).click())
  await expect(rhino.locator('[data-unit-carries]')).toHaveText([`Carries${SQUAD} with Captain and Ancient`, 'CarriesHellblaster Squad'])
  await expect(rhino.getByRole('button', { name: 'Embark unit: Rhino', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Embark in transport: Assault Intercessor Squad', exact: true }).click()
  const full = page.getByRole('menuitem', { name: 'Embark Assault Intercessor Squad in Rhino', exact: true })
  await expect(full).toBeDisabled()
  await expect(full).toContainText('This transport can carry at most 12 models.')
  await shot(page.getByRole('menu'), 'roster-embark-full.png')
  await page.keyboard.press('Escape')
  await shot(led, 'roster-plan-outline.png')

  await waitForRosterSave(page, () => bar.getByRole('button', { name: 'Remove', exact: true }).click())
  await expect(bar).not.toContainText('Embarked in')
  await expect(rhino.locator('[data-unit-carries]')).toHaveText(['CarriesHellblaster Squad'])
})

test('embarks wait while a squad’s new size is priced, and unbroken custom names wrap inside their cards', async ({ page }) => {
  await signUp(page, uniqueName('Resized passengers'))
  await seededRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force', name: 'Resized Marines' })
  for (const name of [SQUAD, 'Hellblaster Squad', 'Rhino']) await addUnit(page, name)
  const { squad, rhino } = await cards(page)
  await waitForRosterSave(page, () => squad.getByRole('button', { name: `Embark in Rhino: ${SQUAD}`, exact: true }).click())
  const offer = page.getByRole('button', { name: 'Embark in Rhino: Hellblaster Squad', exact: true })
  await expect(offer).toBeEnabled()

  await page.locator('[data-unit="Hellblaster Squad"]').getByRole('button', { name: 'Hellblaster Squad', exact: true }).click()
  const { promise: pricingHeld, resolve: releasePricing } = Promise.withResolvers<void>()
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'POST') await pricingHeld
    await route.continue()
  })
  await page.getByRole('button', { name: 'More models in Hellblaster Squad' }).click()
  // It would board by the size the squad had before.
  await expect(offer).toBeDisabled()
  await expect(squad.getByRole('button', { name: 'Remove', exact: true })).toBeDisabled()
  releasePricing()
  // Its new size may leave the Rhino too full, which the control then opens a menu to say.
  await expect(page.getByRole('button', { name: /^Embark in (Rhino|transport): Hellblaster Squad$/ })).toBeEnabled()
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await page.unroute('**/_serverFn/**')

  for (const [card, name] of [
    [squad, SQUAD],
    [rhino, 'Rhino'],
  ] as const) {
    await card.getByRole('button', { name, exact: true }).click()
    await annotateUnit(page, 'Custom name', 'W'.repeat(40))
  }
  await page.setViewportSize(PHONE)
  await cards(page)
  await expect(rhino.locator('[data-unit-carries]')).toBeVisible()
  await expectNoHorizontalOverflow(squad)
  await expectNoHorizontalOverflow(rhino)
  await shot(rhino, 'roster-embark-long-name.png')
  // The Rhino has no room for the bigger squad, so its card opens the menu that says so.
  await page.getByRole('button', { name: 'Embark in transport: Hellblaster Squad', exact: true }).click()
  await expect(page.getByRole('menu')).toContainText('This transport can carry at most 12 models.')
  await expectNoHorizontalOverflow(page.getByRole('menu'))
  await page.keyboard.press('Escape')
  await chooseRosterAction(page, 'Plan reserves')
  const dialog = page.getByRole('dialog', { name: 'Plan reserves', exact: true })
  await dialog.getByRole('button', { name: 'Embark in transport: Hellblaster Squad', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /^Embark Hellblaster Squad in W+ · Rhino$/ })).toBeDisabled()
  await expectNoHorizontalOverflow(page.getByRole('menu'))
  await page.keyboard.press('Escape')
  await expectNoHorizontalOverflow(dialog)
})

test('the deployment planner leaves out what the reserves plan holds back', async ({ page, browser }) => {
  await signUp(page, uniqueName('Held back'))
  await seededRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force' })
  for (const name of [SQUAD, 'Rhino', 'Terminator Squad']) await addUnit(page, name)
  await closePicker(page)
  await planStart(page, 'Terminator Squad', 'Deep strike')
  await planStart(page, SQUAD, 'Embarked in Rhino')
  await page.getByRole('tab', { name: 'Deployment', exact: true }).click()
  // The tabs share one dialog, named by what it shows.
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /^vs / }).first().click()
  await dialog.getByRole('button', { name: /^Plan on terrain layout A/ }).click()
  await dialog.getByRole('button', { name: 'Place all', exact: true }).click()
  await expect(dialog.getByText('1/1 placed', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Take Rhino off the board', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Change reserves', exact: true }).click()
  await expect(startGroup(dialog, 'Deep strike')).toContainText('Terminator Squad')

  // Held back once it is down, a unit leaves the board on the way back to it, and the others stay.
  await dialog.getByRole('button', { name: `Remove ${SQUAD} from Rhino`, exact: true }).click()
  await page.getByRole('tab', { name: 'Deployment', exact: true }).click()
  await dialog.getByRole('button', { name: `Place ${SQUAD}`, exact: true }).click()
  await expect(dialog.getByText('2/2 placed', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Change reserves', exact: true }).click()
  await dialog.getByRole('button', { name: `Embark in Rhino: ${SQUAD}`, exact: true }).click()
  await expect(startGroup(dialog, 'Embarked in Rhino')).toContainText(SQUAD)
  await page.getByRole('tab', { name: 'Deployment', exact: true }).click()
  await expect(dialog.getByText('1/1 placed', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Take Rhino off the board', exact: true })).toBeVisible()

  // Somebody else reading the list plans a deployment alone, and never learns what is held back.
  const reader = await (await browser.newContext()).newPage()
  await reader.goto(page.url())
  await chooseRosterAction(reader, 'Plan deployment')
  const read = reader.getByRole('dialog')
  await expect(read.getByRole('button', { name: /^vs / }).first()).toBeVisible()
  await expect(read.getByRole('tab')).toHaveCount(0)
  await read.getByRole('button', { name: /^vs / }).first().click()
  await read.getByRole('button', { name: /^Plan on terrain layout A/ }).click()
  await expect(read.getByText('0/3 placed', { exact: true })).toBeVisible()
})

test('a phone plans a deployment on a map that fills the screen', async ({ browser }) => {
  const context = await browser.newContext({ viewport: PHONE, hasTouch: true })
  const page = await context.newPage()
  await signUp(page, uniqueName('Phone deployment'))
  await seededRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force' })
  for (const name of [SQUAD, 'Rhino']) await addUnit(page, name)
  await closePicker(page)
  await chooseRosterAction(page, 'Plan deployment')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /^vs / }).first().click()
  await dialog.getByRole('button', { name: /^Plan on terrain layout A/ }).click()
  const map = dialog.locator('[data-base-ui-swipe-ignore]')
  const unit = (name: string) => dialog.getByRole('listitem').getByRole('button', { name: new RegExp(`^${name}`) })
  await expect(unit('Rhino')).toBeInViewport()
  // What explains the board is in sight without looking for it.
  await expect(dialog.getByRole('list', { name: 'Key' })).toBeInViewport()
  await expect(dialog.getByRole('switch', { name: 'Shade what it can’t see' })).toBeChecked()
  // The frame stands still even when the board in it is panned or zoomed, so the drawing itself is measured.
  const drawing = map.locator('svg').first()
  const empty = (await drawing.boundingBox())!

  await unit('Rhino').click()
  const base = map.locator('[data-base]')
  await expect(base).toHaveCount(1)
  const placed = (await base.boundingBox())!
  const middleOf = async (drawn: Locator) => {
    const box = (await drawn.boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const drag = async (from: { x: number; y: number }, by: number) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + by, from.y, { steps: 5 })
    await page.mouse.up()
  }
  // Only a drag that starts on the unit moves it, picked or not.
  await drag({ x: empty.x + 60, y: empty.y + empty.height - 60 }, 40)
  expect(await base.boundingBox()).toEqual(placed)
  await drag(await middleOf(base), 40)
  await expect.poll(async () => Math.round((await base.boundingBox())!.x - placed.x)).toBeGreaterThan(30)
  // Picking and moving a unit leaves the map where it was.
  expect(await drawing.boundingBox()).toEqual(empty)
  // The list stays while a unit is picked, so another is always one press away.
  await unit(SQUAD).click()
  await dialog
    .getByRole('button', { name: `Take ${SQUAD} off the board`, exact: true })
    .first()
    .click()
  await expect(base).toHaveCount(1)
  await page.getByRole('button', { name: /^Undo/ }).click()
  await expect.poll(() => base.count()).toBeGreaterThan(1)

  // A second finger shows a drag was the start of a pinch, which puts the unit back.
  const rhino = map.locator('[data-base]', { has: page.locator('title', { hasText: /^Rhino/ }) })
  const before = (await rhino.boundingBox())!
  const finger = { x: before.x + before.width / 2, y: before.y + before.height / 2 }
  const session = await context.newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: { x: number; y: number }[]) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((point, id) => ({ ...point, id })) })
  await touch('touchStart', finger)
  await touch('touchMove', { x: finger.x + 15, y: finger.y })
  await touch('touchStart', { x: finger.x + 15, y: finger.y }, { x: finger.x + 60, y: finger.y + 60 })
  await touch('touchMove', finger, { x: finger.x + 100, y: finger.y + 100 })
  await touch('touchEnd')
  // Beside a picked unit, a drag looks around the zoomed map and leaves the unit where it stands on it.
  const whole = dialog.getByRole('button', { name: 'Whole map', exact: true })
  await expect(whole).toBeVisible()
  await unit('Rhino').click()
  const zoomed = (await drawing.boundingBox())!
  const stands = (await rhino.boundingBox())!.x - zoomed.x
  const frame = (await map.boundingBox())!
  await drag({ x: frame.x + frame.width - 60, y: frame.y + frame.height * 0.7 }, -40)
  await expect.poll(async () => Math.round((await drawing.boundingBox())!.x - zoomed.x)).toBeLessThan(-20)
  expect((await rhino.boundingBox())!.x - (await drawing.boundingBox())!.x).toBeCloseTo(stands, 0)
  await whole.click()
  await expect.poll(async () => Math.round((await rhino.boundingBox())!.x - before.x)).toBe(0)

  // Reserves are a trip from the map and back, with the board as it was.
  const shade = dialog.getByRole('switch', { name: 'Shade what it can’t see' })
  await shade.click()
  await dialog.getByRole('button', { name: 'Change reserves', exact: true }).click()
  await dialog.getByRole('tab', { name: 'Deployment', exact: true }).click()
  await expect(unit('Rhino')).toBeVisible()
  await expect(rhino).toHaveCount(1)
  await expect(shade).not.toBeChecked()

  // Empty ground lets a unit go.
  await unit('Rhino').click()
  // One in the list and one beside the map, for the unit that is picked.
  const removes = dialog.getByRole('button', { name: 'Take Rhino off the board', exact: true })
  await expect(removes).toHaveCount(2)
  const ground = (await drawing.boundingBox())!
  await page.mouse.click(ground.x + ground.width / 2, ground.y + ground.height / 2)
  await expect(removes).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(rhino).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Place all', exact: true }).click()
  await expect(rhino).toHaveCount(1)

  // The list can give its room to the map.
  await unit('Rhino').click()
  await dialog.getByRole('button', { name: 'Enlarge the map' }).click()
  await expect(unit('Rhino')).toBeHidden()
  expect((await drawing.boundingBox())!.height).toBeGreaterThan(ground.height)
  // The picked unit's bar lies over the enlarged map, clear of the way back from a pinch.
  const middle = { x: ground.x + ground.width / 2, y: ground.y + ground.height / 2 }
  await touch('touchStart', { x: middle.x - 20, y: middle.y }, { x: middle.x + 20, y: middle.y })
  await touch('touchMove', { x: middle.x - 60, y: middle.y }, { x: middle.x + 60, y: middle.y })
  await touch('touchEnd')
  await expect(removes).toHaveCount(1)
  await whole.click()
  await expect(rhino).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Show the unit list' }).click()
  // On its side, the phone has room for the list only beside the map.
  await page.setViewportSize({ width: PHONE.height, height: PHONE.width })
  await expect(unit('Rhino')).toBeInViewport()
  const beside = (await map.boundingBox())!
  expect((await unit('Rhino').boundingBox())!.x).toBeGreaterThan(beside.x + beside.width)
  await page.setViewportSize(PHONE)

  // Nothing has to be saved by hand: the plan is there after a reload, and stays when the roster changes.
  await drag(await middleOf(rhino), 30)
  await expect(dialog.getByText('Saved', { exact: true })).toBeVisible()
  const left = (await rhino.boundingBox())!
  await page.reload()
  await chooseRosterAction(page, 'Plan deployment')
  await expect.poll(async () => Math.round((await rhino.boundingBox())!.x - left.x)).toBe(0)

  // A save that fails keeps the board, and goes through on another try.
  await page.route('**/_serverFn/**', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()))
  await dialog.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(dialog.getByText('Not saved', { exact: true })).toBeVisible()
  await page.unroute('**/_serverFn/**')
  await dialog.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(dialog.getByText('Saved', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Place all', exact: true }).click()
  await expect(rhino).toHaveCount(1)
  await expect(dialog.getByText('Saved', { exact: true })).toBeVisible()
  const kept = (await rhino.boundingBox())!

  // A plan that can't be read is never taken for an empty layout, which the next placement would save over it.
  await page.reload()
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let reads = 0
  await page.route('**/_serverFn/**', async (route) => {
    const request = route.request()
    if (request.method() !== 'GET' || !decodeURIComponent(request.url()).includes('layoutId')) return route.continue()
    if (!reads++) return route.abort()
    await held
    return route.continue()
  })
  await chooseRosterAction(page, 'Plan deployment')
  await dialog.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(dialog.getByText('Opening your plan', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Place all', exact: true })).toHaveCount(0)
  release()
  await expect.poll(async () => Math.round((await rhino.boundingBox())!.x - kept.x)).toBe(0)
  await page.unroute('**/_serverFn/**')

  // Planning without it saves nothing.
  await page.reload()
  await page.route('**/_serverFn/**', (route) =>
    decodeURIComponent(route.request().url()).includes('layoutId') ? route.abort() : route.continue(),
  )
  await chooseRosterAction(page, 'Plan deployment')
  await dialog.getByRole('button', { name: 'Plan without saving', exact: true }).click()
  await expect(dialog.getByText(/changes here aren’t saved/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Place Rhino', exact: true }).click()
  await expect(rhino).toHaveCount(1)
  await expect(dialog.getByText('Saved', { exact: true })).toHaveCount(0)
  await page.unroute('**/_serverFn/**')

  // The roster changes, and the rest of the plan stays.
  await page.reload()
  // The picker is put away once a roster has units.
  const picker = page.getByRole('dialog', { name: 'Add units' })
  await retryUntilVisible(picker, () => page.getByRole('button', { name: 'Add units', exact: true }).click())
  await addUnit(page, 'Terminator Squad')
  await closePicker(page)
  await chooseRosterAction(page, 'Plan deployment')
  await expect(dialog.getByText('To place · 1', { exact: true })).toBeVisible()
  await expect.poll(async () => Math.round((await rhino.boundingBox())!.x - kept.x)).toBe(0)
})
