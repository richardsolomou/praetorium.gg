import { expect, test } from './test'
import {
  waitForRosterSave,
  chooseRosterAction,
  isRosterSave,
  takeWargear,
  PHONE,
  spelled,
  spelledAttribute,
  openSetupPart,
  pressBattleSize,
  pressDetachments,
} from './account'
import { shot, expectNoHorizontalOverflow, expectNotAttachable, openBuilder, add, arrangeByRole, attach } from './builder.harness'
import { screenshot } from './screenshots'

test("Pantheon of Woe adds a C'tan shard's required enhancement", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Necrons', 'Pantheon of Woe')
  await page.getByLabel('Add a unit').fill("C'tan Shard of the Deceiver")
  const pickerRow = page.locator(spelledAttribute('data-picker-unit', "C'tan Shard of the Deceiver"))
  await expect(pickerRow).toContainText('375 pts')
  await shot(pickerRow, 'pantheon-picker-price.png')
  await page.setViewportSize(PHONE)
  await page.getByRole('button', { name: 'Add units', exact: true }).click()
  await expect(pickerRow).toContainText('375 pts')
  await shot(pickerRow, 'pantheon-picker-price-phone.png')
  await page.setViewportSize({ width: 1600, height: 900 })
  await add(page, "C'tan Shard of the Deceiver")

  const card = page.locator(spelledAttribute('data-unit', "C'tan Shard of the Deceiver"))
  await expect(card).toContainText('375 pts')
  await expect(card).toContainText('Enhancement')
  await expect(card).toContainText('Singularity Matrix')
  await expect(card.locator('li').filter({ hasText: 'Singularity Matrix' })).toHaveCount(0)
  await shot(card, 'pantheon-forced-enhancement.png')

  await page
    .getByRole('button', { name: spelled("C'tan Shard of the Deceiver", { start: true }) })
    .first()
    .click()
  const unit = page.locator('aside[aria-label="Loadout"]')
  await expect(unit.getByRole('button', { name: 'Feel No Pain 5+', exact: true })).toBeVisible()
  await expect(unit.getByRole('button', { name: 'Deadly Demise D6', exact: true })).toBeVisible()
  await shot(unit, 'pantheon-datasheet-abilities.png')
  // The shard reads VS Data's sheet, which prints the ability the Enhancement gives on the Enhancement's own card rather
  // than again among the unit's abilities.
  const matrix = unit.getByRole('group', { name: spelled("C'tan Shard of the Deceiver Enhancement") }).getByRole('article')
  await expect(matrix).toContainText('Singularity Matrix')
  await expect(matrix).toContainText('Lord of Deceit (Aura)')
  await shot(matrix, 'pantheon-singularity-matrix.png')

  await page.getByLabel('Add a unit').fill('Imotekh the Stormlord')
  await page.getByRole('button', { name: 'View Imotekh the Stormlord datasheet' }).click()
  const datasheet = page.locator('aside[aria-label="Datasheet"]')
  const noble = datasheet.getByText('Noble', { exact: true })
  await expect(noble).toHaveCSS('color', 'rgb(155, 208, 169)')
  await expect(datasheet.getByText('Character', { exact: true })).toHaveCSS('color', 'rgb(155, 208, 169)')
  await expect(datasheet.getByRole('button', { name: 'Leader', exact: true })).toBeVisible()
  const canLead = datasheet.getByRole('heading', { name: 'Can lead' }).locator('..')
  await expect(canLead.getByRole('button', { name: 'Immortals', exact: true })).toBeVisible()
  await expect(datasheet.getByRole('button', { name: 'Add to list' })).toBeVisible()
  await expect(datasheet.getByRole('button', { name: 'Ignores Cover', exact: true })).toHaveCSS('font-size', '14.625px')
  await shot(datasheet, 'imotekh-datasheet-tags.png')
  await page.setViewportSize(PHONE)
  await expect(noble).toBeVisible()
  await shot(datasheet, 'imotekh-datasheet-tags-phone.png')

  await page.setViewportSize({ width: 1600, height: 900 })
  await page.getByLabel('Add a unit').fill('Plasmancer')
  await page.getByRole('button', { name: 'View Plasmancer datasheet' }).click()
  await expect(datasheet.getByRole('heading', { name: 'Harbinger of Destruction' })).toBeVisible()
  await expect(datasheet.getByRole('button', { name: 'Support', exact: true })).toBeVisible()
  const canSupport = datasheet.getByRole('heading', { name: 'Can support' }).locator('..')
  await canSupport.getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(datasheet.getByRole('heading', { name: 'Immortals', exact: true })).toBeVisible()
  await expect(datasheet.getByRole('heading', { name: 'Can be led by' })).toBeVisible()
  await expect(datasheet.getByRole('heading', { name: 'Can be supported by' })).toBeVisible()
  await datasheet.getByRole('button', { name: 'Add to list' }).click()
  await expect(page.locator('[data-unit="Immortals"]')).toBeVisible()
  await shot(datasheet, 'plasmancer-roster-datasheet.png')

  await page.goto('/factions/necrons/datasheets/imotekh-the-stormlord')
  const referenceHeader = page.locator('main > header')
  await expect(referenceHeader.locator('[data-faction-mark="necrons"]')).toBeVisible()
  // The keywords close the Abilities block, as in the roster editor.
  const referenceKeywords = page.locator('#keyword-rules')
  await expect(referenceKeywords.getByText('Noble', { exact: true })).toHaveCSS('color', 'rgb(155, 208, 169)')
  await shot(referenceKeywords, 'imotekh-reference-tags.png')
  await page.goto('/factions/necrons/datasheets/lokhust-lord')
  const lokhustProfile = page.locator('main section').first()
  await expect(page.getByText('Models', { exact: true })).toHaveCount(0)
  await expect(page.locator('main').getByRole('heading', { name: 'Invulnerable save' })).toBeVisible()
  await expect(page.locator('main [data-slot="invulnerable-save"]').getByText('4+', { exact: true })).toBeVisible()
  await shot(lokhustProfile, 'lokhust-lord-characteristics.png')
})

