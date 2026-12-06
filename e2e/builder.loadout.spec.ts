import { expect, test, type Page } from './test'
import {
  confirmRosterSetup,
  seededRoster,
  retryUntilVisible,
  signUp,
  waitForRosterSave,
  expectNoPageOverflow,
  addUnit,
  openRosterSetup,
  chooseOption,
  chooseBattleSize,
  PHONE,
} from './account'
import { expectWorkSynced } from './storage'
import {
  expectInsideHorizontalBounds,
  expectNoHorizontalOverflow,
  expectNotAttachable,
  openBuilder,
  add,
  arrangeByRole,
  attach,
} from './builder.harness'

test('loadout controls keep their shape while resized constraints load', async ({ page }) => {
  await openBuilder(page)
  await add(page, 'Immortals')
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')

  const loadout = page.locator('aside[aria-label="Loadout"]')
  // The row stays drawn while the resize prices; only pressing it waits.
  const row = loadout.locator('li[aria-label="Tesla carbine"]')
  const tesla = loadout.locator('li[role="button"][aria-label="Tesla carbine"]')
  await expect(tesla).toBeVisible()

  const { promise: pricingHeld, resolve: releasePricing } = Promise.withResolvers<void>()
  const { promise: started, resolve: pricingStarted } = Promise.withResolvers<void>()
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'POST') {
      pricingStarted()
      await pricingHeld
    }
    await route.continue()
  })

  await loadout.getByRole('button', { name: 'More models in Immortals' }).click()
  await started
  await expect(loadout.getByLabel('Immortals models')).toHaveText('6')
  await expect(tesla).toHaveCount(0)
  await expect(row).toHaveCount(1)

  releasePricing()
  await expect(tesla).toBeVisible()
})

test('a VS pick shows its option counts before pricing answers', async ({ page }) => {
  await openBuilder(page)
  await add(page, 'Immortals')
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')

  const loadout = page.locator('aside[aria-label="Loadout"]')
  const tesla = loadout.locator('li[aria-label="Tesla carbine"]')
  const gauss = loadout.locator('li[aria-label="Gauss blaster"]')
  await expect(tesla).not.toHaveAttribute('data-taken')
  await expect(gauss).toHaveAttribute('data-taken')
  const { promise: pricingHeld, resolve: releasePricing } = Promise.withResolvers<void>()
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'POST') await pricingHeld
    await route.continue()
  })
  // The whole squad swaps, and swaps back, while the price is still out.
  await tesla.click()
  await expect(tesla).toHaveAttribute('data-taken', { timeout: 250 })
  await expect(tesla).toContainText('5×', { timeout: 250 })
  await expect(gauss).not.toHaveAttribute('data-taken', { timeout: 250 })
  await gauss.click()
  await expect(tesla).not.toHaveAttribute('data-taken', { timeout: 250 })
  await expect(gauss).toHaveAttribute('data-taken', { timeout: 250 })
  await tesla.click()
  await expect(tesla).toHaveAttribute('data-taken', { timeout: 250 })

  releasePricing()
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await expect(tesla).toHaveAttribute('data-taken')
  await expect(gauss).not.toHaveAttribute('data-taken')
  await expect(loadout.locator('li[role="button"][aria-label="Gauss blaster"]')).toBeVisible()
})

test('a unit duplicates with its configured model count', async ({ page }) => {
  await openBuilder(page)
  await addUnit(page, 'Immortals')
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await page.getByRole('button', { name: 'More models in Immortals' }).click()
  await page.locator('[data-unit="Immortals"]').click({ button: 'right' })
  await expect(page.getByRole('menu').filter({ visible: true })).not.toContainText(/collection/i)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toBeHidden()
  await page.getByLabel('Unit actions for Immortals').click()
  await expect(page.getByRole('menu').filter({ visible: true })).not.toContainText(/collection/i)
  await page.getByRole('menuitem', { name: 'Duplicate unit' }).click()

  const copies = page.locator('[data-unit="Immortals"]')
  await expect(copies).toHaveCount(2)
  await copies.nth(0).getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(page.getByLabel('Immortals models')).toHaveText('6')
  await copies.nth(1).getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(page.getByLabel('Immortals models')).toHaveText('6')
})

test('the filters narrow the book to what is worth taking', async ({ browser, page }) => {
  // A 2 DP detachment, so the list can also play at Incursion below.
  await openBuilder(page, 'Necrons', 'Canoptek Court')

  // Owned: nothing is, until something is said to be, and the filter says where to say it.
  const ownedFilter = page.getByRole('button', { name: 'Owned', exact: true })
  await expect(ownedFilter).toHaveAttribute('aria-disabled', 'true')
  await ownedFilter.hover()
  await expect(page.getByRole('tooltip')).toContainText('Collection page')
  await page.keyboard.press('Escape')

  await page.getByLabel('Add a unit').fill('Lychguard')
  const lychguard = page.getByRole('button', { name: 'Add Lychguard', exact: true }).first()
  await expect(lychguard).toBeVisible()
  await page.getByRole('button', { name: /Lychguard to favourite datasheets/ }).click()
  await expect(page.getByRole('button', { name: /Lychguard from favourite datasheets/ })).toHaveAttribute('aria-pressed', 'true')
  const serverContext = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })
  const serverPage = await serverContext.newPage()
  await serverPage.goto('/factions/necrons/datasheets')
  await expect(serverPage.getByLabel('Loading favourite status for Lychguard')).toBeVisible()
  await serverContext.close()
  // A favourite is not a claim to own the models.
  await expect(ownedFilter).toHaveAttribute('aria-disabled', 'true')

  // Unit limit: three Lychguard is as many as the data allows.
  // One at a time on purpose: each click re-prices the list, and the next click's
  // effect is only meaningful once the previous one has landed.
  for (let taken = 0; taken < 3; taken++) await waitForRosterSave(page, () => lychguard.click())
  await expect(page.getByText('3/3 in roster')).toBeVisible()
  await expect(lychguard).toBeDisabled()
  await page.getByRole('button', { name: 'View Lychguard datasheet' }).click()
  await expect(page.getByRole('button', { name: 'Add to list' })).toBeDisabled()
  await page.locator('[data-unit="Lychguard"]').first().getByLabel('Unit actions for Lychguard').click()
  await expect(page.getByRole('menuitem', { name: 'Duplicate unit' })).toBeDisabled()
  await expect(page.getByRole('menuitem', { name: 'Duplicate unit' })).toHaveAccessibleDescription(/^Limit reached: 3 of 3/)
  await page.keyboard.press('Escape')
  const rosterUrl = page.url()
  await page.goto('/collection')
  const datasheetSearch = page.getByPlaceholder('Search datasheets…')
  await retryUntilVisible(datasheetSearch, () =>
    page.getByRole('combobox', { name: 'Add a datasheet to your collection', exact: true }).click(),
  )
  await datasheetSearch.fill('Lychguard Necrons')
  await page.getByRole('option', { name: /^Lychguard, Necrons/ }).click()
  await expect(page.locator('[data-unit="Lychguard"]')).toBeVisible()
  await expectWorkSynced(page)
  await page.goto(rosterUrl)
  await page.getByLabel('Add a unit').fill('Lychguard')
  await expect(ownedFilter).not.toHaveAttribute('aria-disabled')
  await ownedFilter.click()
  await expect(lychguard).toBeVisible()
  await ownedFilter.click()
  await page.locator('[data-unit="Lychguard"]').first().getByLabel('Unit actions for Lychguard').click()
  await expect(page.getByRole('menu').filter({ visible: true })).not.toContainText(/collection/i)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Unit limit' }).click()
  await expect(lychguard).toBeHidden()

  // Points fit hides what will not go in the room that is left, and only that.
  await page.getByRole('button', { name: 'Unit limit' }).click()
  const playAt = async (size: RegExp) => {
    const setup = await openRosterSetup(page)
    await chooseBattleSize(setup, size)
    await setup.getByRole('group', { name: 'Force disposition' }).getByRole('button', { name: 'Take and Hold' }).click()
    await confirmRosterSetup(setup)
  }
  await playAt(/^Incursion/)
  await expect(page.getByText('3/2 in roster')).toBeVisible()
  await expect(page.getByText('Roster is not legal')).toBeAttached()
  await expect(lychguard).toBeDisabled()
  await playAt(/King of the Colosseum/)
  await expect(page.getByText('3/1 in roster')).toBeVisible()
  await expect(page.getByText('Lychguard: allows at most 1 of this datasheet, has 3')).toBeVisible()
  await expect(lychguard).toBeDisabled()
  await playAt(/^Incursion/)

  // The battle size's own restrictions are switched off from the picker's own menu,
  // over the book they act on.
  const restriction = () => page.getByRole('menuitemcheckbox', { name: /Detachment points/ })
  await page.getByRole('button', { name: 'Format restrictions' }).click()
  await expect(restriction()).toHaveAttribute('aria-checked', 'true')
  await waitForRosterSave(page, () => restriction().click())
  await page.keyboard.press('Escape')
  await expect(page.getByText(/switched off: Detachment points/)).toBeVisible()
  await page.getByRole('button', { name: /^Format restrictions, \d+ switched off$/ }).click()
  await expect(restriction()).toHaveAttribute('aria-checked', 'false')
  await waitForRosterSave(page, () => restriction().click())
  await page.keyboard.press('Escape')
  await expect(page.getByText(/switched off: Detachment points/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Format restrictions', exact: true })).toBeVisible()

  await page.getByLabel('Add a unit').fill('Monolith')
  await page.getByRole('button', { name: 'Add Monolith', exact: true }).click()
  await page.getByLabel('Add a unit').fill('Immortals')
  await page.getByRole('button', { name: 'Add Immortals', exact: true }).click()

  await page.getByLabel('Add a unit').fill('Deceiver')
  const ctan = page.getByRole('button', { name: "Add C'tan Shard of the Deceiver", exact: true })
  await expect(ctan).toBeVisible()
  await page.getByRole('button', { name: 'Points fit' }).click()
  // The C'tan will not fit in the room that is left; Immortals still will.
  await expect(ctan).toBeHidden()
  await page.getByLabel('Add a unit').fill('Immortals')
  await expect(page.getByRole('button', { name: 'Add Immortals', exact: true })).toBeVisible()
})

