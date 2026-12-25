import { downloadOfflineAppAtOnce, waitForOfflineApp } from './offline'
import { PHONE, desktopContext, buildFaction, openSetupPart } from './account'
import { expect, test, type Page } from './test'
import { add, expectNoHorizontalOverflow } from './builder.harness'
import { screenshot } from './screenshots'

const phone = { width: 390, height: 900 }

test('Custodes codex presentation', async ({ page, context }) => {
  await downloadOfflineAppAtOnce(page)
  test.setTimeout(240_000)
  await page.setViewportSize(desktopContext.viewport)
  await page.goto('/rosters/new')
  await buildFaction(page, 'Adeptus Custodes')
  let setup = await openSetupPart(page, 'Detachments')
  await expectSetup(page)
  await setup.getByRole('button', { name: 'Select Aquilan Shield', exact: true }).click()
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    // Its sheet on a phone is another element than the popover, holding the same choice.
    setup = await openSetupPart(page, 'Detachments')
    if (viewport === phone) await expectSetup(page)
    await screenshot(page, `custodes-setup-${viewport.width}.png`)
  }
  await page.setViewportSize(desktopContext.viewport)
  await setup.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(setup).toBeHidden()
  const builder = page.url()
  await add(page, 'Allarus Custodians')
  await page.getByRole('button', { name: 'Allarus Custodians', exact: true }).click()
  await expectLoadout(page)
  // Allarus Custodians build from VS Data, which swaps the whole squad's spears for axes at once.
  await page.getByRole('button', { name: 'Castellan Axe', exact: true }).click()
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('2x Castellan Axe')
  await page.getByRole('button', { name: 'More models in Allarus Custodians', exact: true }).click()
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('3x Castellan Axe')
  await page.getByRole('button', { name: 'Fewer models in Allarus Custodians', exact: true }).click()
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('2x Castellan Axe')
  await page.getByRole('button', { name: 'More Vexilla', exact: true }).click()
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('Vexilla')
  await expect(page.locator('[data-characteristic="OC"] .readout')).toHaveText('3')
  await expectNoHorizontalOverflow(page.locator('body'))
  await page.locator('[data-slot="unit-profile"]').scrollIntoViewIfNeeded()
  await screenshot(page, `custodes-loadout-${desktopContext.viewport.width}.png`)

  await page.setViewportSize(phone)
  await page.getByRole('button', { name: 'Back to roster', exact: true }).click()
  await page.getByRole('button', { name: 'Add units', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Add Allarus Custodians', exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Allarus Custodians', exact: true }).click()
  await expectLoadout(page)
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('2x Castellan Axe')
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('Vexilla')
  await page.getByRole('button', { name: 'More models in Allarus Custodians', exact: true }).click()
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('3x Castellan Axe')
  await page.getByRole('button', { name: 'Fewer models in Allarus Custodians', exact: true }).click()
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('2x Castellan Axe')
  await expect(page.locator('[data-characteristic="OC"] .readout')).toHaveText('3')
  await expectNoHorizontalOverflow(page.locator('body'))
  await page.locator('[data-slot="unit-profile"]').scrollIntoViewIfNeeded()
  await screenshot(page, `custodes-loadout-${phone.width}.png`)
  await page.getByRole('button', { name: 'Back to roster', exact: true }).click()
  await page.setViewportSize(desktopContext.viewport)
  await expect
    .poll(() => storedPick(page))
    .toEqual({ models: { [ALLARUS]: 2 }, options: { [AXES]: { [AXE]: 2 }, [WARGEAR]: { [VEXILLA]: 1 } } })

  await page.reload()
  await expect(page.locator('[data-rules-version]')).toHaveCount(0)
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('Vexilla')
  await page.goto('/factions/adeptus-custodes')
  await expect(page).toHaveURL(/\/factions\/adeptus-custodes$/)
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    await expect(page.locator('[data-faction-mark]')).toHaveCSS('background-color', 'rgb(191, 155, 48)')
    await expect(page.locator('main header [data-rules-version]')).toHaveCount(0)
    await screenshot(page, `custodes-reference-${viewport.width}.png`)
  }
  await page.goto('/factions/adeptus-custodes/datasheets/allarus-custodians')
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    await expect(page.locator('[data-rules-version]')).toHaveCount(0)
    await expect(page.locator('[data-faction-mark]')).toHaveCSS('background-color', 'rgb(191, 155, 48)')
    await expectNoHorizontalOverflow(page.locator('body'))
    await screenshot(page, `custodes-datasheet-${viewport.width}.png`)
  }
  await page.setViewportSize(desktopContext.viewport)
  await waitForOfflineApp(page)
  await context.setOffline(true)
  await page.goto(builder)
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('2x Castellan Axe')
  await page.getByRole('button', { name: 'Allarus Custodians', exact: true }).click()
  await page.getByRole('button', { name: 'More models in Allarus Custodians', exact: true }).click()
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('3x Castellan Axe')
  const storedModels = async () => (await storedPick(page))?.models[ALLARUS]
  await expect.poll(storedModels).toBe(3)
  await page.getByRole('button', { name: 'Fewer models in Allarus Custodians', exact: true }).click()
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('2x Castellan Axe')
  await expect(page.locator('[data-characteristic="OC"] .readout')).toHaveText('3')
  await expect(page.getByText('Invulnerable save', { exact: true })).toBeVisible()
  await expect.poll(storedModels).toBe(2)
  await page.reload()
  await expect(page.locator('[data-unit="Allarus Custodians"]')).toContainText('2x Castellan Axe')
  await context.setOffline(false)
})

