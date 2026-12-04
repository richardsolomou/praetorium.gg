import type { Route } from '@playwright/test'
import { expect, test } from './test'
import { add, arrangeByRole, expectNoHorizontalOverflow } from './builder.harness'
import {
  chooseRosterAction,
  confirmRosterSetup,
  attachRoster,
  createBattle,
  createRoster,
  seededRoster,
  retryUntilVisible,
  signUp,
  uniqueName,
  waitForRosterSave,
  renameRoster,
  expectNoPageOverflow,
  openRosterSetup,
  recordSaves,
  chooseLibraryAction,
  openLibraryShare,
  PHONE,
  startVisitorRoster,
} from './account'
import { productOperator, productSql, userIdFor, lastPathSegment } from './storage'
import { screenshot } from './screenshots'

test('the roster library reserves its rows while the first page loads', async ({ browser, page: savedPage }) => {
  await signUp(savedPage, 'Loading')
  const rosterName = await seededRoster(savedPage, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Loading roster' })

  const firstFrameContext = await browser.newContext({ javaScriptEnabled: false, storageState: await savedPage.context().storageState() })
  const firstFrame = await firstFrameContext.newPage()
  await firstFrame.goto('/rosters')
  const firstFrameRubric = firstFrame.locator('main section').last().locator('.rubric')
  await expect(firstFrameRubric.getByText('Rosters', { exact: true })).toBeVisible()
  await expect(firstFrameRubric.getByLabel('Loading roster count')).toBeVisible()
  await expect(firstFrame.getByRole('button', { name: 'New roster', exact: true })).toBeVisible()
  await expect(firstFrame.getByLabel('Loading roster creation options')).toHaveCount(0)
  await screenshot(firstFrame, 'loading-roster-library-no-js.png', { fullPage: true })
  await firstFrame.setViewportSize(PHONE)
  await expectNoPageOverflow(firstFrame)
  await screenshot(firstFrame, 'loading-roster-library-no-js-phone.png', { fullPage: true })
  await firstFrameContext.close()

  const coldContext = await browser.newContext({ storageState: await savedPage.context().storageState() })
  const page = await coldContext.newPage()
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 1
  })
  try {
    // The home page loads a player's lists for its own shelf, so the walk starts from a page that does not.
    await page.goto('/leaderboard')
    const { promise: held, resolve: release } = Promise.withResolvers<void>()
    await page.route('**/_serverFn/**', async (route) => {
      await held
      await route.continue()
    })

    await page.getByRole('link', { name: 'Rosters', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Rosters', exact: true, level: 1 })).toBeVisible()
    const libraryRubric = page.locator('main section').last().locator('.rubric')
    await expect(libraryRubric.getByText('Rosters', { exact: true })).toBeVisible()
    await expect(libraryRubric.getByLabel('Loading roster count')).toBeVisible()
    const createRosterButton = page.getByRole('button', { name: 'New roster', exact: true })
    await expect(createRosterButton).toBeVisible()
    await expect(page.getByLabel('Loading roster creation options')).toHaveCount(0)
    await createRosterButton.click()
    await expect(page.getByRole('heading', { name: 'Create roster' })).toBeVisible()
    await page.keyboard.press('Escape')
    await screenshot(page, 'loading-roster-library.png', { fullPage: true })
    await page.setViewportSize(PHONE)
    await expectNoPageOverflow(page)
    await screenshot(page, 'loading-roster-library-phone.png', { fullPage: true })
    release()
    const row = page.locator(`[data-roster="${rosterName}"]`)
    await expect(row).toBeVisible()
    await expect(row).toContainText('Take and Hold')
    await expectNoPageOverflow(page)
    await screenshot(page, 'roster-library-disposition-phone.png', { fullPage: true })
    await page.unroute('**/_serverFn/**')
  } finally {
    await coldContext.close()
  }
})

test('the roster library counts every saved list and prices more rows on demand', async ({ page }) => {
  const { email } = await signUp(page, 'Paged library')
  await page.goto('/rosters')
  const count = page.locator('main section').last().locator('.rubric .readout')
  await expect(count).toHaveText('0')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'First roster' })
  const rosterId = lastPathSegment(page.url())
  await page.goto('/rosters')
  await expect(count).toHaveText('1')
  await expect(page.locator('[data-roster]')).toHaveCount(1)

  const userId = await userIdFor(email)
  const operator = await productOperator()
  const source = await operator.roster(rosterId)
  if (!source) throw new Error('Saved roster missing')
  for (let index = 1; index <= 20; index++) {
    await operator.saveRoster({
      ...source,
      id: crypto.randomUUID(),
      userId,
      name: `Roster ${index}`,
      automaticName: false,
      now: Date.now() + index,
    })
  }
  await page.reload()
  await expect(count).toHaveText('21')
  await expect(page.locator('[data-roster]')).toHaveCount(20)
  await page.getByRole('button', { name: 'Show more rosters' }).click()
  await expect(page.locator('[data-roster]')).toHaveCount(21)
  await expect(
    page
      .locator('[data-roster]')
      .last()
      .getByText(/^\d+\/2000$/),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show more rosters' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Sort: Recently updated' }).click()
  await page.getByRole('menuitemradio', { name: 'A to Z' }).click()
  await expect(page.locator('[data-roster]')).toHaveCount(20)
  await expect(page.getByRole('button', { name: 'Show more rosters' })).toBeVisible()
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await screenshot(page, 'roster-library-paged-phone.png')
})

test('opening an unchanged list saves nothing, and an edit still saves', async ({ page }) => {
  await signUp(page, 'Unchanged')
  // Creating the list and naming it are both saves; `createRoster` waits for the name's.
  const rosterName = await createRoster(page, { faction: 'Necrons', detachment: /Awakened Dynasty/, name: 'Unchanged roster' })
  const saves = recordSaves(page)

  await page.reload()
  await expect(page.getByLabel('List name')).toHaveValue(rosterName)
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await page.waitForLoadState('networkidle')
  expect(saves).toEqual([])

  await renameRoster(page, `${rosterName} edited`)
  expect(saves).toHaveLength(1)
})