test('a character joins the unit it leads, and both cards say so', async ({ page }) => {
  await arrangeByRole(page)
  await openBuilder(page)
  await add(page, 'Overlord')
  await add(page, 'Plasmancer')
  await add(page, 'Immortals')

  // Each character offers the units its own rules name, and only those.
  await attach(page, 'Overlord', 'Immortals')
  await expect(page.getByText('Leading')).toBeVisible()

  await attach(page, 'Plasmancer', 'Immortals')

  // Three cards on the shelves, one unit on the table: the header counts what the
  // list brings, the same way the library and the battle count it.
  await expect(page.locator('header').getByText('1 unit', { exact: true })).toBeVisible()

  await add(page, 'Chronomancer')
  await expect(page.locator('header').getByText('2 units', { exact: true })).toBeVisible()
  await expectNotAttachable(page.locator('[data-unit="Chronomancer"]'), 'Chronomancer', 'Immortals')

  // The unit states both, from its own side.
  await expect(page.getByText('Leader', { exact: true })).toBeVisible()
  await expect(page.getByText('Support', { exact: true })).toBeVisible()
  await expect(page.getByText('Supporting')).toBeVisible()

  // Detaching from the unit's side leaves the character in the list, alone.
  await page
    .locator('[data-unit="Immortals"]')
    .getByText('Leader', { exact: true })
    .locator('..')
    .getByRole('button', { name: 'Detach' })
    .click()
  await expect(page.getByText('Leading')).toBeHidden()
  await expect(page.locator('[data-unit="Overlord"]')).toBeVisible()
})