test('unit upgrades stay separate from character enhancements', async ({ page }) => {
  await openBuilder(page, 'Necrons', 'Skyshroud Spearhead')
  await add(page, 'Lokhust Destroyers')
  await page
    .getByRole('button', { name: /^Lokhust Destroyers/ })
    .first()
    .click()

  const upgrades = page.getByRole('group', { name: 'Lokhust Destroyers Unit upgrades' })
  const madness = upgrades.getByRole('button', { name: 'Select Deepening Madness' })
  await expect(madness).toBeVisible()
  const madnessOption = madness.locator('xpath=ancestor::article')
  await expect(madnessOption.locator('[data-rule-summary]')).toHaveCSS('font-family', /^"Sofia Sans Semi Condensed Variable"/)
  await shot(madnessOption, 'deepening-madness-option.png')
  await page.setViewportSize(PHONE)
  await shot(madnessOption, 'deepening-madness-option-phone.png')
  await page.setViewportSize({ width: 1280, height: 720 })
  const optionBox = await madnessOption.boundingBox()
  await madnessOption.click({ position: { x: 20, y: (optionBox?.height ?? 20) - 10 } })
  await expect(madness).toHaveAttribute('aria-pressed', 'true')
  const card = page.locator('[data-unit="Lokhust Destroyers"]')
  await expect(card).toContainText('Upgrade')
  await expect(card).toContainText('Deepening Madness')
  await expect(card.locator('li').filter({ hasText: 'Deepening Madness' })).toHaveCount(0)
  await upgrades.getByLabel('Set alert for Deepening Madness').click()
  const reminder = page.getByRole('dialog', { name: 'Deepening Madness' })
  await expect(reminder).toBeVisible()
  await reminder.getByRole('button', { name: 'Cancel' }).click()
  await shot(card, 'deepening-madness-upgrade.png')

  await chooseRosterAction(page, 'Export')
  const exportDialog = page.getByRole('dialog', { name: 'Export roster' })
  // The export writes an upgrade on a bullet of its own, as the official app does, never as an Enhancement.
  await expect(exportDialog.locator('pre')).toContainText(/\nLokhust Destroyers \([^)]*\)\n {2}• Deepening Madness\n/)
  await expect(exportDialog.locator('pre')).not.toContainText('Enhancement: Deepening Madness')
  await shot(exportDialog, 'deepening-madness-export.png')
  await exportDialog.getByRole('button', { name: 'Close' }).click()

  // The upgrade appends [ASSAULT] to the weapon, and a keyword nothing on the
  // datasheet links is still a rule a player can read — with what put it there.
  const assault = page.getByRole('button', { name: 'Assault', exact: true }).first()
  await expect(assault).toBeVisible()
  await assault.hover()
  await expect(page.getByRole('tooltip').locator('[data-rule-summary]')).toHaveText(/\S/)
  await expect(page.getByRole('tooltip')).toContainText('Added by Deepening Madness')
  await expect(assault).toHaveClass(/text-info/)
  await shot(page.getByRole('tooltip'), 'added-keyword-tooltip.png')
  await page.mouse.move(0, 0)
  await expect(page.getByRole('tooltip')).toBeHidden()

  await page.setViewportSize({ width: 1600, height: 900 })
  await add(page, 'Lokhust Heavy Destroyers')
  await page
    .getByRole('button', { name: /^Lokhust Heavy Destroyers/ })
    .first()
    .click()
  await page
    .getByRole('group', { name: 'Lokhust Heavy Destroyers Unit upgrades' })
    .getByRole('button', { name: 'Select Deepening Madness' })
    .click()
  await expect(page.getByText('Could not check every rule')).toHaveCount(0)
  await screenshot(page, 'shared-deepening-madness.png', { fullPage: true })

  await page.goto('/factions/necrons/reference/detachments/skyshroud-spearhead')
  const unitUpgrades = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Unit upgrades' }) })
  await expect(unitUpgrades).toContainText('Deepening Madness')
  const enhancements = page.locator('section').filter({ has: page.getByText('Enhancements', { exact: true }) })
  await expect(enhancements).not.toContainText('Deepening Madness')
  await screenshot(page, 'skyshroud-unit-upgrades.png', { fullPage: true })
})