test('automatic roster names are saved with edits and a player can override or restore them', async ({ page }) => {
  await signUp(page, 'Automatic roster')
  await startVisitorRoster(page)
  const name = page.getByLabel('List name')
  await expect(name).toHaveValue('')
  await expect(name).toHaveAttribute('placeholder', 'AD 2K')

  await waitForRosterSave(page, async () => {
    await add(page, 'Immortals')
  })
  await expect(name).toHaveAttribute('placeholder', 'AD 2K - Immortals')
  await page.reload()
  await expect(name).toHaveValue('')
  await expect(name).toHaveAttribute('placeholder', 'AD 2K - Immortals')

  await renameRoster(page, 'My Necrons')
  await page.reload()
  await expect(name).toHaveValue('My Necrons')
  await waitForRosterSave(page, async () => {
    await add(page, "C'tan Shard of the Deceiver")
  })
  await page.reload()
  await expect(name).toHaveValue('My Necrons')
  await renameRoster(page, '')
  await page.reload()
  await expect(name).toHaveValue('')
  await expect(name).toHaveAttribute('placeholder', "AD 2K - C'tan")
  await screenshot(page, 'automatic-roster-reloaded.png')
})

test('a filed roster stays under All with its folder named, and its folder keeps the search', async ({ page }) => {
  await signUp(page, 'Folders')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Dynasty 2k' })
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Another list' })

  await page.goto('/rosters')
  const strip = page.getByRole('navigation', { name: 'Folders' })
  await expect(strip.getByRole('button', { name: 'New folder' })).toBeVisible()
  await chooseLibraryAction(page, 'Dynasty 2k', 'Move to folder…')
  await page.getByRole('dialog').getByRole('button', { name: 'New folder…' }).click()
  await page.getByLabel('Folder name').fill('GT')
  await page.getByRole('button', { name: 'Create and move' }).click()
  const folder = strip.getByRole('link', { name: 'Folder GT, 1 roster', exact: true })
  await expect(folder).toBeVisible()
  const folderLabel = page.locator('[data-roster="Dynasty 2k"]').getByText('GT', { exact: true })
  await expect(folderLabel).toBeVisible()
  await expect(strip.getByRole('link', { name: 'All, 2 rosters', exact: true })).toHaveAttribute('aria-current', 'page')

  await strip.getByRole('link', { name: 'Not in a folder, 1 roster', exact: true }).click()
  await expect(page.locator('[data-roster="Another list"]')).toBeVisible()
  await expect(page.locator('[data-roster="Dynasty 2k"]')).toHaveCount(0)
  // Clearing the filters keeps the player in Not in a folder, which is where they are rather than a filter.
  await page.getByPlaceholder('Search your rosters…').fill('Dynasty')
  await expect(page.locator('[data-roster="Another list"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Not in a folder' })).toBeVisible()
  await expect(page.locator('[data-roster="Another list"]')).toBeVisible()

  await page.getByPlaceholder('Search your rosters…').fill('Dynasty')
  await expect(page.locator('[data-roster="Another list"]')).toHaveCount(0)
  await expect(folder).toBeVisible()
  await folder.click()
  await expect(page.getByRole('heading', { level: 2, name: 'GT' })).toBeVisible()
  // Only the open folder is the current scope, though every chip's address shares its search.
  await expect(strip.locator('[aria-current="page"]')).toHaveCount(1)
  await expect(folder).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('[data-roster="Dynasty 2k"]')).toBeVisible()
  await expect(folderLabel).toHaveCount(0)
  await expect(page.getByPlaceholder('Search your rosters…')).toHaveValue('Dynasty')

  // A roster dragged onto a folder's chip is filed in it.
  await page.getByPlaceholder('Search your rosters…').fill('')
  await strip.getByRole('link', { name: /^All,/ }).click()
  await page.locator('[data-roster="Another list"]').getByRole('link').first().dragTo(folder)
  await expect(strip.getByRole('link', { name: 'Folder GT, 2 rosters', exact: true })).toBeVisible()
  await expect(page.locator('[data-roster="Another list"]').getByText('GT', { exact: true })).toBeVisible()
})