test("attached units are drawn together on their bodyguard's shelf by default", async ({ page }) => {
  await openBuilder(page)
  await add(page, 'Overlord')
  await add(page, 'Plasmancer')
  await add(page, 'Immortals')
  await attach(page, 'Overlord', 'Immortals')
  await attach(page, 'Plasmancer', 'Immortals')

  const toggleTogether = async (checked: boolean) => {
    await page.getByRole('button', { name: 'Roster actions' }).click()
    const item = page.getByRole('menuitemcheckbox', { name: 'Group attached units' })
    await expect(item).toHaveAttribute('aria-checked', String(!checked))
    await item.click()
    await expect(page.getByRole('menu')).toBeHidden()
  }
  // Drawn together until the player chooses role shelves.
  const characters = page.locator('[data-slot="roster-units"]').getByRole('heading', { name: 'Characters' })
  const block = page.getByRole('region', { name: 'Immortals', exact: true })
  const battleline = page.locator('[data-slot="roster-units"]').getByRole('heading', { name: 'Battleline' }).locator('..')
  // The attached unit is drawn on its bodyguard's shelf, the bodyguard's card first.
  await expect(block.locator('[data-unit]').first()).toHaveAttribute('data-unit', 'Immortals')
  await expect(block.locator('[data-unit]')).toHaveCount(3)
  await expect(characters).toBeHidden()
  // The unit is drawn together, so its cards name only the role each datasheet plays.
  await expect(block.locator('[data-unit="Overlord"]')).toContainText('Leader')
  await expect(block).not.toContainText('Leading')
  // The shelf counts the attached unit once and costs every datasheet in it.
  const cardPoints = await block.locator('[data-unit] [data-points]').allTextContents()
  const total = cardPoints.reduce((sum, text) => sum + Number.parseInt(text, 10), 0)
  await expect(battleline.locator('.readout')).toHaveText([`${total} pts`, '1'])

  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await waitForRosterSave(
    page,
    () =>
      page
        .getByRole('region', { name: 'Custom name and note' })
        .getByRole('textbox', { name: 'Custom name', exact: true })
        .fill('Tomb Guard'),
    'Tomb Guard',
  )
  await expect(page.getByRole('region', { name: 'Tomb Guard' }).locator('[data-unit]')).toHaveCount(3)

  await toggleTogether(false)
  await expect(page.getByRole('region', { name: 'Tomb Guard' })).toBeHidden()
  await expect(characters).toBeVisible()

  // The arrangement is the player's, kept for every roster on the device and drawn by the
  // server, so a refresh never shows the other arrangement first.
  expect(await (await page.request.get(page.url())).text()).not.toContain('aria-label="Tomb Guard"')
  await page.reload()
  await expect(characters).toBeVisible()
  await toggleTogether(true)
  const guarded = page.getByRole('region', { name: 'Tomb Guard' })
  await expect(guarded).toBeVisible()

  // A leader detaches through its own menus; the unit the others joined has nothing to detach from.
  await guarded.getByRole('button', { name: 'Unit actions for Immortals' }).click()
  await expect(page.getByRole('menuitem', { name: 'Delete unit' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Detach from unit' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await guarded.getByRole('button', { name: 'Unit actions for Overlord' }).click()
  await page.getByRole('menuitem', { name: 'Detach from unit' }).click()
  await expect(guarded.locator('[data-unit="Overlord"]')).toHaveCount(0)
  await guarded.locator('[data-unit="Plasmancer"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Detach from unit' }).click()
  await expect(guarded).toBeHidden()
})

test('Murdermind lets a Chronomancer support Destroyer Cult units', async ({ page }) => {
  await arrangeByRole(page)
  await openBuilder(page, 'Necrons', 'Cursed Legion')
  await add(page, 'Chronomancer')
  await add(page, 'Lokhust Heavy Destroyers')
  const chronomancer = page.locator('[data-unit="Chronomancer"]')
  const attachButton = chronomancer.getByRole('button', { name: 'Attach to unit: Chronomancer' })
  const destroyers = page.getByRole('menu').getByRole('menuitem', { name: 'Lokhust Heavy Destroyers', exact: true })
  await expectNotAttachable(chronomancer, 'Chronomancer', 'Lokhust Heavy Destroyers')

  await chronomancer.getByRole('button', { name: 'Chronomancer', exact: true }).click()
  await page.locator('aside[aria-label="Loadout"]').getByRole('button', { name: 'Select Murdermind' }).click()
  await attachButton.click()
  await expect(
    page.getByRole('menu').getByRole('menuitem', { name: 'Add new Lokhust Heavy Destroyers and attach', exact: true }),
  ).toBeEnabled()
  await destroyers.click()

  await expect(chronomancer).toContainText('Supporting')
  await expect(chronomancer).toContainText('Lokhust Heavy Destroyers')
})

test('a tank is armed but not crowned', async ({ page }) => {
  // The pintle mounts are optional extras on a tank that always has its guns; the
  // Warlord entry sits under an upgrade only a couple of detachments unlock, and was
  // offered to every vehicle in the game.
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Space Marines', 'Gladius Task Force')
  // The whole book is on the shelves, not the first page of it, and its Crucible variants never are.
  await expect(page.getByRole('button', { name: 'Add Sternguard Veteran Squad', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Vanguard Veteran Squad with Jump Packs', exact: true })).toBeVisible()
  await page.getByLabel('Add a unit').fill('Crucible')
  await expect(page.getByRole('button', { name: /\[Crucible\]/ })).toHaveCount(0)
  await add(page, 'Land Raider Redeemer')
  await page
    .locator('[data-unit="Land Raider Redeemer"]')
    .getByRole('button', { name: /^Land Raider Redeemer/ })
    .click()
  const loadout = page.locator('aside[aria-label="Loadout"]')
  // VS Data counts the tank's fixed guns on the model and spells its pintle mounts as the app prints them; the swaps
  // card lists each once, the mounts as pressable rows that take nothing away.
  await expect(loadout.getByLabel('Flamestorm Cannon count', { exact: true })).toHaveText('2')
  for (const weapon of ['Hunter-killer Missile', 'Multi-melta', 'Storm Bolter']) {
    await expect(loadout.locator(`li[role="button"][aria-label="${weapon}"]`)).toBeVisible()
    await expect(loadout.locator(`li[role="button"][aria-label="${weapon}"]`)).not.toContainText('−')
    await expect(page.locator('[data-unit="Land Raider Redeemer"]')).not.toContainText(weapon)
  }
  await expect(page.getByRole('button', { name: /Land Raider Redeemer Warlord/ })).toHaveCount(0)

  await add(page, 'Captain')
  await page
    .locator('[data-unit="Captain"]')
    .getByRole('button', { name: /^Captain/ })
    .click()
  await expect(page.getByRole('button', { name: 'Remove Captain Warlord' })).toBeVisible()
  const melee = loadout.getByRole('group', { name: 'Captain Melee Weapon' })
  await expect(melee.getByRole('button', { name: 'Select Master-crafted power weapon', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(melee.getByRole('button', { name: 'Select Power fist', exact: true })).toHaveAttribute('aria-pressed', 'false')

  // A selected multi-weapon option is not repeated in the equipped summary.
  await add(page, 'Impulsor')
  await page
    .locator('[data-unit="Impulsor"]')
    .getByRole('button', { name: /^Impulsor/ })
    .click()
  // VS Data's Impulsor carries its storm bolters until its sponsons are swapped, as the app prints it; the swaps card
  // takes the launchers with a press on their row.
  await waitForRosterSave(page, () => loadout.locator('li[role="button"][aria-label="Fragstorm Grenade Launchers"]').click())
  await expect(page.locator('[data-unit="Impulsor"]')).toContainText('Fragstorm Grenade Launchers')
  await expect(loadout.getByRole('listitem', { name: 'Fragstorm Grenade Launchers', exact: true })).toHaveCount(1)
  await expect(loadout.getByText('2× Fragstorm Grenade Launchers', { exact: true })).toHaveCount(0)

  // A mixed-model squad shows its own profile instead of an optional model.
  const outriderProfile = /M\s*12"\s*T\s*6\s*Sv\s*3\+\s*W\s*4\s*LD\s*6\+\s*OC\s*2/
  await page.getByLabel('Add a unit').fill('Outrider Squad')
  await page.getByRole('button', { name: 'View Outrider Squad datasheet' }).click()
  await expect(page.locator('aside[aria-label="Datasheet"]').locator('[data-slot="unit-profile"]')).toContainText(outriderProfile)
  await add(page, 'Outrider Squad')
  await page.locator('[data-unit="Outrider Squad"]').getByRole('button', { name: 'Outrider Squad', exact: true }).click()
  const profile = loadout.locator('[data-slot="unit-profile"]')
  await expect(profile).toContainText(outriderProfile)
  await page.setViewportSize(PHONE)
  await expect(profile).toBeVisible()
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
})

test('the Overlord takes a Resurrection Orb separately from its weapon', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page)
  await waitForRosterSave(page, () => add(page, 'Overlord'))
  const rosterUrl = page.url()

  const overlordCard = page.locator('[data-unit="Overlord"]')
  const overlord = overlordCard.getByRole('button', { name: /^Overlord/ })
  const loadout = page.locator('aside[aria-label="Loadout"]')
  const orbToggle = loadout.getByRole('button', { name: 'Resurrection Orb', exact: true })
  const take = (name: string) => waitForRosterSave(page, () => loadout.getByRole('button', { name, exact: true }).click())

  await overlord.click()
  await expect(loadout.getByText('Resurrection Orb', { exact: true })).toBeVisible()
  await expect(orbToggle).toHaveCount(0)
  await expect(loadout.getByText('Resurrection Orb and Staff of light', { exact: true })).toHaveCount(0)
  await take('Staff of light')
  await expect(overlordCard).toContainText('Staff of light')
  await expect(orbToggle).toHaveAttribute('aria-pressed', 'false')
  await take('Resurrection Orb')
  await expect(orbToggle).toHaveAttribute('aria-pressed', 'true')
  await take('Voidscythe')

  await page.goto(rosterUrl)
  await overlord.click()
  await expect(overlordCard).toContainText('Voidscythe')
  await expect(orbToggle).toHaveAttribute('aria-pressed', 'true')
  await take('Resurrection Orb')
  await expect(overlordCard).toContainText('Voidscythe')
  await expect(orbToggle).toHaveAttribute('aria-pressed', 'false')
  await take('Resurrection Orb')
  await take('Overlord’s blade and Tachyon arrow')
  await expect(overlordCard).toContainText('Tachyon arrow')
  await expect(orbToggle).toHaveCount(0)
})

test('the first character added is the warlord, which its unit editor can hand on', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page)
  await add(page, 'Overlord')
  const rosterCard = page.locator('[data-unit="Overlord"]')
  const rosterButton = rosterCard.getByRole('button', { name: 'Overlord', exact: true })
  const restingBackground = await rosterButton.evaluate((element) => getComputedStyle(element).backgroundColor)
  await rosterCard.hover()
  await expect.poll(() => rosterButton.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(restingBackground)
  await rosterButton.click()
  await expect(page.getByRole('button', { name: 'Remove Overlord Warlord' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/\d+x Warlord/)).toHaveCount(0)
  await page
    .locator('[data-unit="Overlord"]')
    .getByRole('button', { name: /^Overlord/ })
    .click()
  const loadout = page.locator('aside[aria-label="Loadout"]')
  // Rule summaries in the loadout keep the rules face used throughout it.
  await expect(loadout.locator('[data-rule-summary]').first()).toHaveClass(/font-rules/)
  const profile = loadout.locator('[data-slot="unit-profile"]')
  await expect(profile.getByText('Sv', { exact: true })).toBeVisible()
  await expect(profile.getByText('2+', { exact: true })).toBeVisible()
  const save = loadout.locator('[data-slot="invulnerable-save"]')
  await expect(save.getByText('Invulnerable save', { exact: true })).toBeVisible()
  await expect(save.getByText('4+', { exact: true })).toBeVisible()
  // The Overlord's card lists each weapon it carries once, beside the wargear it can take in their place.
  // The tachyon arrow only ever comes and goes with the blade, so the two share a row.
  for (const name of [/^Overlord[’']s blade and Tachyon arrow$/]) {
    const weapon = loadout.locator('li').and(loadout.getByLabel(name, { exact: true }))
    await expect(weapon).toHaveCount(1)
    await expect(weapon).toBeVisible()
  }
  // A weapon the Overlord can take is pressed to take it.
  await expect(loadout.getByRole('button', { name: 'Voidscythe', exact: true })).toBeVisible()
  const stats = await profile.boundingBox()
  const lastStat = await profile.locator(':scope > div').last().boundingBox()
  expect(stats).not.toBeNull()
  expect(lastStat).not.toBeNull()
  expect(Math.abs((lastStat?.x ?? 0) + (lastStat?.width ?? 0) - ((stats?.x ?? 0) + (stats?.width ?? 0)))).toBeLessThan(2)

  // Making another character the warlord takes it from the first.
  await add(page, 'Plasmancer')
  await page.locator('[data-unit="Plasmancer"]').getByRole('button', { name: 'Plasmancer', exact: true }).click()
  await page.getByRole('button', { name: 'Make Plasmancer Warlord' }).click()
  await expect(page.getByRole('button', { name: 'Remove Plasmancer Warlord' })).toHaveAttribute('aria-pressed', 'true')
  await page.locator('[data-unit="Overlord"]').getByRole('button', { name: 'Overlord', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Make Overlord Warlord' })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByText(/\d+x Warlord/)).toHaveCount(0)

  // Deleting the Warlord passes it to the character added first.
  await page.locator('[data-unit="Plasmancer"]').getByRole('button', { name: 'Unit actions for Plasmancer' }).click()
  await page.getByRole('menuitem', { name: 'Delete unit' }).click()
  await page.locator('[data-unit="Overlord"]').getByRole('button', { name: 'Overlord', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove Overlord Warlord' })).toHaveAttribute('aria-pressed', 'true')

  // A Warlord the player takes away stays away.
  await page.getByRole('button', { name: 'Remove Overlord Warlord' }).click()
  await expect(page.getByRole('button', { name: 'Make Overlord Warlord' })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await expect(page.getByRole('button', { name: 'Make Overlord Warlord' })).toHaveAttribute('aria-pressed', 'false')
})

test('an enhancement appears once and can be removed', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Necrons', 'Starshatter Arsenal')
  await add(page, 'Overlord')
  await page.locator('[data-unit="Overlord"]').getByRole('button', { name: 'Overlord', exact: true }).click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: 'Select Demanding Leader' }).click())
  await expect(page.locator('[data-unit="Overlord"]').getByText('Demanding Leader', { exact: true })).toHaveCount(1)

  await waitForRosterSave(page, () => loadout.getByRole('button', { name: 'No enhancement' }).click())
  await expect(page.getByText('Your latest changes have not been saved.')).toBeHidden()
  await expect(page.locator('[data-unit="Overlord"]').getByText('Demanding Leader', { exact: true })).toHaveCount(0)
})

test('a smaller desktop moves the picker into a drawer without losing unit detail', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 })
  await openBuilder(page)

  const picker = page.getByRole('dialog', { name: 'Add units' })
  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(picker).toBeVisible()

  await picker.getByLabel('Add a unit').fill('Deceiver')
  const name = picker.getByText("C'tan Shard of the Deceiver", { exact: true })
  await expect(name).toBeVisible()
  expect(await name.evaluate((element) => getComputedStyle(element).whiteSpace)).toBe('normal')

  await picker.getByRole('button', { name: "Add C'tan Shard of the Deceiver", exact: true }).click()
  await picker.getByRole('button', { name: 'Close' }).click()
  const card = page.locator('[data-unit="C\'tan Shard of the Deceiver"]')
  await expect
    .poll(async () => {
      const cardName = await card.getByText("C'tan Shard of the Deceiver", { exact: true }).boundingBox()
      const configuredWargear = await card.getByText(/^Cosmic insanity/).boundingBox()
      return Boolean(cardName && configuredWargear && configuredWargear.y >= cardName.y + cardName.height)
    })
    .toBe(true)
  expect(
    await card.getByText("C'tan Shard of the Deceiver", { exact: true }).evaluate((element) => getComputedStyle(element).whiteSpace),
  ).toBe('normal')
  expect(await card.getByText(/^Cosmic insanity/).evaluate((element) => getComputedStyle(element).whiteSpace)).toBe('normal')
  await page
    .locator('[data-unit="C\'tan Shard of the Deceiver"]')
    .getByRole('button', { name: /^C'tan Shard of the Deceiver/ })
    .click()
  await expect(loadout.locator('[data-slot="full-datasheet-link"]')).toBeVisible()
  await expect(loadout.getByRole('heading', { name: "C'tan Shard of the Deceiver" })).toBeVisible()
  await expect(loadout.getByText('330 pts')).toBeVisible()
  await expect(loadout.getByText('Monster', { exact: true })).toBeVisible()
  await expect(loadout.getByText('Invulnerable save', { exact: true })).toBeVisible()
  await expect(loadout.getByText('Grand Illusion', { exact: true })).toBeVisible()
  const fullDatasheet = loadout.getByRole('link', { name: 'Open full datasheet in a new tab' })
  await expect(fullDatasheet).toHaveAttribute('href', /\/factions\/necrons\/rules\/mfm-1-6\/datasheets\//)
  await expect(fullDatasheet).toHaveAttribute('target', '_blank')
  await fullDatasheet.hover()
  await expect(page.getByRole('tooltip')).toHaveText('Open full datasheet in a new tab')
  const opened = page.waitForEvent('popup')
  await fullDatasheet.click()
  const fullDatasheetPage = await opened
  await expect(fullDatasheetPage).toHaveURL(/\/factions\/necrons\/rules\/mfm-1-6\/datasheets\//)
  await fullDatasheetPage.close()

  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page.locator('aside[aria-label="Add units"]')).toBeVisible()
  await expect(loadout.getByText('Ranged', { exact: true }).first()).toBeVisible()
})

test('attachment relationships stay inside the two-column unit pane', async ({ page }) => {
  await page.setViewportSize({ width: 860, height: 768 })
  await openBuilder(page, 'Space Marines', 'Gladius Task Force')

  const picker = page.getByRole('dialog', { name: 'Add units' })
  await picker.getByLabel('Add a unit').fill('Ancient')
  await picker.getByRole('button', { name: 'Add Ancient', exact: true }).click()
  await picker.getByRole('button', { name: 'Close' }).click()
  await page.locator('[data-unit="Ancient"]').getByRole('button', { name: 'Ancient', exact: true }).click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(loadout.getByRole('heading', { name: 'Attachments' })).toBeVisible()
  await expectNoHorizontalOverflow(loadout.locator('[data-slot="scroll-area-viewport"]'))
})

test('the attachment menu stays inside the unopened three-column roster', async ({ page }) => {
  await arrangeByRole(page)
  await page.setViewportSize({ width: 1512, height: 774 })
  await openBuilder(page, 'Space Marines', 'Gladius Task Force')
  for (const name of ['Captain', 'Ancient', 'Intercessor Squad', 'Assault Intercessor Squad', 'Hellblaster Squad']) await add(page, name)

  await page.locator('[data-unit="Captain"]').getByRole('button', { name: 'Attach to unit: Captain' }).click()
  await page.getByRole('menuitem', { name: 'Intercessor Squad', exact: true }).click()

  const ancient = page.locator('[data-unit="Ancient"]')
  const attachButton = ancient.getByRole('button', { name: 'Attach to unit: Ancient' })
  await expect(attachButton).toBeVisible()
  await expectNoHorizontalOverflow(page.locator('[data-slot="roster-units"]'))
  await expectNoPageOverflow(page)

  await attachButton.click()
  const targets = page.getByRole('menu')
  await expect(targets.getByRole('menuitem', { name: 'Intercessor Squad', exact: true })).toBeVisible()
  await expect(targets.getByRole('menuitem', { name: 'Assault Intercessor Squad', exact: true })).toBeVisible()
  await expect(targets.getByRole('menuitem', { name: 'Hellblaster Squad', exact: true })).toBeVisible()
  await targets.getByRole('menuitem', { name: 'Intercessor Squad', exact: true }).click()
  await expect(ancient).toContainText('Supporting')
  await expect(ancient).toContainText('Intercessor Squad')
  await expectNoPageOverflow(page)
})

test('mobile roster sheets move directly between units, loadout and datasheet', async ({ page }) => {
  await openBuilder(page)
  await add(page, 'Immortals')
  await page.setViewportSize(PHONE)

  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  const loadout = page.locator('aside[aria-label="Loadout"]')

  await expect(loadout.getByRole('heading', { name: 'Immortals' })).toBeVisible()
  await expect(loadout.getByText('Infantry', { exact: true })).toBeVisible()

  await loadout.getByRole('button', { name: 'Back to roster' }).click()
  await page.getByRole('button', { name: 'Add units' }).click()
  const picker = page.getByRole('dialog', { name: 'Add units' })
  await picker.getByLabel('Add a unit').fill('Imotekh the Stormlord')
  await picker.getByRole('button', { name: 'View Imotekh the Stormlord datasheet' }).click()
  const datasheet = page.locator('aside[aria-label="Datasheet"]')
  await expect(datasheet.getByText('Character', { exact: true })).toBeVisible()
  await datasheet.getByRole('button', { name: 'Back to units' }).click()
  await expect(picker).toBeVisible()
  await expect(picker.getByLabel('Add a unit')).toHaveValue('Imotekh the Stormlord')
})

test('a squad the datasheet keeps identical is asked once, not counted', async ({ page }) => {
  // "All models in this unit can each have their gauss blaster replaced with 1 tesla
  // carbine" is one decision for the whole squad, and the catalogue says so by calling
  // a mixed squad an error. A count against each option invited exactly that error.
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page)
  await add(page, 'Immortals')
  await add(page, 'Flayed Ones')
  await page.locator('[data-unit="Immortals"]').click({ position: { x: 4, y: 4 } })
  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(loadout.getByRole('heading', { name: 'Immortals' })).toBeVisible()
  await expect(loadout.getByText('Battleline', { exact: true })).toBeVisible()
  await expect(loadout.locator('[data-slot="unit-profile"]')).toBeVisible()
  await loadout.evaluate((pane) => {
    new MutationObserver(() => {
      if (pane.querySelector('[aria-label="Loading datasheet"]')) document.documentElement.dataset.datasheetReloaded = 'true'
    }).observe(pane, { childList: true, subtree: true })
  })

  const total = page.locator('[data-stat="points"]')
  await expect(total).toHaveText(/^\d+\/2000$/)
  const startingPoints = Number((await total.innerText()).split('/')[0])
  // The stepper lives with the rest of the selected unit's configuration.
  await page.getByRole('button', { name: 'More models in Immortals' }).click()
  await expect(page.getByLabel('Immortals models')).toHaveText('6')
  await expect.poll(async () => Number((await total.innerText()).split('/')[0])).toBeGreaterThan(startingPoints)
  await expect(page.locator('html')).not.toHaveAttribute('data-datasheet-reloaded', 'true')
  // And the wargear lines follow the models carrying it.
  await expect(page.getByText('6x Gauss blaster')).toBeVisible()
  await expect(loadout.getByRole('heading', { name: 'Tools of Dominion' })).toHaveCount(0)

  // A squad jumps straight to a chosen size.
  await chooseOption(page, 'Immortals models', '10')
  await expect(page.getByLabel('Immortals models')).toHaveText('10')
  await expect(page.getByRole('button', { name: 'More models in Immortals' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'More models in Immortals' })).toHaveAccessibleDescription('Max 10 models')
  await expect(page.getByText('10x Gauss blaster')).toBeVisible()

  await expect(loadout.getByRole('listitem', { name: 'Gauss blaster', exact: true })).toBeVisible()
  await expect(loadout.locator('li[aria-label="Tesla carbine"]')).toBeVisible()
  await expect(loadout.getByText('BS').first()).toBeVisible()

  // One question, not ten: no count against either gun, and picking one arms the squad.
  await expect(loadout.getByRole('button', { name: /^(More|Fewer) (Gauss blaster|Tesla carbine)$/ })).toHaveCount(0)
  await loadout.locator('li[aria-label="Tesla carbine"]').click()

  await expect(page.getByText('10x Tesla carbine')).toBeVisible()
  await expect(page.getByText('10x Gauss blaster')).toBeHidden()
  await expect(page.getByText('must be equipped identically')).toHaveCount(0)
  await expect(page.getByText('Within the points limit')).toBeAttached()

  await page.getByRole('combobox', { name: 'Immortals models' }).press('Enter')
  await page.getByRole('option', { name: '7', exact: true }).press('Enter')
  await expect(page.getByLabel('Immortals models')).toHaveText('7')
})

test('a model-specific weapon has the same count on its roster card and loadout', async ({ page }) => {
  await openBuilder(page, 'Dark Angels', 'Inner Circle Task Force')
  await addUnit(page, 'Vanguard Veteran Squad with Jump Packs')

  const card = page.locator('[data-unit="Vanguard Veteran Squad with Jump Packs"]')
  await expect(card).toContainText('4x Master-crafted Power Weapon')
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(page.locator('[data-slot="roster-units"]'))
  await card.getByRole('button', { name: 'Vanguard Veteran Squad with Jump Packs', exact: true }).click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expectNoHorizontalOverflow(loadout.locator('[data-slot="scroll-area-viewport"]'))
  await expect(loadout.getByLabel('Master-crafted Power Weapon count')).toHaveText('4')
  await waitForRosterSave(page, () =>
    loadout.getByRole('button', { name: 'More models in Vanguard Veteran Squad with Jump Packs' }).click(),
  )
  await expect(loadout.getByLabel('Master-crafted Power Weapon count')).toHaveText('9')
  await expect(card).toContainText('9x Master-crafted Power Weapon')

  await loadout.getByRole('button', { name: 'Back to roster' }).click()
  await expectNoPageOverflow(page)
})

/**
 * The catalogue files a Necron Warrior once per gun it can hold, which is bookkeeping
 * rather than two kinds of model. Drawn as written, the panel gave each of them a card
 * of its own and then asked for the same gun again as a wargear option underneath.
 */
test('a squad the catalogue files one loadout per weapon is one card', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page)
  await add(page, 'Necron Warriors')
  await page.locator('[data-unit="Necron Warriors"]').getByRole('button', { name: 'Necron Warriors', exact: true }).click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  // One kind of model: its card needs no name, and the squad's count is the unit's own.
  await expect(page.getByLabel('Necron Warriors models')).toHaveText('10')
  await expect(loadout.getByLabel('Warrior models')).toHaveCount(0)
  await expect(loadout.locator('li[aria-label="Gauss reaper"]')).toHaveCount(1)

  // Both guns are on the one card, and the squad divides itself between them.
  await loadout.getByRole('button', { name: 'More Gauss reaper' }).click()
  await expect(loadout.getByLabel('Gauss reaper count')).toHaveText('1')
  await expect(loadout.getByLabel('Gauss flayer count')).toHaveText('9 of 10')
  await expect(page.getByText('9x Gauss flayer')).toBeVisible()
  await expect(page.getByText('Within the points limit')).toBeAttached()
})

/**
 * The same model can be filed under two groups — the gun every Hearthkyn carries in
 * one, the heavy weapon one of them may take in another — which is still one kind of
 * warrior, and one card holding every weapon it may end up with.
 */
test('a kind of model filed under two groups is still one card', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Leagues of Votann', 'Hearthband')
  await add(page, 'Hearthkyn Warriors')
  await page.locator('[data-unit="Hearthkyn Warriors"]').getByRole('button', { name: 'Hearthkyn Warriors', exact: true }).click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  const warriors = loadout.locator('section').filter({ has: page.getByLabel('Hearthkyn Warrior models') })
  await expect(warriors.getByLabel('Hearthkyn Warrior models')).toHaveText('9')
  await expect(loadout.locator('li[aria-label="Magna-rail rifle"]')).toHaveCount(1)
  // The gun each warrior carries and the heavy weapon one of them may take instead.
  await expect(warriors.getByLabel('Autoch-pattern bolter count')).toHaveText('9 of 9')
  await expect(warriors.getByLabel('Magna-rail rifle count')).toBeVisible()

  await warriors.getByRole('button', { name: 'More Magna-rail rifle' }).click()
  await expect(warriors.getByLabel('Magna-rail rifle count')).toHaveText('1')

  // The warrior carrying it is one of the ten, not an eleventh.
  await expect(warriors.getByLabel('Autoch-pattern bolter count')).toHaveText('8 of 9')
  await expect(warriors.getByLabel('Hearthkyn Warrior models')).toHaveText('9')
  await expect(page.locator('[data-unit="Hearthkyn Warriors"] li', { hasText: 'Magna-rail rifle' })).toHaveText(/^Magna-rail rifle/)
  await expect(page.getByText('Within the points limit')).toBeAttached()

  // And putting it down gives the warrior his gun back.
  await warriors.getByRole('button', { name: 'Fewer Magna-rail rifle' }).click()
  await expect(warriors.getByLabel('Magna-rail rifle count')).toHaveText('0')
  await expect(warriors.getByLabel('Hearthkyn Warrior models')).toHaveText('9')

  // The body for the ion blaster comes from a squadmate, not from thin air.
  await warriors.getByRole('button', { name: 'More Ion blaster' }).click()
  await expect(warriors.getByLabel('Ion blaster count')).toHaveText('1')
  await expect(warriors.getByLabel('Autoch-pattern bolter count')).toHaveText('8 of 9')
  await expect(warriors.getByLabel('Hearthkyn Warrior models')).toHaveText('9')
  await expect(page.getByText('Within the points limit')).toBeAttached()
})

test('Legends visibility follows a player between Datasheets, Add units and the simulator', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page)
  const roster = page.url()
  const datasheets = '/factions/necrons/datasheets'
  const legends = page.getByRole('button', { name: 'Legends', exact: true })
  const ark = page.getByRole('option', { name: /^Tesseract Ark/ })
  const searchSimulator = async () => {
    await page.goto('/simulator')
    await chooseOption(page, 'Attacking with', 'Single unit')
    await page.getByPlaceholder('Search units…').fill('Tesseract Ark')
  }

  await page.goto(datasheets)
  await expect(legends).toHaveAttribute('aria-pressed', 'false')
  await legends.click()
  await searchSimulator()
  await expect(ark).toBeVisible()

  await page.goto(roster)
  await expect(legends).toHaveAttribute('aria-pressed', 'true')
  await legends.click()
  await page.reload()
  await expect(legends).toHaveAttribute('aria-pressed', 'false')

  await searchSimulator()
  await expect(page.getByText('No matches.', { exact: true })).toBeVisible()
  await expect(ark).toHaveCount(0)

  await page.goto(datasheets)
  await expect(legends).toHaveAttribute('aria-pressed', 'false')
  await page.goto('/search?q=Tesseract%20Ark')
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: /^Tesseract Ark/ })
      .first(),
  ).toBeVisible()
})