test('a detachment rule marks the weapon abilities it grants', async ({ page }) => {
  await openBuilder(page, 'Necrons', 'Starshatter Arsenal')
  await add(page, 'Doomsday Ark')
  await page.locator('[data-unit="Doomsday Ark"]').getByRole('button', { name: 'Doomsday Ark', exact: true }).click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  const assault = loadout.getByRole('button', { name: 'Assault', exact: true }).first()
  await expect(assault).toHaveClass(/text-info/)
  await assault.hover()
  // VS Data credits the Detachment rule that grants it, Relentless Onslaught, rather than the Detachment.
  await expect(page.getByRole('tooltip')).toContainText('Added by Relentless Onslaught')
  await page.mouse.move(0, 0)
  await page.setViewportSize(PHONE)
  await expect(assault).toBeVisible()
})

test('weapon swaps keep fixed profiles stable while saving', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page)
  await add(page, 'Tomb Blades')
  const loadout = page.locator('aside[aria-label="Loadout"]')
  for (const width of [1600, 390]) {
    await page.setViewportSize({ width, height: 900 })
    if (width === 390) await loadout.getByRole('button', { name: 'Back to roster', exact: true }).click()
    await page.locator('[data-unit="Tomb Blades"]').getByRole('button', { name: 'Tomb Blades', exact: true }).click()
    // The close combat weapon every Tomb Blade keeps is the fixed profile a swap must not disturb.
    await expect(loadout.getByRole('listitem', { name: 'Close combat weapon', exact: true })).toContainText(/^Close combat weapon\s*3/)
    const initialProfiles = await loadout
      .locator('li')
      .evaluateAll((items) => items.map((item) => item.textContent ?? '').filter((text) => text.startsWith('Close combat weapon')))
    await loadout.evaluate((pane) => {
      const frames: string[][] = []
      Object.assign(window, { weaponSummaryFrames: frames })
      new MutationObserver(() => {
        frames.push(
          [...pane.querySelectorAll('li')].map((item) => item.textContent ?? '').filter((text) => text.startsWith('Close combat weapon')),
        )
      }).observe(pane, { childList: true, subtree: true, characterData: true })
    })
    await page.route('**/_serverFn/**', async (route) => {
      if (!isRosterSave(route.request())) {
        await route.continue()
        return
      }
      const response = await route.fetch()
      await new Promise((resolve) => setTimeout(resolve, 500))
      await route.fulfill({ response })
    })
    await waitForRosterSave(page, async () => {
      await loadout.getByRole('button', { name: 'More Particle beamer', exact: true }).click()
      await loadout.getByRole('button', { name: 'More Particle beamer', exact: true }).click()
      await expect(loadout.getByLabel('Particle beamer count', { exact: true })).toHaveText('2')
    })
    await screenshot(page, `tomb-blades-weapon-swap-${width}.png`, { animations: 'disabled' })
    await waitForRosterSave(page, async () => {
      await loadout.getByRole('button', { name: 'Fewer Particle beamer', exact: true }).click()
      await loadout.getByRole('button', { name: 'Fewer Particle beamer', exact: true }).click()
    })
    await expect(loadout.getByLabel('Particle beamer count', { exact: true })).toHaveText('0')
    await expectNoHorizontalOverflow(loadout)
    const frames = await page.evaluate(() => (window as unknown as { weaponSummaryFrames: string[][] }).weaponSummaryFrames)
    expect(frames.length).toBeGreaterThan(0)
    expect(frames.every((profiles) => profiles.join(',') === initialProfiles.join(','))).toBe(true)
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('wargear abilities are explained beside their choices', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page)
  await add(page, 'Tomb Blades')
  await page
    .getByRole('button', { name: /^Tomb Blades/ })
    .first()
    .click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  // Shadowloom's ability is the one Game Datacards prints, which VS Data summarizes.
  const shadowloom = loadout.getByRole('listitem').filter({ hasText: 'Shadowloom' })
  await expect(shadowloom.locator('[data-slot="option-abilities"] [data-rule-summary]')).not.toHaveCount(0)

  await expect(loadout.getByLabel('Tomb Blades models')).toHaveText('3')
  await loadout.getByRole('button', { name: 'More Shadowloom' }).click()
  await expect(loadout.getByLabel('Shadowloom count')).toHaveText('1')
  await expect(loadout.getByLabel('Tomb Blades models')).toHaveText('3')
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await expect(loadout.getByLabel('Tomb Blades models')).toHaveText('3')
  await expect(page.locator('[data-unit="Tomb Blades"]')).toBeVisible()
  await loadout.getByRole('button', { name: 'Fewer Shadowloom' }).click()
  await expect(loadout.getByLabel('Shadowloom count')).toHaveText('0')
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await expect(loadout.getByLabel('Tomb Blades models')).toHaveText('3')
  await loadout.getByRole('button', { name: 'More models in Tomb Blades' }).click()
  await expect(loadout.getByLabel('Tomb Blades models')).toHaveText('4')
  await loadout.getByRole('button', { name: 'Fewer models in Tomb Blades' }).click()
  await expect(loadout.getByLabel('Tomb Blades models')).toHaveText('3')

  for (const models of ['4', '5', '6']) {
    await loadout.getByRole('button', { name: 'More models in Tomb Blades' }).click()
    await expect(loadout.getByLabel('Tomb Blades models')).toHaveText(models)
  }
  await loadout.getByRole('button', { name: 'More Shadowloom' }).click()
  await expect(loadout.getByLabel('Shadowloom count')).toHaveText('1')
  await loadout.getByRole('button', { name: 'More Shadowloom' }).click()
  await expect(loadout.getByLabel('Shadowloom count')).toHaveText('2')
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await loadout.getByRole('button', { name: 'Fewer models in Tomb Blades' }).click()
  await expect(loadout.getByLabel('Tomb Blades models')).toHaveText('5')
  await loadout.getByRole('button', { name: 'Fewer models in Tomb Blades' }).click()
  await loadout.getByRole('button', { name: 'Fewer models in Tomb Blades' }).click()
  await expect(loadout.getByLabel('Tomb Blades models')).toHaveText('3')

  // Both presses land before the next price returns and fold against the list.
  await loadout.getByRole('button', { name: 'More Particle beamer' }).click()
  await loadout.getByRole('button', { name: 'More Particle beamer' }).click()
  await expect(loadout.getByLabel('Particle beamer count')).toHaveText('2')
  await expect(loadout.getByLabel('Twin gauss blaster count')).toHaveText('1 of 3')
  await expect(loadout.getByLabel('Twin tesla carbine count')).toHaveText('0')

  await expect(loadout.getByLabel('Shieldvanes count')).toHaveText('0')
  for (const count of ['1', '2', '3']) {
    await loadout.getByRole('button', { name: 'More Shieldvanes' }).click()
    await expect(loadout.getByLabel('Shieldvanes count')).toHaveText(count)
  }
  await expect(page.getByRole('button', { name: /M 8", modified from 12"/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Sv 3\+, modified from 4\+/ })).toBeVisible()
  await screenshot(page, 'tomb-blades-shieldvanes.png', { fullPage: true })
})