test('folders nest, move through their menu, and stay once every roster is deleted', async ({ browser, page }) => {
  const account = await signUp(page, 'Folder tree')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Dynasty 2k' })
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Another list' })
  // A folder saved with the id `unfiled`, as the assistant's folder tool may choose, before the library first reads folders.
  const product = await productOperator()
  await product.changeRosterFolders(
    await userIdFor(account.email),
    { kind: 'add', id: 'unfiled', name: 'Odd id', parentId: null },
    Date.now(),
  )

  await page.goto('/rosters')
  const strip = page.getByRole('navigation', { name: 'Folders' })
  await chooseLibraryAction(page, 'Dynasty 2k', 'Move to folder…')
  await page.getByRole('dialog').getByRole('button', { name: 'New folder…' }).click()
  await page.getByLabel('Folder name').fill('GT')
  await page.getByRole('button', { name: 'Create and move' }).click()
  const folder = strip.getByRole('link', { name: 'Folder GT, 1 roster', exact: true })
  await expect(folder).toBeVisible()
  await folder.click()
  await expect(page.getByRole('heading', { level: 2, name: 'GT' })).toBeVisible()

  // The folder with the id `unfiled` opens as itself, not as Not in a folder.
  await strip.getByRole('link', { name: 'Folder Odd id, 0 rosters', exact: true }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Odd id' })).toBeVisible()
  await expect(page.locator('[data-roster="Another list"]')).toHaveCount(0)
  await strip.getByRole('link', { name: 'Not in a folder, 1 roster', exact: true }).click()
  await expect(page.locator('[data-roster="Another list"]')).toBeVisible()
  await folder.click()

  // A roster in a folder inside GT still counts toward GT and names its own folder, and a search narrows the counts.
  await page.getByPlaceholder('Search your rosters…').fill('')
  await page.getByRole('button', { name: 'Actions for GT', exact: true }).click()
  await page.getByRole('menuitem', { name: 'New folder inside…' }).click()
  await page.getByLabel('Folder name').fill('Round 1')
  await page.getByRole('button', { name: 'Create folder' }).click()
  await chooseLibraryAction(page, 'Dynasty 2k', 'Move to folder…')
  await page.getByRole('dialog').getByRole('button', { name: 'Round 1' }).click()
  const roundOne = strip.getByRole('list', { name: 'Inside GT' }).getByRole('link', { name: 'Folder Round 1, 1 roster', exact: true })
  await expect(roundOne).toBeVisible()
  await expect(folder).toBeVisible()
  await expect(page.locator('[data-roster="Dynasty 2k"]').getByText('Round 1', { exact: true })).toBeVisible()
  await page.getByPlaceholder('Search your rosters…').fill('Another')
  await expect(strip.getByRole('link', { name: 'Folder GT, 0 rosters', exact: true })).toBeVisible()

  // Move folder… takes a folder and its rosters out to the top level.
  await page.getByPlaceholder('Search your rosters…').fill('')
  await roundOne.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move folder…' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Top level' }).click()
  const topLevel = strip.getByRole('list', { name: 'Top level' })
  await expect(topLevel.getByRole('link', { name: 'Folder Round 1, 1 roster', exact: true })).toBeVisible()
  // Another browser, with none of this one's queued saves, sees the move once the server holds it.
  const { cookies } = await page.context().storageState()
  const elsewhere = await browser.newContext({ storageState: { cookies, origins: [] } })
  const other = await elsewhere.newPage()
  const otherTop = other.getByRole('navigation', { name: 'Folders' }).getByRole('list', { name: 'Top level' })
  await expect(async () => {
    await other.goto('/rosters')
    await expect(otherTop.getByRole('link', { name: 'Folder Round 1, 1 roster', exact: true })).toBeVisible({ timeout: 5_000 })
  }).toPass()
  await expect(otherTop.getByRole('link', { name: 'Folder GT, 0 rosters', exact: true })).toBeVisible()
  await elsewhere.close()

  // With every roster deleted, the folders stay in reach.
  await page.getByPlaceholder('Search your rosters…').fill('')
  await strip.getByRole('link', { name: /^All,/ }).click()
  for (const name of ['Dynasty 2k', 'Another list']) {
    await chooseLibraryAction(page, name, 'Delete')
    await page.getByRole('button', { name: 'Delete roster' }).click()
    await expect(page.locator(`[data-roster="${name}"]`)).toHaveCount(0)
  }
  await expect(strip.getByRole('link', { name: 'Folder GT, 0 rosters', exact: true })).toBeVisible()
})