test('a Deathwing Terminator carries a cyclone beside its storm bolter and puts it down for a plasma cannon', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Dark Angels', 'Wrath of the Rock')
  // Legends are never offered, even where the book still files them.
  await page.getByLabel('Add a unit').fill('Land Speeder')
  await expect(page.getByRole('button', { name: 'Add Land Speeder', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Land Speeder Typhoon [Legends]', exact: true })).toBeHidden()
  await page.getByLabel('Add a unit').fill('Sentry Gun')
  await expect(page.getByRole('button', { name: 'Add Sentry Gun', exact: true })).toHaveCount(0)
  await add(page, 'Deathwing Terminator Squad')
  const card = page.locator('[data-unit="Deathwing Terminator Squad"]')
  await card.getByRole('button', { name: /^Deathwing Terminator Squad/ }).click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  const plasma = 'Plasma Cannon'
  // At five models the squad has room for one cyclone, a specialist the card ticks; its row is pressable only while there is room.
  const cyclone = loadout.locator('li[aria-label="Cyclone Missile Launcher"]')
  await expect(card).toContainText('190')
  // The cyclone is carried beside the Terminator's storm bolter, and costs points.
  await waitForRosterSave(page, () => cyclone.click())
  await expect(cyclone).toHaveAttribute('data-taken', 'true')
  await expect(card).toContainText('5x Storm Bolter')
  await expect(card).toContainText('200')
  const firingProfiles = loadout.getByRole('region', { name: /^cyclone missile launcher profiles$/i }).first()
  await expect(firingProfiles.getByRole('heading', { name: 'Frag', exact: true })).toBeVisible()
  await expect(firingProfiles.getByRole('heading', { name: 'Krak', exact: true })).toBeVisible()

  // One heavy weapon for every five models, the cyclone among them, so it is put down before a plasma cannon is taken.
  const swap = loadout.getByRole('combobox', { name: 'Swap a Storm Bolter' })
  await expect(swap).toBeDisabled()
  await waitForRosterSave(page, () => cyclone.click())
  await swap.click()
  await waitForRosterSave(page, () => page.getByRole('option', { name: plasma, exact: true }).click())
  await expect(loadout.getByLabel(`${plasma} count`, { exact: true })).toHaveText('1')
  await expect(cyclone).not.toHaveAttribute('data-taken')
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: `Fewer ${plasma}`, exact: true }).click())
  await waitForRosterSave(page, () => cyclone.click())
  await expect(cyclone).toHaveAttribute('data-taken', 'true')
  await expect(loadout.getByLabel(`${plasma} count`, { exact: true })).toHaveCount(0)

  await page.reload()
  await card.getByRole('button', { name: /^Deathwing Terminator Squad/ }).click()
  await expect(cyclone).toHaveAttribute('data-taken', 'true')
})