/**
 * An enhancement changes what the bearer's weapons do, and the loadout has to say so,
 * even though the sheet that lists what a unit could take is fetched without the list.
 */
test('an enhancement changes the weapons of the model bearing it', async ({ page }) => {
  await arrangeByRole(page)
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Necrons', 'Cursed Legion')
  await add(page, 'Overlord')
  await page
    .locator('[data-unit="Overlord"]')
    .getByRole('button', { name: /^Overlord/ })
    .click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(loadout.getByText(/Overlord[’']s blade/)).not.toHaveCount(0)
  await expect(page.getByRole('button', { name: /A 6, modified from 4/ })).toHaveCount(0)

  await loadout.getByRole('button', { name: 'Select Destroyer Ankh' }).click()
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')

  // The ankh adds two to the Move of the bearer's unit and two to the Attacks of the
  // melee weapons it carries, and says as much on both.
  await expect(page.getByRole('button', { name: /M 7", modified from 5" by Destroyer Ankh/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /A 6, modified from 4 by Destroyer Ankh/ }).first()).toBeVisible()
  await screenshot(page, 'destroyer-ankh.png', { fullPage: true })

  // A weapon the Overlord could take rather than the one it holds is a plain name in the
  // dropdown of what it holds; taken, it says what it does in this list: the ankh makes
  // it DESTROYER CULT, which Cold Fervour gives +2 Strength.
  await waitForRosterSave(page, () => takeWargear(loadout, 'Staff of light'))
  await expect(loadout.locator('li[aria-label="Staff of light"][data-taken]')).toHaveCount(1)
  await expect(page.getByRole('button', { name: /S 7, modified from 5 by Cold Fervour/ }).first()).toBeVisible()
  // The blade goes back for what follows.
  await waitForRosterSave(page, () => takeWargear(loadout, 'Overlord’s blade and Tachyon arrow'))

  // Cursed Legion does not modify Immortals without an eligible leader.
  await page.getByLabel('Add a unit').fill('Immortals')
  await page.getByRole('button', { name: 'View Immortals datasheet' }).click()
  const datasheet = page.locator('aside[aria-label="Datasheet"]')
  await expect(datasheet).toBeVisible()
  await expect(datasheet.getByRole('heading', { name: 'Gauss blaster' }).locator('..').getByText('5', { exact: true })).toBeVisible()
  await expect(page.locator('[data-unit="Immortals"]')).toHaveCount(0)
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('18px')
  await screenshot(page, 'unit-preview.png')
  await add(page, 'Immortals')
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  const gauss = loadout.getByRole('listitem', { name: 'Gauss blaster', exact: true })
  await expect(gauss.getByText('5', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /modified from 5 by (Cursed Legion|Cold Fervour)/ })).toHaveCount(0)

  // Attached, the two are one unit: the ankh moves the models it has joined, and
  // leaves their weapons alone.
  await attach(page, 'Overlord', 'Immortals')
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await expect(page.locator('[data-unit="Overlord"]')).toContainText('Leading')
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(page.getByRole('button', { name: /M 7", modified from 5" by Destroyer Ankh/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /modified from 2 by Destroyer Ankh/ })).toHaveCount(0)
  await screenshot(page, 'destroyer-ankh-attached.png', { fullPage: true })

  /*
   * A supporting character joins the same unit, which makes the three of them one
   * unit: the ankh moves every model in it, so the Chronomancer's own relic and the
   * Overlord's both reach it. Reading only what a character is attached to told it
   * nothing about the character standing beside it.
   */
  await add(page, 'Chronomancer')
  const chronomancer = page.locator('[data-unit="Chronomancer"]')
  await attach(page, 'Chronomancer', 'Immortals')
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await chronomancer.getByRole('button', { name: 'Chronomancer', exact: true }).click()
  await loadout.getByRole('button', { name: 'Select Murdermind' }).click()
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  // Three inches from the relic it bears, two from the one its unit's Overlord bears.
  await expect(page.getByRole('button', { name: 'M 10", modified from 5" by Destroyer Ankh, Murdermind' })).toBeVisible()
  await screenshot(page, 'attached-unit-modifiers.png', { fullPage: true })

  // The rows under a unit's name are part of its card: the one saying who it is
  // standing with opens it, as clicking the name does.
  const supporting = chronomancer.getByText('Supporting', { exact: true })
  const row = (await supporting.boundingBox())!
  await page.mouse.click(row.x + row.width / 2, row.y + row.height / 2)
  await expect(chronomancer.getByRole('button', { name: 'Chronomancer', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(chronomancer.getByRole('button', { name: 'Chronomancer', exact: true })).toHaveAttribute('aria-pressed', 'false')
  const enhancement = chronomancer.getByText('Murdermind', { exact: true })
  const enhancementRow = (await enhancement.boundingBox())!
  await page.mouse.click(enhancementRow.x + enhancementRow.width / 2, enhancementRow.y + enhancementRow.height / 2)
  await expect(chronomancer.getByRole('button', { name: 'Chronomancer', exact: true })).toHaveAttribute('aria-pressed', 'true')

  // And a unit is led by one character, so the second Overlord is not offered it.
  await add(page, 'Overlord')
  const second = page.locator('[data-unit="Overlord"]').nth(1)
  await expect(second).toBeVisible()
  await expectNotAttachable(second, 'Overlord', 'Immortals')

  // One relic, one army. VS Data's army rules say so, once, and it is the player's to undo.
  await second.getByRole('button', { name: 'Overlord', exact: true }).click()
  await loadout.getByRole('button', { name: 'Select Destroyer Ankh' }).click()
  await expect(page.getByText(/Destroyer Ankh is taken at most once/)).toHaveCount(1)
  await screenshot(page, 'enhancement-once-per-army.png', { fullPage: true })

  // An enhancement choice shows its description when the rule and catalogue names differ.
  await add(page, 'Skorpekh Lord')
  await page
    .locator('[data-unit="Skorpekh Lord"]')
    .getByRole('button', { name: /^Skorpekh Lord/ })
    .click()
  const mark = page.getByRole('group', { name: /Skorpekh Lord Enhancements/ }).getByRole('button', { name: 'Select Mark of the Nekrosor' })
  await expect(mark).toBeVisible()
  const option = mark.locator('xpath=ancestor::article')
  await expect(option.locator('[data-rule-summary]')).toBeVisible()
  await shot(option, 'nekrosor-enhancement.png')
})

/**
 * The same shape of enhancement in another book, and the scopes the data uses for it.
 * A Master Artisan adds one to the bearer's Wounds — written against the model — and
 * one to the Toughness of every model in its unit, written against the whole group.
 * Both scopes apply.
 */
test('an enhancement adds to the bearer and to the unit around it', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Drukhari', 'Covenite Coterie')
  await add(page, 'Haemonculus')
  await page
    .locator('[data-unit="Haemonculus"]')
    .getByRole('button', { name: /^Haemonculus/ })
    .click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  await loadout.getByRole('button', { name: 'Select Master Artisan' }).click()
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')

  await expect(page.getByRole('button', { name: /W \d+, modified from \d+ by Master Artisan/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /T \d+, modified from \d+ by Master Artisan/ })).toBeVisible()
  await screenshot(page, 'master-artisan.png', { fullPage: true })
})

/**
 * Two sources name the same weapon: VS Data gives a staff of light two profiles, and
 * the rules source spells the same two as "Staff of light (Ranged)" and "(Melee)". A
 * character carrying the staff shows it once.
 */
test('a weapon both sources name is drawn once', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page)
  await add(page, 'Lokhust Lord')
  await page
    .locator('[data-unit="Lokhust Lord"]')
    .getByRole('button', { name: /^Lokhust Lord/ })
    .click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  const staff = loadout.getByRole('listitem', { name: 'Staff of light', exact: true })
  await expect(staff).toHaveCount(1)
  // One weapon with two profiles under its one name: one to shoot with, one to fight with, each read at
  // the profile so the fighting one has no range or ballistic skill.
  await expect(staff.getByText('Range', { exact: true })).toHaveCount(2)
  await expect(loadout.getByRole('heading', { name: /Staff of light \(/ })).toHaveCount(0)
  await expect(staff.getByText('Melee"')).toHaveCount(0)
  await expect(staff.getByText('WS', { exact: true })).toHaveCount(1)
  await screenshot(page, 'lokhust-lord-staff.png', { fullPage: true })
})

test('a squad keeps the weapons it was given while a specialist is armed', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Dark Angels', 'Wrath of the Rock')
  await add(page, 'Sternguard Veteran Squad')
  await page
    .getByRole('button', { name: /^Sternguard Veteran Squad/ })
    .first()
    .click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  await loadout.getByRole('button', { name: 'More models in Sternguard Veteran Squad' }).click()
  await expect(loadout.getByLabel('Sternguard Veteran Squad models')).toHaveText('10')
  // The sergeant carries his own weapons, so every count here is the squad's.
  const veterans = loadout.locator('section').filter({ has: page.getByLabel('Sternguard Veteran models', { exact: true }) })
  await expect(veterans.getByLabel('Artificer Firearm count')).toHaveText('9 of 9')

  await veterans.getByRole('button', { name: 'More Pyrecannon' }).click()
  await expect(veterans.getByLabel('Pyrecannon count')).toHaveText('1')
  await expect(veterans.getByLabel('Artificer Firearm count')).toHaveText('8 of 9')
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')

  await veterans.getByRole('button', { name: 'More Heavy Bolter' }).click()
  await expect(veterans.getByLabel('Heavy Bolter count')).toHaveText('1')
  await expect(veterans.getByLabel('Artificer Firearm count')).toHaveText('7 of 9')
  await expect(veterans.getByLabel('Pyrecannon count')).toHaveText('1')
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await expect(page.locator('[data-unit="Sternguard Veteran Squad"]')).toContainText('Pyrecannon')
  await screenshot(page, 'sternguard-specialist-weapons.png', { fullPage: true })

  // Putting the pyrecannon down hands its body back rather than shrinking the squad.
  await veterans.getByRole('button', { name: 'Fewer Pyrecannon' }).click()
  await expect(veterans.getByLabel('Pyrecannon count')).toHaveText('0')
  await expect(veterans.getByLabel('Artificer Firearm count')).toHaveText('8 of 9')
  await expect(veterans.getByLabel('Sternguard Veteran models')).toHaveText('9')
  await expect(loadout.getByLabel('Sternguard Veteran Squad models')).toHaveText('10')
})

/**
 * A free swap names the weapons it brings on the roster card as in the loadout: card and
 * loadout answer the same question and have to agree.
 */
test('a free swap shows on the roster card as well as the loadout', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Deathwatch', 'Black Spear Task Force')
  // Deathwatch excludes Scouts from its unit picker.
  await page.getByLabel('Add a unit').fill('Scout')
  await expect(page.getByRole('button', { name: /Add Scout/ })).toHaveCount(0)
  await add(page, 'Decimus Kill Team')
  await page
    .getByRole('button', { name: /^Decimus Kill Team/ })
    .first()
    .click()

  // A kill team joins at its smallest, one veteran of each kind.
  const card = page.locator('[data-unit="Decimus Kill Team"]')
  await expect(card).toContainText('Heavy Thunder Hammer')
  await expect(card).toContainText('Power Weapon')
  await expect(card).not.toContainText('Storm Shield')

  // The kill team builds from VS Data, which swaps the hammer veteran's whole loadout at once.
  const loadout = page.locator('aside[aria-label="Loadout"]')
  const hammer = 'Bolt Pistol and Heavy Thunder Hammer'
  const shield = 'Power Weapon and Storm Shield'
  await loadout.getByRole('combobox', { name: `Change ${hammer}`, exact: true }).click()
  await page.getByRole('option', { name: shield, exact: true }).click()
  await expect(loadout.getByRole('combobox', { name: `Change ${shield}`, exact: true })).toBeVisible()
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')

  // The hammer was the only one, so it goes: the shield and a second power weapon
  // are what that veteran holds now.
  await expect(card).toContainText('Storm Shield')
  await expect(card).toContainText('2x Power Weapon')
  await expect(card).not.toContainText('Heavy Thunder Hammer')
  await screenshot(page, 'decimus-swap-on-card.png', { fullPage: true })

  await loadout.getByRole('combobox', { name: `Change ${shield}`, exact: true }).click()
  await page.getByRole('option', { name: hammer, exact: true }).click()
  await expect(loadout.getByRole('combobox', { name: `Change ${hammer}`, exact: true })).toBeVisible()
  await expect(card).toContainText('Heavy Thunder Hammer')
  await expect(card).not.toContainText('Storm Shield')
})

test('detachment combinations follow the 11th edition allowance', async ({ page }) => {
  await openBuilder(page)
  await add(page, 'Immortals')

  await pressBattleSize(page, /^Incursion/)
  await expect(page.getByRole('button', { name: 'Battle size: Incursion', exact: true })).toBeVisible()
  // One detachment is allowed at any cost, so it still fits; nothing joins it.
  let setup = await openSetupPart(page, 'Detachments')
  await expect(setup.getByText('3 DP used', { exact: true })).toBeVisible()
  await expect(setup.getByRole('button', { name: 'Done', exact: true })).toBeEnabled()
  await expect(setup.getByRole('button', { name: 'Select Cryptek Conclave, unavailable' })).toHaveAccessibleDescription(
    'Needs 2 DP, 0 left',
  )
  await page.keyboard.press('Escape')
  await pressBattleSize(page, /^Strike Force/)
  await expect(page.getByRole('button', { name: 'Battle size: Strike Force', exact: true })).toBeVisible()
  await pressDetachments(page, 'Awakened Dynasty', 'Cryptek Conclave', 'Hand of the Dynasty')
  // Detachments that no longer fit are the player's to choose between, before the smaller size saves.
  await pressBattleSize(page, /^Incursion/)
  setup = page.getByRole('dialog', { name: 'Detachments', exact: true })
  await expect(setup.getByRole('alert')).toContainText('This combination costs 3 DP')
  await expect(setup.getByRole('button', { name: 'Done', exact: true })).toBeDisabled()
  await expect(page.locator('[data-slot="roster-meta"]')).toContainText('Strike Force')
  await screenshot(page, 'detachment-points.png', { fullPage: true })
  await page.setViewportSize(PHONE)
  const firstDetachment = setup.getByRole('button', { name: 'Select Cryptek Conclave', pressed: true })
  await expect(firstDetachment).toBeVisible()
  await expect(setup.getByRole('alert')).toBeVisible()
  const bounds = await firstDetachment.boundingBox()
  expect(bounds && bounds.x + bounds.width).toBeLessThanOrEqual(390)
  await screenshot(page, 'detachment-points-phone.png', { fullPage: true })
  await setup.getByRole('button', { name: 'Select Hand of the Dynasty', pressed: true }).click()
  await setup.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Battle size: Incursion', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Detachments: Cryptek Conclave', exact: true })).toBeVisible()
})