test('a roster variant is numbered and grouped under its base without renaming', async ({ browser, page }) => {
  await signUp(page, 'Variant roster')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Dynasty 2k' })
  await waitForRosterSave(page, async () => {
    await add(page, 'Immortals')
  })
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Another list' })

  await page.goto('/rosters')
  await chooseLibraryAction(page, 'Dynasty 2k', 'Create variant')
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 2')
  await expect(page.locator('[data-unit="Immortals"]')).toBeVisible()
  const variants = page.getByRole('button', { name: 'Variants (2)' })
  const entries = page.getByRole('navigation', { name: 'Variants' }).getByRole('link')
  const strip = page.locator('[data-compare-strip]')
  // The Variants menu lists the group to open a list from; comparing starts only when it is chosen there.
  const compareChanges = page.getByRole('menuitem', { name: 'Compare changes' })
  await retryUntilVisible(compareChanges, () => variants.click())
  await expect(page.getByRole('menuitem', { name: /^Variant 2/ })).toContainText('The same as the base')
  await screenshot(page, 'roster-variants-menu.png')
  await expect(strip).toBeHidden()
  await compareChanges.click()
  await expect(strip).toBeVisible()
  await expect(entries.nth(1)).toContainText('The same as the base')
  // Comparing stays open while the player edits, and the roster marks the unit as it is added, before it saves.
  await waitForRosterSave(page, async () => {
    const picker = page.getByLabel('Add a unit')
    if (!(await picker.isVisible())) await page.getByRole('button', { name: 'Add units', exact: true }).click()
    await picker.fill('Lychguard')
    await page.getByRole('button', { name: 'Add Lychguard', exact: true }).first().click()
    await expect(page.locator('[data-unit-mark]').filter({ hasText: 'Lychguard' }).getByText('Added', { exact: true })).toBeVisible()
  })
  await expect(entries.nth(1)).toContainText('+ Lychguard')
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(strip).toBeHidden()

  await page.goto('/rosters')
  const second = page.locator('[data-roster="Dynasty 2k · 2"]')
  await expect(second).toHaveAttribute('data-variant', 'true')
  // A variant in the library is named by its place in its group and reads its changes as the Variants panel does.
  await expect(second.locator('[data-slot="variant-heading"]')).toHaveText('Variant 2')
  await expect(second.locator('[data-slot="roster-differences"]')).toHaveText('+ Lychguard')
  await expect
    .poll(() => page.locator('[data-roster]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-roster'))))
    .toEqual(['Dynasty 2k', 'Dynasty 2k · 2', 'Another list'])
  await screenshot(page, 'roster-variants-library.png', { fullPage: true })
  const baseVisibility = page.locator('[data-roster="Dynasty 2k"]').getByText('Public', { exact: true })
  await expect(baseVisibility).toBeVisible()
  const baseDetails = page.locator('[data-roster="Dynasty 2k"] [data-slot="roster-details"]')
  await expect(baseDetails).toHaveText(/1 unit · updated/, { useInnerText: true })
  await page.setViewportSize(PHONE)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  // A variant's changes keep to one line, cut short rather than wrapping when the row leaves them too little room.
  const lineHeights = await page
    .locator('[data-variant] [data-slot="roster-differences"]')
    .evaluateAll((lines) => lines.map((line) => line.getBoundingClientRect().height))
  expect(Math.max(...lineHeights)).toBeLessThan(30)
  await screenshot(page, 'roster-variants-library-phone.png', { fullPage: true })
  await page.setViewportSize({ width: 1440, height: 900 })

  await page.getByRole('link', { name: /Dynasty 2k · 2/ }).click()
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 2')
  await chooseRosterAction(page, 'Create variant')
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 3')
  await expect(page.locator('[data-unit="Immortals"]')).toBeVisible()
  const setup = await openRosterSetup(page)
  await setup.getByRole('button', { name: 'Select Awakened Dynasty', pressed: true }).click()
  await setup.getByRole('button', { name: 'Select Cursed Legion' }).click()
  await setup.getByRole('button', { name: 'Select Skyshroud Spearhead' }).click()
  await waitForRosterSave(page, () => confirmRosterSetup(setup))

  const firstFrameContext = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })
  const firstFrame = await firstFrameContext.newPage()
  await firstFrame.goto(page.url())
  await expect(firstFrame.getByRole('button', { name: 'Variants (3)' })).toBeVisible()
  await firstFrameContext.close()

  await page.setViewportSize(PHONE)
  await expect(page.getByRole('button', { name: 'Variants (3)' })).toBeVisible()
  await expectNoPageOverflow(page)
  await screenshot(page, 'roster-variants-switcher-phone.png')
  await page.setViewportSize({ width: 1440, height: 900 })

  const header = page.getByLabel('List name').locator('xpath=ancestor::header[1]')
  const variantHeight = (await header.boundingBox())!.height
  // Choosing a list in the Variants menu opens it without comparing.
  const menuEntry = (name: RegExp) => page.getByRole('menuitem', { name })
  await retryUntilVisible(menuEntry(/^Variant 2/), () => page.getByRole('button', { name: 'Variants (3)' }).click())
  await expect(menuEntry(/^Variant 3/)).toContainText('+ Lychguard')
  await screenshot(page, 'roster-variants-menu-group.png')
  await menuEntry(/^Variant 2/).click()
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 2')
  await expect(strip).toBeHidden()
  await retryUntilVisible(menuEntry(/^Variant 3/), () => page.getByRole('button', { name: 'Variants (3)' }).click())
  await menuEntry(/^Variant 3/).click()
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 3')
  await retryUntilVisible(compareChanges, () => page.getByRole('button', { name: 'Variants (3)' }).click())
  await compareChanges.click()
  await expect(entries).toHaveText([/^Base\s*\d+\/2000/, /^Variant 2\s*\d+\/2000/, /^Variant 3 · open\s*\d+\/2000/])
  await expect(entries.nth(2)).toHaveAttribute('aria-current', 'page')
  await expect(entries.nth(2)).toContainText('+ Lychguard')
  // Against the base, the Lychguard variant 2 added reads as added on variant 3 too.
  const lychguardTag = page.locator('[data-unit-mark]').filter({ hasText: 'Lychguard' }).getByText('Added', { exact: true })
  await expect(lychguardTag).toBeVisible()
  await screenshot(page, 'roster-variants-switcher.png')
  // Against variant 2, which it was made from, variant 3 changed only its detachment, so no unit is marked.
  const against = page.getByRole('combobox', { name: 'Showing changes from' })
  await against.click()
  await page.getByRole('option', { name: 'Variant 2' }).click()
  // The select's chevron carries a text glyph, so its text holds more than the list's name.
  await expect(against).toContainText('Variant 2')
  await expect(lychguardTag).toBeHidden()
  await expect(page.locator('[data-compare-strip]').getByRole('status')).toHaveCount(0)
  await expect(page.getByText(/^(Added|Changed|Removed)$/)).toHaveCount(0)
  // Opening another list of the group keeps comparing.
  await entries.first().click()
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k')
  await expect(strip).toBeVisible()
  // So does opening one from the Variants menu, still against the list chosen in the strip.
  await retryUntilVisible(menuEntry(/^Variant 3/), () => page.getByRole('button', { name: 'Variants (3)' }).click())
  await menuEntry(/^Variant 3/).click()
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 3')
  await expect(against).toContainText('Variant 2')
  // Stop comparing in the menu ends comparing and stays on the open list.
  const stopComparing = page.getByRole('menuitem', { name: 'Stop comparing' })
  await retryUntilVisible(stopComparing, () => page.getByRole('button', { name: 'Variants (3)' }).click())
  await stopComparing.click()
  await expect(strip).toBeHidden()
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 3')
  await retryUntilVisible(menuEntry(/^Base/), () => page.getByRole('button', { name: 'Variants (3)' }).click())
  await menuEntry(/^Base/).click()
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k')
  await screenshot(page, 'roster-base-refreshed.png')

  await page.goto('/rosters')
  const third = page.locator('[data-roster="Dynasty 2k · 3"]')
  await expect(third).toHaveAttribute('data-variant', 'true')
  await expect(third.locator('[data-slot="roster-differences"]')).toContainText('Skyshroud Spearhead')
  await page.setViewportSize(PHONE)
  const variantLineHeights = await page
    .locator('[data-variant] [data-slot="roster-differences"]')
    .evaluateAll((lines) => lines.map((line) => line.getBoundingClientRect().height))
  expect(Math.max(...variantLineHeights)).toBeLessThan(30)
  // A phone puts a base's name beside its points, and its chips on a line running beneath them.
  const baseRow = page.locator('[data-roster="Dynasty 2k"]')
  const baseName = await baseRow.getByText('Dynasty 2k', { exact: true }).boundingBox()
  const basePoints = await baseRow.getByText(/^\d+\/2000$/).boundingBox()
  expect(Math.abs(baseName!.y - basePoints!.y)).toBeLessThan(8)
  const baseChips = await baseRow.locator('[data-slot="roster-chips"]').boundingBox()
  expect(baseChips!.x + baseChips!.width).toBeGreaterThan(basePoints!.x)
  // A phone reads the visibility in the details line, leaving the points one line.
  await expect(baseRow.getByText('Public', { exact: true })).toBeHidden()
  await expect(baseDetails).toHaveText(/1 unit · Public · updated/, { useInnerText: true })
  // A phone gives a variant's chips their own line, running beneath its points rather than squeezed beside them.
  const chipLine = await third.locator('[data-slot="roster-differences"]').boundingBox()
  const thirdPoints = await third.getByText(/^\d+\/2000$/).boundingBox()
  expect(chipLine!.x + chipLine!.width).toBeGreaterThan(thirdPoints!.x)
  await screenshot(page, 'roster-variants-library-detachments-phone.png', { fullPage: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('link', { name: /Another list/ }).click()
  await expect(page.getByLabel('List name')).toHaveValue('Another list')
  await expect(page.getByRole('button', { name: /^Variant/ })).toHaveCount(0)
  // A variant's place in its group costs the header no extra line.
  expect((await header.boundingBox())!.height).toBe(variantHeight)
})