/**
 * Astra Militarum own no datasheets: every one of them, and their detachments, are
 * reached by a link into a library, and the book offers whatever it borrows beside its own.
 */
test('Cadian Shock Troops can take their full special weapon allowance', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Astra Militarum', 'Combined Arms')
  await add(page, 'Cadian Shock Troops')
  await page.locator('[data-unit="Cadian Shock Troops"]').getByRole('button', { name: 'Cadian Shock Troops', exact: true }).click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  const swap = async (weapon: string) => {
    await loadout.getByRole('combobox', { name: 'Swap a Lasgun' }).click()
    await waitForRosterSave(page, () => page.getByRole('option', { name: weapon, exact: true }).click())
  }
  await swap('Meltagun')
  await swap('Plasma gun')
  await expect(loadout.getByLabel('Meltagun count')).toHaveText('1')
  await expect(loadout.getByLabel('Plasma gun count')).toHaveText('1')

  await waitForRosterSave(page, () => page.getByRole('button', { name: 'More models in Cadian Shock Troops' }).click())
  // The 20-model composition keeps the weapons chosen at 10 models.
  await expect(loadout.getByLabel('Meltagun count')).toHaveText('1')
  await expect(loadout.getByLabel('Plasma gun count')).toHaveText('1')
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: 'More Meltagun' }).click())
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: 'More Plasma gun' }).click())
  await expect(loadout.getByLabel('Meltagun count')).toHaveText('2')
  await expect(loadout.getByLabel('Plasma gun count')).toHaveText('2')

  // The book keeps its datasheets in a library, and what it borrows from another book is there beside its own.
  await page.getByLabel('Add a unit').fill('Leman Russ Commander')
  await page.getByRole('button', { name: 'View Leman Russ Commander datasheet' }).click()
  const orders = page.locator('aside[aria-label="Datasheet"]').getByRole('heading', { name: 'Orders', exact: true }).locator('..')
  await expect(orders).toBeVisible()
  await page.getByLabel('Add a unit').fill('Callidus Assassin')
  await page.getByRole('button', { name: 'Toggle Agents of the Imperium' }).click()
  await page.getByRole('button', { name: 'Add Callidus Assassin', exact: true }).click()
  await expect(page.locator('[data-unit="Callidus Assassin"]')).toBeVisible()
  await expect(page.getByText('Within the points limit')).toBeAttached()
})