const UNIT = 'adeptus-custodes.allarus-custodians'
const ALLARUS = `${UNIT}.allarus-custodians`
const AXES = `${UNIT}.allarus-custodians-guardian-spear`
const AXE = `${UNIT}.castellan-axe`
const WARGEAR = `${UNIT}.allarus-custodians-wargear`
const VEXILLA = `${UNIT}.vexilla`

/** The guest draft's Allarus Custodians as the builder saved them: a VS pick's models and options. */
const storedPick = (page: Page) =>
  page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('praetorium.guest-draft') ?? 'null')?.draft.picks[0]?.vs as
        | { models: Record<string, number>; options: Record<string, Record<string, number>> }
        | undefined,
  )

async function expectSetup(page: Page) {
  await expect(page.locator('[data-slot="roster-setup-bar"] [data-faction-mark]')).toHaveCSS('background-color', 'rgb(191, 155, 48)')
}

async function expectLoadout(page: Page) {
  await expect(page.locator('[data-rules-version]')).toHaveCount(0)
  await expect(page.locator('[data-faction-mark]').first()).toHaveCSS('background-color', 'rgb(191, 155, 48)')
  await expect(page.getByRole('button', { name: 'Select 3 models', exact: true })).toHaveCount(0)
  await expect(page.getByText('Invulnerable save', { exact: true })).toBeVisible()
}

test('faction index cards work with touch', async ({ browser }) => {
  const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  await page.goto('/factions')
  const row = page.locator('[data-faction="Adeptus Custodes"]')
  await row.scrollIntoViewIfNeeded()
  await expect(row).not.toContainText('rules versions')
  await row.getByRole('link').first().tap()
  await expect(page).toHaveURL(/\/factions\/adeptus-custodes$/)
  await expect(page.getByRole('combobox', { name: 'Rules version' })).toHaveCount(0)
  await expectNoHorizontalOverflow(page.locator('body'))
  await page.goto('/factions/adeptus-custodes/rules/unknown-version')
  await expect(page).toHaveURL(/\/factions\/adeptus-custodes$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Adeptus Custodes', exact: true })).toBeVisible()
  await context.close()
})