test('a battle’s roster chooser tells a variant apart from its base', async ({ page }) => {
  await signUp(page, 'Variant chooser')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Dynasty 2k' })
  await waitForRosterSave(page, async () => {
    await add(page, 'Immortals')
  })
  await chooseRosterAction(page, 'Create variant')
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 2')
  await waitForRosterSave(page, async () => {
    const picker = page.getByLabel('Add a unit')
    if (!(await picker.isVisible())) await page.getByRole('button', { name: 'Add units', exact: true }).click()
    await picker.fill('Lychguard')
    await page.getByRole('button', { name: 'Add Lychguard', exact: true }).first().click()
  })

  await createBattle(page, { practice: true })
  await page.locator('[data-face-off-side="0"]').getByRole('button', { name: 'Choose army', exact: true }).click()
  const chooser = page.getByRole('dialog', { name: 'Choose your roster' })
  const group = chooser.locator('[data-roster-group]')
  await expect(group.locator('[data-roster]')).toHaveCount(2)
  const variant = group.locator('[data-roster="Dynasty 2k · 2"]')
  const base = group.locator('[data-roster="Dynasty 2k"]')
  await expect(variant).toHaveAttribute('data-variant', 'true')
  await expect(variant.locator('[data-slot="roster-differences"]')).toHaveText(/^\+\s*1 unit: Lychguard$/)
  const points = async (roster: typeof variant) => Number((await roster.getByText(/^\d+\/2000$/).innerText()).split('/')[0])
  expect(await points(variant)).toBeGreaterThan(await points(base))
  await screenshot(page, 'roster-chooser-variants.png')
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await screenshot(page, 'roster-chooser-variants-phone.png')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.keyboard.press('Escape')
  await expect(chooser).toBeHidden()

  await attachRoster(page, 'Dynasty 2k · 2')
  await page.getByRole('button', { name: 'Change roster' }).click()
  await expect(chooser.locator('[data-roster="Dynasty 2k · 2"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(chooser.locator('[data-roster="Dynasty 2k"]')).toHaveAttribute('aria-pressed', 'false')
})

test('a connected legacy shell roster follows other tabs without replacing an unsaved edit', async ({ page }) => {
  await signUp(page, 'Live roster')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Live roster' })

  const viewer = await page.context().newPage()
  await viewer.addInitScript(() => {
    window.PraetoriumNative = { bridgeVersion: 3, capabilities: [] }
  })
  await viewer.goto(page.url())
  await expect(viewer.getByLabel('List name')).toHaveValue('Live roster')
  await viewer.getByRole('button', { name: 'View', exact: true }).click()

  await renameRoster(page, 'Updated live roster')
  await expect(viewer.getByLabel('List name')).toHaveValue('Updated live roster')

  await viewer.getByRole('button', { name: 'Build', exact: true }).click()
  await waitForRosterSave(page, async () => {
    await add(page, 'Immortals')
  })
  await expect(viewer.locator('[data-unit="Immortals"]')).toBeVisible()

  const { promise: heldSave, resolve: releaseSave } = Promise.withResolvers<void>()
  let localSaveStarted = false
  let remoteUpdateFetched = false
  await viewer.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'POST') {
      localSaveStarted = true
      await heldSave
      await route.continue()
      return
    }
    // Read here rather than from the page's response, whose body the browser may already have dropped.
    const response = await route.fetch()
    if ((await response.text()).includes('Changed elsewhere')) remoteUpdateFetched = true
    await route.fulfill({ response })
  })
  const field = viewer.getByLabel('List name')
  try {
    // A remote update still landing, or a reload before hydration, can drop the edit, so type it until its save starts.
    await expect(async () => {
      if ((await field.inputValue()) !== 'Local unsaved edit') await field.fill('Local unsaved edit')
      await expect.poll(() => localSaveStarted, { timeout: 3_000 }).toBe(true)
    }).toPass({ timeout: 30_000 })
    await renameRoster(page, 'Changed elsewhere')
    await expect.poll(() => remoteUpdateFetched).toBe(true)
    await expect(field).toHaveValue('Local unsaved edit')
  } finally {
    releaseSave()
  }
})