test('Cadian Command Squad keeps weapon swaps on the model that takes them', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Astra Militarum', 'Combined Arms')
  await add(page, 'Cadian Command Squad')
  const card = page.locator('[data-unit="Cadian Command Squad"]')
  const open = () => card.getByRole('button', { name: 'Cadian Command Squad', exact: true }).click()
  await open()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  const model = (name: string) => loadout.getByLabel(`${name} models`, { exact: true }).locator('xpath=ancestor::section[1]')
  const commander = model('Cadian Commander')
  const veteran = model('Cadian Veteran Guardsman')
  const bearer = model('Cadian Veteran Guardsman w/ Regimental standard')
  const swap = async (control: ReturnType<Page['getByRole']>, weapon: string) => {
    await control.click()
    await waitForRosterSave(page, () => page.getByRole('option', { name: weapon, exact: true }).click())
  }
  const pistol = commander.getByRole('combobox', { name: 'Swap Laspistol' })
  const melee = commander.getByRole('combobox', { name: 'Swap Chainsword' })
  const veteranWeapon = veteran.getByRole('combobox', { name: 'Swap Chainsword' })
  const standard = bearer.getByRole('combobox', { name: 'Swap Regimental standard and lasgun' })

  await swap(pistol, 'Plasma pistol')
  await swap(melee, 'Power fist')
  await swap(veteranWeapon, 'Meltagun and close combat weapon')
  await swap(standard, 'Flamer')

  await page.reload()
  await open()
  await expect(pistol).toContainText('Plasma pistol')
  await expect(melee).toContainText('Power fist')
  await expect(veteranWeapon).toContainText('Meltagun and close combat weapon')
  await expect(standard).toContainText('Flamer')
  await expect(bearer.getByRole('listitem', { name: 'Regimental standard and lasgun', exact: true })).toHaveCount(0)
  await swap(standard, 'Regimental standard and lasgun')
  await expect(standard).toContainText('Regimental standard and lasgun')
  await expect(veteranWeapon).toContainText('Meltagun and close combat weapon')
})

test('a long unit name wraps inside the loadout pane on a small phone', async ({ page }) => {
  await openBuilder(page, 'Astra Militarum', 'Combined Arms')
  await add(page, 'Militarum Tempestus Command Squad')
  await page.setViewportSize({ width: 375, height: 667 })
  await page
    .locator('[data-unit="Militarum Tempestus Command Squad"]')
    .getByRole('button', { name: 'Militarum Tempestus Command Squad', exact: true })
    .click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  const name = loadout.getByRole('heading', { name: 'Militarum Tempestus Command Squad' })
  await expect(name).toBeVisible()
  await expectInsideHorizontalBounds(loadout, name)
})

async function plagueMarineVariants(page: Page) {
  await page.setViewportSize({ width: 1600, height: 900 })
  await seededRoster(page, { faction: 'Death Guard', detachment: 'Champions of Contagion' })
  await add(page, 'Plague Marines')
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(page.locator('[data-slot="roster-units"]'))
  const card = page.locator('[data-unit="Plague Marines"]')
  await card.getByRole('button', { name: /^Plague Marines/ }).click()
  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(loadout.getByLabel('Plague Champion models', { exact: true })).toHaveText('1')
  await expect(loadout.getByLabel('Plague Marine models', { exact: true })).toHaveText('4')
  // The Icon is a specialist, one model's, so the card ticks it rather than counting it.
  const icon = loadout.getByRole('button', { name: 'Icon of Despair (Aura)', exact: true })
  await waitForRosterSave(page, () => icon.click())
  await expect(icon).toHaveAttribute('data-taken', 'true')
  await expect(loadout.getByRole('button', { name: 'More Icon of Despair (Aura)' })).toHaveCount(0)
  await loadout.getByRole('combobox', { name: 'Swap a Boltgun' }).click()
  await waitForRosterSave(page, () => page.getByRole('option', { name: 'Meltagun', exact: true }).click())
  await expect(loadout.getByLabel('Meltagun count')).toHaveText('1')
  await expect(card).toContainText('4x Boltgun')
  await expect(card).toContainText('Icon of Despair')
  await expect(card).toContainText('Meltagun')
  await expect(loadout.getByLabel('Plague Marine models', { exact: true })).toHaveText('4')
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
  await page.reload()
  await card.getByRole('button', { name: /^Plague Marines/ }).click()
  await expect(card).toContainText('Icon of Despair')
  await expect(card).toContainText('Meltagun')
  await expect(loadout.getByLabel('Plague Marine models', { exact: true })).toHaveText('4')
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: 'Fewer Meltagun', exact: true }).click())
  await waitForRosterSave(page, () => icon.click())
  await expect(card).toContainText('5x Boltgun')
  await expect(card).not.toContainText('Icon of Despair')
  await expect(card).not.toContainText('Meltagun')
}

async function orkLoadoutVariants(page: Page) {
  await page.setViewportSize({ width: 1600, height: 900 })
  await seededRoster(page, { faction: 'Orks', detachment: 'War Horde' })
  await add(page, 'Nobz')
  await add(page, 'Boyz')
  const mode = page.getByRole('group', { name: 'Roster mode' })
  await expect(mode.getByRole('button', { name: 'View', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(page.locator('[data-slot="roster-units"]'))

  const card = page.locator('[data-unit="Nobz"]')
  await card.getByRole('button', { name: /^Nobz/ }).click()
  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(page.getByLabel('Nobz models', { exact: true })).toHaveText('5')
  await expect(loadout.getByRole('button', { name: / details$/ })).toHaveCount(0)
  await expect(loadout.getByRole('region', { name: /^kombi-rokkit profiles$/i })).toContainText('2 profiles')
  const datasheetHref = await loadout.getByRole('link', { name: 'Open full datasheet in a new tab' }).getAttribute('href')
  await loadout.getByRole('button', { name: 'Waaagh!', exact: true }).click()
  await expect(page.getByRole('tooltip')).toContainText('Waaagh!')
  await page.keyboard.press('Escape')

  // The previous tooltip can still be closing as this one opens, so read this one by its own name.
  const lethalHits = page.getByRole('tooltip').filter({ hasText: /Lethal Hits/i })
  await loadout.getByRole('button', { name: 'LETHAL HITS: non-MONSTER/VEHICLE', exact: true }).first().click()
  await expect(lethalHits).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(lethalHits).toBeHidden()
  await loadout.getByRole('button', { name: 'LETHAL HITS: non-MONSTER/VEHICLE', exact: true }).first().press('Enter')
  await expect(lethalHits).toBeVisible()
  await page.keyboard.press('Escape')

  const pair = 'Big Skorcha and Kustom Choppa'
  const profiles = loadout.getByRole('listitem', { name: pair, exact: true })
  await expect(profiles).toBeVisible()
  await expect(profiles).toContainText('Range')
  await expect(profiles.locator('[data-equipped]')).toHaveAttribute('data-equipped', 'false')
  const unselectedHeading = await profiles.locator('[data-equipped]').boundingBox()
  await expect(profiles).toHaveCSS('border-color', 'rgb(40, 50, 58)')
  // The cap the pair shares with the other swaps is said once in the card, above the first row it counts.
  await expect(loadout.locator('[data-cap]').filter({ hasText: 'In place of Kustom Krumpa and Kustom Shoota' })).toHaveCount(1)
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: `More ${pair}`, exact: true }).click())
  await expect(profiles.locator('[data-equipped]')).toHaveAttribute('data-equipped', 'true')
  // Marked in the action green, which the browser reports in its own colour space, so it is read as no longer the plain edge.
  await expect(profiles).not.toHaveCSS('border-color', 'rgb(40, 50, 58)')
  const selectedHeading = await profiles.locator('[data-equipped]').boundingBox()
  expect(selectedHeading?.x).toBe(unselectedHeading?.x)
  expect(selectedHeading?.width).toBe(unselectedHeading?.width)
  await expect(card).toContainText('Big Skorcha')
  await expect(card).toContainText('Kustom Choppa')
  await expect(card).toContainText('4x Kustom Shoota')
  await expect(loadout.getByLabel('Nobz models', { exact: true })).toHaveText('5')
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
  await page.reload()
  await expect(card).toBeVisible()
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0)
  // A phone may reopen the loadout over the roster once the page restores, so open it only while it is not showing.
  const nobs = loadout.getByLabel('Nobz models', { exact: true })
  await expect(async () => {
    if (!(await nobs.isVisible())) await card.getByRole('button', { name: /^Nobz/ }).click({ timeout: 2_000 })
    await expect(nobs).toHaveText('5', { timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  await expect(loadout.getByLabel(`${pair} count`, { exact: true })).toHaveText('1')
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: `Fewer ${pair}`, exact: true }).click())
  await expect(profiles.locator('[data-equipped]')).toHaveAttribute('data-equipped', 'false')
  await expect(card).toContainText('5x Kustom Shoota')
  await expect(card).not.toContainText('Big Skorcha')

  const boyz = page.locator('[data-unit="Boyz"]')
  await boyz.getByRole('button', { name: /^Boyz/ }).click()
  await expect(loadout.getByLabel('Boy models', { exact: true })).toHaveText('9')
  await expect(loadout.getByLabel('Nob models', { exact: true })).toHaveText('1')
  // Each Boy carries a slugga, shoota and choppa, and one in ten can swap his shoota for a big shoota.
  for (const weapon of [/^Slugga/, /^Shoota/, /^Big Shoota/])
    await expect(loadout.locator('[data-equipped]').filter({ hasText: weapon }).first()).toBeVisible()
  await expect(loadout.getByText('Kustom Choppa and Kombi-skorcha', { exact: true })).toHaveCount(0)
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: 'More Rokkit Launcha', exact: true }).click())
  await expect(boyz).toContainText('Rokkit Launcha')
  await expect(boyz).toContainText('8x Shoota')
  await expect(loadout.getByRole('button', { name: 'More Rokkit Launcha', exact: true })).toBeDisabled()
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: 'Fewer Rokkit Launcha', exact: true }).click())
  await expect(boyz).toContainText('9x Shoota')
  // The Nob is one model: a swap is a row pressed in place of what it replaces, and the weapon replaced is pressed to
  // put it back, while every row keeps its place.
  const nob = loadout.getByLabel('Nob models', { exact: true }).locator('xpath=ancestor::p[1]/..')
  const press = (name: string) => waitForRosterSave(page, () => nob.locator(`li[role="button"][aria-label="${name}"]`).click())
  const rowNames = () => nob.locator('li[aria-label]').evaluateAll((rows) => rows.map((row) => row.getAttribute('aria-label')))
  const originalRows = await rowNames()
  await press('Kustom Shoota')
  await expect(nob.locator('li[role="button"][aria-label="Kustom Shoota"]')).toHaveCount(0)
  await expect(boyz).toContainText('Kustom Shoota')
  await expect(boyz).not.toContainText('Kombi-skorcha')
  await expect(loadout.getByLabel('Nob models', { exact: true })).toHaveText('1')
  expect(await rowNames()).toEqual(originalRows)
  await press('Kombi-skorcha')
  await expect(boyz).toContainText('Kombi-skorcha')
  expect(await rowNames()).toEqual(originalRows)
  await press('Power Klaw')
  await expect(boyz).toContainText('Power Klaw')
  await expect(boyz).not.toContainText('Kustom Choppa')
  await press('Kustom Choppa')
  await expect(boyz).toContainText('Kustom Choppa')
  await press('Big Choppa')
  await expect(boyz).toContainText('Big Choppa')
  await expect(boyz).not.toContainText('Kustom Choppa')
  await expect(boyz).not.toContainText('Kombi-skorcha')
  await page.reload()
  await expect(boyz).toContainText('Big Choppa')
  await boyz.getByRole('button', { name: /^Boyz/ }).click()
  await press('Kustom Choppa')
  await expect(boyz).toContainText('Kustom Choppa')
  await expect(boyz).toContainText('Kombi-skorcha')
  await page.getByRole('button', { name: 'View', exact: true }).click()
  const melee = loadout.locator('section').filter({ has: page.locator(':scope > p', { hasText: /^Melee/ }) })
  const ranged = loadout.locator('section').filter({ has: page.locator(':scope > p', { hasText: /^Ranged$/ }) })
  await expect(melee.getByRole('heading', { name: 'Kustom Choppa (War Horde)', exact: true })).toBeVisible()
  await expect(ranged.getByRole('region', { name: /kombi-skorcha profiles/i })).toBeVisible()
  await expect(loadout.getByRole('button', { name: 'Fewer Kustom Choppa', exact: true })).toHaveCount(0)
  await page.goto(datasheetHref!)
  const firingProfiles = page.getByRole('rowgroup', { name: /^kombi-rokkit profiles$/i })
  await expect(firingProfiles).toContainText('2 profiles')
  await firingProfiles.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await expectNoPageOverflow(page)
}