test('the roster library reprices a saved list edited in another tab', async ({ page }) => {
  await signUp(page, 'Live library')
  const rosterName = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Live library roster' })
  const viewer = await page.context().newPage()
  await viewer.goto('/rosters')
  const row = viewer.locator(`[data-roster="${rosterName}"]`)
  await expect(row.getByText('0/2000', { exact: true })).toBeVisible()

  await waitForRosterSave(page, async () => {
    await add(page, 'Immortals')
  })

  await expect(row.getByText(/^[1-9]\d*\/2000$/)).toBeVisible()
  await viewer.close()
})

test('a roster saved on the root ID of a current book opens its builder from the first frame', async ({ browser, page }) => {
  await signUp(page, 'Root book')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Root book roster' })
  const id = lastPathSegment(page.url())
  const [stored] = await productSql<{ catalogue_id: string }>`SELECT catalogue_id FROM rosters WHERE id = ${id}`
  await productSql`UPDATE rosters SET catalogue_id = ${stored.catalogue_id.split('~').at(-1)!} WHERE id = ${id}`

  const firstFrameContext = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })
  const firstFrame = await firstFrameContext.newPage()
  await firstFrame.goto(`/rosters/${id}`)
  await expect(firstFrame.getByLabel('List name')).toHaveValue('Root book roster')
  await expect(firstFrame.getByText('Army book replaced')).toHaveCount(0)
  await firstFrameContext.close()

  await page.reload()
  await expect(page.getByLabel('List name')).toHaveValue('Root book roster')
  await expect(page.getByText('Army book replaced')).toHaveCount(0)
})

test('archived rosters load a batch at a time', async ({ page }) => {
  const account = await signUp(page, 'Shelver')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Active list' })
  const product = await productOperator()
  const source = (await product.roster(lastPathSegment(page.url())))!
  const userId = await userIdFor(account.email)
  const now = Date.now()
  for (let index = 0; index < 21; index += 1) {
    const id = crypto.randomUUID()
    await product.saveRoster({ ...source, id, name: `Shelved ${index}`, now: now + index })
    await product.setRosterArchived(id, userId, true, now + index)
  }

  await page.goto('/rosters')
  await page.getByRole('button', { name: /^Archived/ }).click()
  const shelved = page.locator('[data-roster^="Shelved "]')
  await expect(shelved).toHaveCount(20)
  await page.getByRole('button', { name: 'Show more archived rosters' }).click()
  await expect(shelved).toHaveCount(21)

  // A ticked list a grouping change pages away leaves the batch action, and joins again once shown.
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Select Shelved 0', exact: true }).check()
  const selection = page.getByRole('toolbar', { name: 'Selected rosters' })
  await expect(selection).toContainText('1 selected')
  await page.getByRole('button', { name: /^Group:/ }).click()
  await page.getByRole('menuitemradio', { name: 'By faction' }).click()
  await expect(page.getByRole('button', { name: 'Group: By faction' })).toBeVisible()
  await expect(shelved).toHaveCount(20)
  await expect(selection).toContainText('Choose rosters to change together.')
  await page.getByRole('button', { name: 'Show more archived rosters' }).click()
  await expect(page.getByRole('checkbox', { name: 'Select Shelved 0', exact: true })).toBeChecked()
  await expect(selection).toContainText('1 selected')
})

test('a failed folder read is shown as an error, then Try again restores the library', async ({ page }) => {
  // No idle prefetch, so the library page makes the only folder read and no saved copy covers its failure.
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 0
  })
  await signUp(page, 'Folder failure')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Kept list' })
  await page.goto('/leaderboard')
  // Built server functions are named by hash, so the folder read is picked out by its answer.
  const failFolders = async (route: Route) => {
    const response = await route.fetch()
    const body = await response.text()
    if (body.includes('folders') && body.includes('filed')) await route.abort('failed')
    else await route.fulfill({ response, body })
  }
  await page.route('**/_serverFn/**', failFolders)

  await page.getByRole('link', { name: 'Rosters', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Could not load rosters' })).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('[data-roster="Kept list"]')).toHaveCount(0)

  await page.unroute('**/_serverFn/**', failFolders)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('[data-roster="Kept list"]')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Could not load rosters' })).toHaveCount(0)
})