test('Plague Marine variants share a model card', async ({ page }) => {
  await signUp(page, 'Richard')
  await plagueMarineVariants(page)

  // A squad with chosen loadouts is priced at the size it shrinks to.
  const loadout = page.locator('aside[aria-label="Loadout"]')
  const marines = loadout.locator('section').filter({ has: page.getByLabel('Plague Marine models', { exact: true }) })
  const total = page.locator('[data-stat="points"]')
  await expect(total).toHaveText(/^\d+\/2000$/)
  const fivePoints = await total.innerText()
  for (let model = 5; model < 10; model++)
    await waitForRosterSave(page, () => page.getByRole('button', { name: 'More models in Plague Marines' }).click())
  await expect(marines.getByLabel('Plague Marine models', { exact: true })).toHaveText('9')
  await loadout.getByRole('combobox', { name: 'Swap a Boltgun' }).click()
  await waitForRosterSave(page, () => page.getByRole('option', { name: 'Plague spewer', exact: true }).click())
  for (let model = 10; model > 5; model--)
    await waitForRosterSave(page, () => page.getByRole('button', { name: 'Fewer models in Plague Marines' }).click())
  await expect(marines.getByLabel('Plague Marine models', { exact: true })).toHaveText('4')
  await expect(marines.getByLabel('Plague spewer count', { exact: true })).toHaveText('1')
  await expect(total).toHaveText(fivePoints)

  // A phone shows the open loadout as a sheet over the roster.
  await page.setViewportSize(PHONE)
  await expect(loadout.getByLabel('Plague Marine models', { exact: true })).toHaveText('4')
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
  await loadout.getByRole('button', { name: 'Back to roster' }).click()
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(page.locator('[data-slot="roster-units"]'))
})

test('Ork loadout variants share compact model cards', async ({ page }) => {
  await signUp(page, 'Richard')
  await orkLoadoutVariants(page)
  // The pass ends in View, which the reader's next roster keeps, here on a phone.
  await page.setViewportSize(PHONE)
  await seededRoster(page, { faction: 'Orks', detachment: 'War Horde' })
  await add(page, 'Nobz')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('group', { name: 'Roster mode' }).getByRole('button', { name: 'View', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(page.locator('[data-slot="roster-units"]'))
  await page.locator('[data-unit="Nobz"]').getByRole('button', { name: /^Nobz/ }).click()
  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(loadout.getByText('Ranged', { exact: true }).first()).toBeVisible()
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
})

test('Death Guard champions expose their legal wargear', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 1200 })
  await openBuilder(page, 'Death Guard', 'Champions of Contagion')
  await add(page, 'Deathshroud Terminators')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(page.locator('[data-slot="roster-units"]'))
  await page
    .locator('[data-unit="Deathshroud Terminators"]')
    .getByRole('button', { name: /^Deathshroud Terminators/ })
    .click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
  const deathshroud = page.locator('[data-unit="Deathshroud Terminators"]')
  await expect(loadout.getByLabel('Deathshroud Champion models')).toHaveText('1')
  await expect(loadout.getByLabel('Deathshroud Terminator models')).toHaveText('2')
  // The Champion carries one gauntlet and may take a second and the icon, each once: each is a row pressed on and off.
  const champion = loadout.getByLabel('Deathshroud Champion models').locator('xpath=ancestor::p[1]/..')
  const extra = champion.locator('li[role="button"][aria-label="Plaguespurt gauntlet"]')
  const icon = champion.locator('li[role="button"][aria-label="Icon of Despair (Aura)"]')
  await expect(champion.getByLabel('Plaguespurt gauntlet count')).toHaveText('1')
  await expect(extra).not.toHaveAttribute('data-taken')
  await expect(loadout.getByRole('button', { name: /More Plaguespurt gauntlet/ })).toHaveCount(0)
  await expect(icon).not.toHaveAttribute('data-taken')
  await expect(loadout.getByRole('button', { name: /More Icon of Despair/ })).toHaveCount(0)

  await waitForRosterSave(page, () => extra.click())
  await expect(extra).toHaveAttribute('data-taken')
  await waitForRosterSave(page, () => extra.click())
  await expect(extra).not.toHaveAttribute('data-taken')
  await waitForRosterSave(page, () => extra.click())
  await waitForRosterSave(page, () => icon.click())
  await expect(icon).toHaveAttribute('data-taken')
  await expect(champion.locator('li[aria-label="Icon of Despair (Aura)"]')).toHaveCount(1)
  await expect(extra).toHaveAttribute('data-taken')
  await expect(champion.getByLabel('Plaguespurt gauntlet count')).toHaveText('1')
  await expect(deathshroud).toContainText('4x Plaguespurt gauntlet')
  await expect(deathshroud).toContainText('3x Manreaper')

  await loadout.getByRole('button', { name: 'Back to roster' }).click()
  await page.getByRole('button', { name: 'Add units' }).click()
  await add(page, 'Plague Marines')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await page
    .locator('[data-unit="Plague Marines"]')
    .getByRole('button', { name: /^Plague Marines/ })
    .first()
    .click()

  await expectNoPageOverflow(page)
  await expectNoHorizontalOverflow(loadout)
  const plagueMarinesDatasheet = loadout.getByRole('link', { name: 'Open full datasheet in a new tab' })
  await expect(plagueMarinesDatasheet).toHaveAttribute('href', '/factions/death-guard/rules/mfm-1-6/datasheets/plague-marines')
  const [openedPlagueMarines] = await Promise.all([page.waitForEvent('popup'), plagueMarinesDatasheet.click()])
  await expect(openedPlagueMarines).toHaveURL(/\/factions\/death-guard\/rules\/mfm-1-6\/datasheets\/plague-marines/)
  await openedPlagueMarines.close()
  // The Champion is one model, so his power fist is a row pressed in place of his plague knives.
  const plagueChampion = loadout.getByLabel('Plague Champion models').locator('xpath=ancestor::p[1]/..')
  const fist = plagueChampion.locator('li[role="button"][aria-label="Power fist"]')
  await expect(fist).toBeVisible()
  await waitForRosterSave(page, () => fist.click())
  await expect(plagueChampion.locator('li[aria-label="Power fist"]')).toHaveAttribute('data-taken')
  await expect(plagueChampion.locator('li[aria-label="Plague knives"]')).not.toHaveAttribute('data-taken')
})

test('removing one loadout does not choose another piece of the same model as its replacement', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openBuilder(page, 'Black Templars', "Marshal's Household")
  await add(page, 'Crusader Squad')
  await page
    .locator('[data-unit="Crusader Squad"]')
    .getByRole('button', { name: /^Crusader Squad/ })
    .click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(loadout.getByLabel('Bolt Rifle count', { exact: true })).toHaveText('5 of 5')
  // One Initiate's swap takes his bolt rifle and nothing else of his.
  const swap = 'Heavy Bolt Pistol and Initiate Chainsword'
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: `More ${swap}`, exact: true }).click())
  await expect(loadout.getByLabel(`${swap} count`, { exact: true })).toHaveText('1')
  await expect(loadout.getByLabel('Bolt Rifle count', { exact: true })).toHaveText('4 of 5')
  await expect(loadout.getByLabel('Pyreblaster count', { exact: true })).toHaveText('0')
  await expect(loadout.getByLabel('Heavy Bolt Pistol and Power Fist count', { exact: true })).toHaveText('0')
  await expect(page.getByLabel('Crusader Squad models')).toHaveText('10')

  // A supplement imports shared Space Marine units and its detachment group.
  await add(page, 'Intercessor Squad')
  await expect(page.locator('[data-unit="Intercessor Squad"]')).toBeVisible()
  const setup = await openRosterSetup(page)
  await chooseOption(page, 'Faction', 'Imperial Fists')
  await expect(setup.getByRole('button', { name: 'Select Ceramite Sentinels' })).toBeVisible()
  await expect(setup.getByRole('button', { name: /Select Imperialis Fleet/ })).toHaveCount(0)
})