test('a failed roster library read is not shown as an empty library', async ({ page }) => {
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 0
  })
  await signUp(page, 'Library failure')
  await page.goto('/leaderboard')
  await page.route('**/_serverFn/**', (route) => route.abort('failed'))

  await page.getByRole('link', { name: 'Rosters', exact: true }).click()

  await expect(page.getByRole('heading', { name: 'Could not load rosters' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('heading', { name: 'No rosters yet' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
})

/**
 * A list kept between battles. What is stored is the picks, so loading it re-prices
 * against the catalogue the instance currently holds — which is what a player
 * expects a saved list to do when the points change.
 */
test('a saved list is reopened, duplicated, shared and published', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await arrangeByRole(page)
  await page.setViewportSize({ width: 1600, height: 900 })

  await signUp(page, 'Alice')

  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty' })
  await add(page, 'Immortals')
  await add(page, 'Overlord')
  await page.locator('[data-unit="Overlord"]').getByRole('button', { name: 'Attach to unit: Overlord' }).click()
  await page.getByRole('menu').getByRole('menuitem', { name: 'Immortals', exact: true }).click()
  await expect(page.getByText('Leading')).toBeVisible()
  await page
    .getByRole('button', { name: /^Immortals/ })
    .first()
    .click()
  await page.getByRole('button', { name: /More models in Immortals/ }).click()

  const total = page.locator('[data-stat="points"]')
  // Wait for the resize to be priced; the preceding 155-point result can still be
  // visible while that request is in flight.
  await expect(total).toHaveText('220/2000')
  const priced = await total.innerText()

  // The name is offered, not demanded; this one is overridden on purpose.
  await renameRoster(page, 'Nurgle 2k')

  await page.getByRole('link', { name: 'Rosters' }).click()
  // The library prices every list in one answer, so each row asks for nothing of its own.
  await expect(page.locator('[data-roster="Nurgle 2k"]')).toContainText('220/2000')
  await page.getByRole('link', { name: /Nurgle 2k/ }).click()
  await expect(page).toHaveURL(/\/rosters\/[^/]+$/)
  const editor = page.locator('[data-roster-builder]')
  const rail = (await page.locator('[data-web-app-chrome]').boundingBox())!
  const editorBounds = await editor.boundingBox()
  expect(editorBounds?.x).toBe(rail.x + rail.width)
  expect(editorBounds?.width).toBe(1600 - rail.x - rail.width)
  const rosterUnits = page.locator('[data-slot="roster-units"]')
  await expect(rosterUnits.getByText('Characters', { exact: true }).locator('..')).toContainText(/Characters\s*\d+ pts\s*1/)
  await expect(rosterUnits.getByText('Battleline', { exact: true }).locator('..')).toContainText(/Battleline\s*\d+ pts\s*1/)
  await expect(rosterUnits.getByText('Infantry', { exact: true })).toHaveCount(0)
  await expect(total).toHaveText(priced)
  await page.reload()
  await expect(page.getByLabel('List name')).toHaveValue('Nurgle 2k')
  await expect(total).toHaveText(priced)
  await page
    .getByRole('button', { name: /^Immortals/ })
    .first()
    .click()

  const loadout = page.locator('aside[aria-label="Loadout"]')
  await expect(loadout.locator('[data-slot="unit-profile"]')).toBeVisible()
  await expect(loadout.getByText('Gauss blaster', { exact: true }).first()).toBeVisible()
  await expect(page.getByLabel('List name')).toHaveValue('Nurgle 2k')
  await expect(page.getByLabel('Immortals models')).toHaveText('6')
  await screenshot(page, 'saved-roster-edge-to-edge.png', { fullPage: true })

  // A second visit, in the same browser, starts from the saved list.
  await page.goto('/rosters')
  await page.getByRole('link', { name: /Nurgle 2k/ }).click()

  await expect(total).toHaveText(priced)
  await page
    .getByRole('button', { name: /^Immortals/ })
    .first()
    .click()
  await expect(page.getByLabel('Immortals models')).toHaveText('6')
  await expect(page.getByText('Leading')).toBeVisible()
  await expect(page.getByText('Awakened Dynasty', { exact: true }).first()).toBeVisible()

  await page.goto('/rosters')
  await chooseLibraryAction(page, 'Nurgle 2k', 'Duplicate')
  await page.getByRole('link', { name: /Copy of Nurgle 2k/ }).click()
  await expect(page.getByLabel('List name')).toHaveValue('Copy of Nurgle 2k')
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(page.getByLabel('Immortals models')).toHaveText('6')
  await page.goto('/rosters')
  const href = await page.getByRole('link', { name: /Copy of Nurgle 2k/ }).getAttribute('href')
  const roster = await context.newPage()
  await roster.goto(href!)
  await expect(roster.getByLabel('List name')).toHaveValue('Copy of Nurgle 2k')
  await expect(roster.getByRole('button', { name: 'Immortals', exact: true })).toBeVisible()
  await roster.emulateMedia({ media: 'print' })
  await screenshot(roster, 'shared-roster-print.png', { fullPage: true })
  const sharedUrl = roster.url()
  await roster.close()

  await context.addInitScript(() => {
    window.print = () => document.documentElement.setAttribute('data-print-called', 'true')
  })
  const print = page.waitForEvent('popup')
  await (await openLibraryShare(page, 'Copy of Nurgle 2k')).getByRole('button', { name: /^Print/ }).click()
  const printedRoster = await print
  await expect(printedRoster.locator('html')).toHaveAttribute('data-print-called', 'true')
  await printedRoster.close()

  await chooseLibraryAction(page, 'Copy of Nurgle 2k', 'Edit roster setup')
  const setup = page.getByRole('dialog', { name: 'Edit roster setup' })
  await setup.getByRole('combobox', { name: 'Access' }).click()
  await page.getByRole('option', { name: 'Unlisted — anyone with the link' }).click()
  const promoted = page.waitForResponse((response) => response.ok() && Boolean(response.request().postData()?.includes('"unlisted"')))
  await confirmRosterSetup(setup)
  await promoted

  // Public reads exactly as unlisted does. What it adds is being listed on the
  // owner's profile, which is the only place the two values look different.
  await chooseLibraryAction(page, 'Copy of Nurgle 2k', 'Edit roster setup')
  const publishing = page.getByRole('dialog', { name: 'Edit roster setup' })
  await publishing.getByRole('combobox', { name: 'Access' }).click()
  await page.getByRole('option', { name: 'Public — listed on your profile' }).click()
  const published = page.waitForResponse((response) => response.ok() && Boolean(response.request().postData()?.includes('"public"')))
  await confirmRosterSetup(publishing)
  await published

  await page.getByRole('button', { name: 'Account menu for Alice' }).click()
  await page.getByRole('menuitem', { name: 'My profile' }).click()
  const rostersTab = page.getByRole('tab', { name: /rosters/i })
  await expect(async () => {
    await rostersTab.click()
    await expect(page.locator('[data-player-rosters]')).toBeVisible({ timeout: 1000 })
  }).toPass()
  await expect(page.locator('[data-player-rosters]')).toContainText('Copy of Nurgle 2k')

  // Back to unlisted, so the rest of this test reads the link the way it did before.
  await page.goto('/rosters')
  await chooseLibraryAction(page, 'Copy of Nurgle 2k', 'Edit roster setup')
  const reverting = page.getByRole('dialog', { name: 'Edit roster setup' })
  await reverting.getByRole('combobox', { name: 'Access' }).click()
  await page.getByRole('option', { name: 'Unlisted — anyone with the link' }).click()
  const relisted = page.waitForResponse((response) => response.ok() && Boolean(response.request().postData()?.includes('"unlisted"')))
  await confirmRosterSetup(reverting)
  await relisted

  const firstFrameContext = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1600, height: 900 } })
  const firstFrame = await firstFrameContext.newPage()
  await firstFrame.goto(sharedUrl)
  await expect(firstFrame.locator('[data-unit="Immortals"]')).toBeVisible()
  await expect(firstFrame.locator('[data-unit="Overlord"]')).toBeVisible()
  await expect(firstFrame.getByText('This roster has no units.')).toHaveCount(0)
  await expect(firstFrame.getByLabel('Loading roster units')).toHaveCount(0)
  await firstFrameContext.close()

  const guestContext = await browser.newContext({ viewport: { width: 1600, height: 900 } })
  const guest = await guestContext.newPage()
  await arrangeByRole(guest)
  await guest.goto(sharedUrl)
  await expect(guest.getByLabel('List name')).toHaveValue('Copy of Nurgle 2k')
  await expect(guest.getByLabel('List name')).toHaveAttribute('readonly', '')
  const duplicateHere = guest.getByRole('menuitem', { name: 'Duplicate to this device' })
  await retryUntilVisible(duplicateHere, () => guest.getByRole('button', { name: 'Roster actions' }).click())
  await guest.getByRole('menuitem', { name: 'Share…' }).click()
  const guestShare = guest.getByRole('dialog', { name: /^Share / })
  await expect(guestShare.getByRole('button', { name: /^Export\b/ })).toBeVisible()
  await expect(guestShare.getByRole('button', { name: /^Print/ })).toBeVisible()
  // A reader sees who can open the list but cannot change it.
  await expect(guestShare.getByRole('radio')).toHaveCount(0)
  await screenshot(guest, 'shared-roster-actions.png', { fullPage: true })
  await guest.keyboard.press('Escape')
  await expect(guest.getByLabel('Add units')).toHaveCount(0)
  const guestUnits = guest.locator('[data-slot="roster-units"]')
  await expect(guestUnits.getByText('Characters', { exact: true }).locator('..')).toContainText(/Characters\s*\d+ pts\s*1/)
  await expect(guestUnits.getByText('Battleline', { exact: true }).locator('..')).toContainText(/Battleline\s*\d+ pts\s*1/)
  // A reader can report the unit or save its loadout, never change the list.
  await guest.getByLabel('Unit actions for Immortals').first().click()
  await expect(guest.getByRole('menuitem', { name: 'Something wrong?' })).toBeVisible()
  await expect(guest.getByRole('menuitem', { name: 'Delete unit' })).toHaveCount(0)
  await guest.keyboard.press('Escape')
  const { promise: loadoutHeld, resolve: releaseLoadout } = Promise.withResolvers<void>()
  await guest.route('**/_serverFn/**', async (route) => {
    await loadoutHeld
    await route.continue()
  })
  await guest.getByRole('button', { name: 'Immortals', exact: true }).click()
  const guestLoadout = guest.locator('aside[aria-label="Loadout"]')
  await expect(guestLoadout.getByLabel('Loading loadout')).toBeVisible()
  await expect(guestLoadout.getByText('Select a unit from the roster to see its loadout.')).toHaveCount(0)
  releaseLoadout()
  await expect(guestLoadout.getByRole('heading', { name: '6× Gauss blaster', exact: true })).toBeVisible()
  await guest.unroute('**/_serverFn/**')
  await expect(guest.locator('[data-unit="Immortals"]')).toContainText('6x Gauss blaster')
  await expect(guestLoadout.getByRole('button', { name: 'More Gauss blaster' })).toHaveCount(0)
  await expect(guestLoadout.getByRole('button', { name: /^Select / })).toHaveCount(0)
  await expect(guestLoadout.getByRole('button', { name: 'More models in Immortals' })).toHaveCount(0)
  await expect(guestLoadout.getByText('Implacable Eradication')).toBeVisible()
  await screenshot(guest, 'shared-roster-read-only.png', { fullPage: true })
  await guest.setViewportSize(PHONE)
  await expect(guestLoadout).toBeVisible()
  await expectNoPageOverflow(guest)
  await expectNoHorizontalOverflow(guestLoadout)
  await screenshot(guest, 'shared-roster-read-only-phone.png', { fullPage: true })
  await guestLoadout.getByRole('button', { name: 'Back to roster' }).click()
  await guest.getByRole('button', { name: 'Roster actions' }).click()
  await expect(guest.getByRole('menuitem', { name: 'Duplicate to this device' })).toBeVisible()
  await expectNoPageOverflow(guest)
  await screenshot(guest, 'shared-roster-actions-phone.png', { fullPage: true })
  await guest.keyboard.press('Escape')

  await signUp(guest, uniqueName('Reader'))
  await guest.goto(sharedUrl)
  await chooseRosterAction(guest, 'Duplicate to my rosters')
  await expect.poll(() => guest.url()).not.toBe(sharedUrl)
  await expect(guest).toHaveURL(/\/rosters\/[^/]+$/)
  await expect(guest.getByLabel('List name')).toHaveValue('Copy of Copy of Nurgle 2k')
  await expect(guest.getByLabel('List name')).not.toHaveAttribute('readonly', '')
  await guest.goto('/rosters')
  const duplicated = guest.locator('[data-roster="Copy of Copy of Nurgle 2k"]')
  await expect(duplicated).toBeVisible()
  await expect(duplicated).toContainText('Public')
  await guestContext.close()
})
