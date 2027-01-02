import type { Page, Route } from '@playwright/test'
import { expect, test } from './test'
import { recordEvents } from './telemetry.harness'
import { add, arrangeByRole, expectNoHorizontalOverflow } from './builder.harness'
import {
  chooseRosterAction,
  createRosterVariant,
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
  recordSaves,
  chooseLibraryAction,
  tagLibraryRoster,
  openLibraryShare,
  PHONE,
  startRoster,
  spelled,
  openArmy,
  serverDrawnPage,
  pressDetachments,
  chooseArmy,
} from './account'
import { productOperator, productSql, userIdFor, lastPathSegment } from './storage'
import { screenshot } from './screenshots'

const STALE_RESTORE =
  'This roster changed since its versions were read. Nothing was restored: read its versions again, then restore the one you want.'
const RESTORED_SINCE = 'This roster was restored to an earlier version after this edit began.'

test('the server sends the roster library’s rows, and a move to it reserves them while they load', async ({ browser, page: savedPage }) => {
  await signUp(savedPage, 'Loading')
  const rosterName = await seededRoster(savedPage, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Loading roster' })

  const firstFrame = await serverDrawnPage(browser, savedPage)
  await firstFrame.goto('/rosters')
  const firstFrameRubric = firstFrame.locator('[data-roster-library] .rubric')
  await expect(firstFrameRubric.getByText('Rosters', { exact: true })).toBeVisible()
  await expect(firstFrameRubric.locator('.readout').first()).toHaveText('1')
  const sentRow = firstFrame.locator(`[data-roster="${rosterName}"]`)
  await expect(sentRow).toContainText('Necrons · Awakened Dynasty')
  await expect(sentRow).toContainText('Take and Hold')
  await expect(sentRow).toContainText(/\d+\/\d{4}/)
  await expect(firstFrame.getByRole('link', { name: 'New roster', exact: true })).toBeVisible()
  await expect(firstFrame.getByLabel('Loading roster creation options')).toHaveCount(0)
  await screenshot(firstFrame, 'roster-library-no-js.png', { fullPage: true })
  await firstFrame.setViewportSize(PHONE)
  await expectNoPageOverflow(firstFrame)
  await screenshot(firstFrame, 'roster-library-no-js-phone.png', { fullPage: true })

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
    const libraryRubric = page.locator('[data-roster-library] .rubric')
    await expect(libraryRubric.getByText('Rosters', { exact: true })).toBeVisible()
    await expect(libraryRubric.getByLabel('Loading roster count')).toBeVisible()
    await expect(page.getByRole('link', { name: 'New roster', exact: true })).toBeVisible()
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

test('the roster library counts every saved list and shows more rows as the player scrolls', async ({ page }) => {
  const { email } = await signUp(page, 'Paged library')
  await page.goto('/rosters')
  const count = page.locator('[data-roster-library] .rubric .readout').first()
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
  await page.locator('[data-roster]').last().scrollIntoViewIfNeeded()
  await expect(page.locator('[data-roster]')).toHaveCount(21)
  await expect(
    page
      .locator('[data-roster]')
      .last()
      .getByText(/^\d+\/2000$/),
  ).toBeVisible()
  await expect(page.getByText('More rosters to show')).toHaveCount(0)
  // The oldest list, rendered last, sorts first: a sort orders every list, not just the rows on screen.
  await page.getByRole('button', { name: 'Sort: Recently updated' }).click()
  await page.getByRole('menuitemradio', { name: 'A to Z' }).click()
  await expect(page.locator('[data-roster]').first()).toContainText('First roster')
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await screenshot(page, 'roster-library-paged-phone.png')
})

test('opening an unchanged list saves nothing, and an edit still saves', async ({ page }) => {
  await signUp(page, 'Unchanged')
  // Creating the list and naming it are both saves; `createRoster` waits for the name's.
  const rosterName = await createRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Unchanged roster' })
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
  await startRoster(page, { disposition: 'Take and Hold' })
  const name = page.getByLabel('List name')
  await expect(name).toHaveValue('')
  await expect(name).toHaveAttribute('placeholder', 'AD 2K')

  await waitForRosterSave(page, () => add(page, 'Immortals'))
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
  await expect(name).toHaveAttribute('placeholder', spelled("AD 2K - C'tan", { exact: true }))
  await screenshot(page, 'automatic-roster-reloaded.png')
})

/** Two saved lists in a new account, on the library page. */
async function twoLists(page: Page, name: string) {
  const account = await signUp(page, name)
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Dynasty 2k' })
  const dynasty = lastPathSegment(page.url())
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Another list' })
  await page.goto('/rosters')
  return { account, dynasty }
}

const tagsOf = (page: Page, roster: string) => page.locator(`[data-roster="${roster}"] [data-slot="roster-tags"]`)

test('the tag picker makes a tag on Enter, reuses the spelling in use whatever the case and refuses Untagged', async ({ page }) => {
  await twoLists(page, 'Tag spelling')
  await tagLibraryRoster(page, 'Dynasty 2k', ['GT', 'Casual'])
  await tagLibraryRoster(page, 'Another list', ['casual'])
  await expect(tagsOf(page, 'Dynasty 2k')).toHaveText(/^\s*Tags:\s*GT\s*Casual\s*$/)
  await expect(tagsOf(page, 'Another list')).toHaveText(/^\s*Tags:\s*Casual\s*$/)
  // Untagged names the lists with no tag, so it can never be one.
  await chooseLibraryAction(page, 'Another list', 'Tags…')
  await page.keyboard.type('untagged')
  await expect(page.getByText('Untagged is kept for rosters with no tags.')).toBeVisible()
  await expect(page.getByRole('option', { name: /^Create/ })).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(tagsOf(page, 'Another list')).toHaveText(/^\s*Tags:\s*Casual\s*$/)
})

test('the tag strip makes a tag on the lists picked, then opens it, the untagged lists or every list', async ({ page }) => {
  await twoLists(page, 'Tag strip')
  const strip = page.getByRole('navigation', { name: 'Tags' })
  await strip.getByRole('button', { name: 'New tag' }).click()
  const dialog = page.getByRole('dialog', { name: 'New tag' })
  await dialog.getByLabel('Tag name').fill('GT')
  await dialog.getByRole('button', { name: /Dynasty 2k/ }).click()
  await dialog.getByRole('button', { name: 'Tag 1 roster' }).click()
  await expect(strip.getByRole('link', { name: 'GT, 1 roster' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('[data-roster="Dynasty 2k"]')).toBeVisible()
  await expect(page.locator('[data-roster="Another list"]')).toHaveCount(0)
  await strip.getByRole('link', { name: 'Untagged, 1 roster' }).click()
  await expect(page.locator('[data-roster="Another list"]')).toBeVisible()
  await expect(page.locator('[data-roster="Dynasty 2k"]')).toHaveCount(0)
  await strip.getByRole('link', { name: 'All, 2 rosters' }).click()
  await expect(page.locator('[data-roster="Dynasty 2k"]')).toBeVisible()
  await expect(page.locator('[data-roster="Another list"]')).toBeVisible()
  // Each chip counts beside the filters, and one that would open none can't be opened; All always can.
  await page.goto('/rosters?limit=1000')
  await expect(strip.getByRole('link', { name: 'All, 0 rosters' })).toBeVisible()
  await expect(strip.getByRole('button', { name: 'GT, 0 rosters' })).toHaveAttribute('aria-disabled', 'true')
})

test('renaming a tag to another tag’s name asks first, then merges them for every browser', async ({ browser, page }) => {
  await twoLists(page, 'Tag merge')
  await tagLibraryRoster(page, 'Dynasty 2k', ['GT', 'Casual'])
  await page.getByRole('navigation', { name: 'Tags' }).getByRole('button', { name: 'Manage tags' }).click()
  const manage = page.getByRole('dialog', { name: 'Manage tags' })
  await manage.getByRole('button', { name: 'Rename GT' }).click()
  await manage.getByLabel('New name for GT').fill('casual')
  await expect(manage.getByText('Saving merges it into Casual.')).toBeVisible()
  await manage.getByLabel('New name for GT').press('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Merge' }).click()
  await manage.getByRole('button', { name: 'Done' }).click()
  await expect(tagsOf(page, 'Dynasty 2k')).toHaveText(/^\s*Tags:\s*Casual\s*$/)
  // Another browser, with none of this one's queued saves, sees the merge once the server holds it.
  const { cookies } = await page.context().storageState()
  const other = await (await browser.newContext({ storageState: { cookies, origins: [] } })).newPage()
  await expect(async () => {
    await other.goto('/rosters')
    await expect(tagsOf(other, 'Dynasty 2k')).toHaveText(/^\s*Tags:\s*Casual\s*$/, { timeout: 5_000 })
  }).toPass()
  await other.goto('/rosters?tag=gt')
  // The loaded library, not its skeleton, so the absence is the filter's answer.
  await expect(other.getByText('No rosters match these filters')).toBeVisible()
  await expect(other.locator('[data-roster="Dynasty 2k"]')).toHaveCount(0)
})

test('on the narrowest phone, a selection takes tags through Actions and the picker stays on the screen', async ({ page }) => {
  await twoLists(page, 'Tag phone')
  await page.setViewportSize({ width: 320, height: 720 })
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Select Another list' }).check()
  await page.getByRole('toolbar', { name: 'Selected rosters' }).getByRole('button', { name: 'Actions' }).click()
  await page.getByRole('menuitem', { name: 'Tags…', exact: true }).click()
  const search = page.getByLabel('Find or create a tag')
  await expect(search).toBeFocused()
  const picker = await page.getByRole('dialog', { name: 'Tags', exact: true }).boundingBox()
  expect(picker!.x).toBeGreaterThanOrEqual(0)
  expect(picker!.x + picker!.width).toBeLessThanOrEqual(320)
  const longName = 'December Championship Preparation Rnd A'
  await page.keyboard.type(longName)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(tagsOf(page, 'Another list')).toHaveText(new RegExp(longName))
})

test('folders saved before tags open as tags and stay as they were saved', async ({ page }) => {
  const { account, dynasty } = await twoLists(page, 'Old folders')
  // A document as the folder app saved it: Dynasty 2k in GT, inside Events.
  const folders = {
    folders: [
      { id: 'old-events', name: 'Events', parentId: null },
      { id: 'old-gt', name: 'GT', parentId: 'old-events' },
    ],
    filed: { [dynasty]: 'old-gt' },
  }
  const userId = await userIdFor(account.email)
  const saved = JSON.stringify(folders)
  await productSql`INSERT INTO roster_folders (user_id, folders, at) VALUES (${userId}, ${saved}, ${Date.now()})`

  // A link to an old folder opens the library, which shows the folders as tags.
  await page.goto('/rosters?folder=old-events')
  await expect(tagsOf(page, 'Dynasty 2k')).toHaveText(/^\s*Tags:\s*GT\s*Events\s*$/)
  await expect(page.locator('[data-roster="Another list"]')).toBeVisible()
  await page.goto('/rosters?unfiled=true')
  await expect(page.locator('[data-roster="Another list"]')).toBeVisible()
  await expect(page.locator('[data-roster="Dynasty 2k"]')).toHaveCount(0)

  // A tag change saves the tags apart, leaving the folders as the folder app left them for a version that still reads them.
  await page.goto('/rosters')
  await tagLibraryRoster(page, 'Another list', ['Painting'])
  await page.reload()
  await expect(tagsOf(page, 'Another list')).toHaveText(/^\s*Tags:\s*Painting\s*$/)
  await expect(tagsOf(page, 'Dynasty 2k')).toHaveText(/^\s*Tags:\s*GT\s*Events\s*$/)
  const [stored] = await productSql<{ folders: string }>`SELECT folders FROM roster_folders WHERE user_id = ${userId}`
  expect(stored.folders).toBe(saved)
})

test('a roster’s history restores an earlier version in place and makes another its own roster', async ({ page }) => {
  await signUp(page, 'Version history')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Dynasty 2k' })
  await waitForRosterSave(page, () => add(page, 'Immortals'))
  const rosterUrl = page.url()
  const history = page.getByRole('button', { name: 'History', exact: true })
  const pane = page.getByRole('navigation', { name: 'Version history' })
  await history.click()
  await expect(pane.getByRole('button', { name: /^Current version/ })).toBeVisible()
  await expect(pane).toContainText("Only you can see this list's history.")
  // Naming the version ends its session, so the next edit starts another.
  await pane.getByRole('button', { name: 'More for Current version' }).click()
  await page.getByRole('menuitem', { name: 'Name this version' }).click()
  await pane.getByRole('textbox', { name: 'Version name' }).fill('Immortals only')
  await pane.getByRole('textbox', { name: 'Version name' }).press('Enter')
  await expect(pane.getByRole('button', { name: /^Immortals only/ })).toBeVisible()
  await waitForRosterSave(page, () => add(page, 'Lychguard'))
  const named = pane.getByRole('button', { name: /^Immortals only/ })
  await expect(pane.getByRole('button', { name: /^Current version/ })).toContainText('Lychguard')

  const viewer = await page.context().newPage()
  await viewer.goto(rosterUrl)
  await expect(viewer.locator('[data-unit="Lychguard"]')).toBeVisible()

  await named.click()
  const strip = page.locator('[data-version-strip]')
  await expect(strip).toContainText('Changes since Immortals only')
  await expect(page.locator('[data-unit-mark]').filter({ hasText: 'Lychguard' }).getByText('Added', { exact: true })).toBeVisible()
  await screenshot(page, 'roster-version-history.png')
  await strip.getByRole('button', { name: 'Restore this version' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Restore this version?' })
  await expect(confirm).toContainText('The list as it is now stays in its history, so you can come back to it.')
  await confirm.getByRole('button', { name: 'Restore this version' }).click()
  await expect(strip).toBeHidden()
  await expect(page.locator('[data-unit="Lychguard"]')).toHaveCount(0)
  await expect(page.locator('[data-unit="Immortals"]')).toBeVisible()
  // Another device showing the list follows the restore.
  await expect(viewer.locator('[data-unit="Lychguard"]')).toHaveCount(0)
  await viewer.close()
  // The list as it was before the restore stays in its history.
  await history.click()
  await expect(pane.getByRole('button')).toContainText([/^Current version/])
  await expect(pane.getByRole('button', { name: /Lychguard/ }).first()).toBeVisible()

  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await screenshot(page, 'roster-version-history-phone.png')
  await pane.getByRole('button', { name: /^Immortals only/ }).click()
  // A phone shows the roster beneath the strip, which brings the versions back.
  await expect(pane).toBeHidden()
  await expect(strip.getByRole('button', { name: 'Show versions' })).toBeVisible()
  await expectNoPageOverflow(page)
  await screenshot(page, 'roster-version-strip-phone.png')
  await strip.getByRole('button', { name: 'Make its own roster' }).click()
  await expect(page.getByText("You're editing the new roster. The list it came from is unchanged.")).toBeVisible()
  await expect(page.getByLabel('List name')).toHaveValue('Copy of Dynasty 2k')
  expect(page.url()).not.toBe(rosterUrl)
  await expect(page.locator('[data-unit="Immortals"]')).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 900 })

  // The library lists each roster on its own, the copy included.
  await page.goto('/rosters')
  await expect
    .poll(() => page.locator('[data-roster]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-roster'))))
    .toEqual(['Copy of Dynasty 2k', 'Dynasty 2k'])
  await screenshot(page, 'roster-library-lists.png', { fullPage: true })
})

test('a roster’s history refuses a restore over a change made since, and a tab still showing the list before a restore never undoes it', async ({
  page,
}) => {
  await signUp(page, 'Version recovery')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Dynasty 2k' })
  await waitForRosterSave(page, () => add(page, 'Immortals'))
  const rosterUrl = page.url()
  const id = lastPathSegment(rosterUrl)
  const operator = await productOperator()
  const history = page.getByRole('button', { name: 'History', exact: true })
  const pane = page.getByRole('navigation', { name: 'Version history' })
  const strip = page.locator('[data-version-strip]')
  const confirm = page.getByRole('alertdialog', { name: 'Restore this version?' })
  await history.click()
  await pane.getByRole('button', { name: 'More for Current version' }).click()
  await page.getByRole('menuitem', { name: 'Name this version' }).click()
  await pane.getByRole('textbox', { name: 'Version name' }).fill('Immortals only')
  await pane.getByRole('textbox', { name: 'Version name' }).press('Enter')
  await expect(pane.getByRole('button', { name: /^Immortals only/ })).toBeVisible()
  await waitForRosterSave(page, () => add(page, 'Lychguard'))
  await expect(pane.getByRole('button', { name: /^Current version/ })).toContainText('Lychguard')

  // The list changes elsewhere while the player confirms, so nothing is restored over it.
  await pane.getByRole('button', { name: /^Immortals only/ }).click()
  await strip.getByRole('button', { name: 'Restore this version' }).click()
  await expect(confirm).toBeVisible()
  const read = (await operator.roster(id))!
  await operator.saveRoster({ ...read, name: 'Renamed elsewhere', automaticName: false, now: Date.now() + 1 })
  await confirm.getByRole('button', { name: 'Restore this version' }).click()
  await expect(page.getByText(STALE_RESTORE)).toBeVisible()
  expect((await operator.roster(id))?.name).toBe('Renamed elsewhere')

  // A second tab on this device shows the list, then stops hearing from the service, so it never takes the restore in.
  const stale = await page.context().newPage()
  await stale.goto(rosterUrl)
  await expect(stale.getByLabel('List name')).toHaveValue('Renamed elsewhere')
  await expect(stale.locator('[data-unit="Lychguard"]')).toBeVisible()
  const { promise: held, resolve: release } = Promise.withResolvers<void>()
  await stale.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'GET') await held
    await route.continue()
  })
  try {
    await page.reload()
    await history.click()
    await pane.getByRole('button', { name: /^Immortals only/ }).click()
    await strip.getByRole('button', { name: 'Restore this version' }).click()
    await confirm.getByRole('button', { name: 'Restore this version' }).click()
    await expect(strip).toBeHidden()
    await expect(page.locator('[data-unit="Lychguard"]')).toHaveCount(0)
    const restored = (await operator.roster(id))!

    // Online with nothing queued, the tab shows the service's answer, which it cannot refresh, so it still shows the list
    // from before the restore; only the version it read shows the service that its edit began before the restore.
    await expect(stale.locator('[data-unit="Lychguard"]')).toBeVisible()
    await stale.getByLabel('List name').fill('Stale tab edit')
    await expect(stale.getByText('Review saved changes', { exact: true })).toBeVisible({ timeout: 30_000 })
    await stale.getByRole('button', { name: 'Details', exact: true }).click()
    await expect(stale.getByRole('dialog', { name: 'Saved changes', exact: true })).toContainText(RESTORED_SINCE)
    const kept = (await operator.roster(id))!
    expect([kept.name, kept.picks]).toEqual([restored.name, restored.picks])
  } finally {
    release()
    await stale.close()
  }
})

test('a roster variant is numbered and grouped under its base without renaming', async ({ browser, page }) => {
  await signUp(page, 'Variant roster')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Dynasty 2k' })
  await waitForRosterSave(page, () => add(page, 'Immortals'))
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
  const events = await recordEvents(page)
  await compareChanges.click()
  await expect(strip).toBeVisible()
  await expect
    .poll(() => events.find(({ name }) => name === 'roster_variant_comparison_started')?.properties)
    .toEqual({ other_variants: 1 })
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
  // A list that already has variants makes the next from their own menu.
  const createVariant = page.getByRole('menuitem', { name: 'Create variant', exact: true })
  await retryUntilVisible(createVariant, () => page.getByRole('button', { name: 'Variants (2)' }).click())
  await createVariant.click()
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 3')
  await expect(page.locator('[data-unit="Immortals"]')).toBeVisible()
  await waitForRosterSave(page, () => pressDetachments(page, 'Awakened Dynasty', 'Cursed Legion', 'Skyshroud Spearhead'))

  const firstFrame = await serverDrawnPage(browser, page)
  await firstFrame.goto(page.url())
  await expect(firstFrame.getByRole('button', { name: 'Variants (3)' })).toBeVisible()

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
  await expect(page.getByRole('button', { name: 'Variants', exact: true })).toBeVisible()
  // A variant's place in its group costs the header no extra line.
  expect((await header.boundingBox())!.height).toBe(variantHeight)
})

test('Back from a variant opened in the Variants menu returns straight to the roster', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await signUp(page, 'Variant back')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Dynasty 2k' })
  await page.goto('/rosters')
  await chooseLibraryAction(page, 'Dynasty 2k', 'Create variant')
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 2')
  const variant = page.url()
  const base = page.getByRole('menuitem', { name: /^Base/ })
  await retryUntilVisible(base, () => page.getByRole('button', { name: 'Variants (2)' }).click())
  const entries = await page.evaluate(() => history.length)
  await base.click()
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k')
  // The page took the menu's own entry, so none is left between the two rosters.
  expect(await page.evaluate(() => history.length)).toBe(entries)
  await page.goBack()
  await expect(page).toHaveURL(variant)
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 2')
  await expect(base).toBeHidden()
})

test('a battle’s roster chooser tells a variant apart from its base', async ({ page }) => {
  await signUp(page, 'Variant chooser')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Dynasty 2k' })
  await waitForRosterSave(page, () => add(page, 'Immortals'))
  await createRosterVariant(page)
  await expect(page.getByLabel('List name')).toHaveValue('Dynasty 2k · 2')
  await waitForRosterSave(page, async () => {
    const picker = page.getByLabel('Add a unit')
    if (!(await picker.isVisible())) await page.getByRole('button', { name: 'Add units', exact: true }).click()
    await picker.fill('Lychguard')
    await page.getByRole('button', { name: 'Add Lychguard', exact: true }).first().click()
  })

  await createBattle(page, { practice: true })
  await chooseArmy(page).click()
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
  await (await openArmy(page)).getByRole('button', { name: /^Change army for / }).click()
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
  await viewer.getByRole('button', { name: 'Read', exact: true }).click()

  await renameRoster(page, 'Updated live roster')
  await expect(viewer.getByLabel('List name')).toHaveValue('Updated live roster')

  await viewer.getByRole('button', { name: 'Edit', exact: true }).click()
  await waitForRosterSave(page, () => add(page, 'Immortals'))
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

  await waitForRosterSave(page, () => add(page, 'Immortals'))

  await expect(row.getByText(/^[1-9]\d*\/2000$/)).toBeVisible()
  await viewer.close()
})

test('a roster saved on the root ID of a current book opens its builder from the first frame', async ({ browser, page }) => {
  await signUp(page, 'Root book')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Root book roster' })
  const id = lastPathSegment(page.url())
  const [stored] = await productSql<{ catalogue_id: string }>`SELECT catalogue_id FROM rosters WHERE id = ${id}`
  await productSql`UPDATE rosters SET catalogue_id = ${stored.catalogue_id.split('~').at(-1)!} WHERE id = ${id}`

  const firstFrame = await serverDrawnPage(browser, page)
  await firstFrame.goto(`/rosters/${id}`)
  await expect(firstFrame.getByLabel('List name')).toHaveValue('Root book roster')
  await expect(firstFrame.getByText('Army book replaced')).toHaveCount(0)

  await page.reload()
  await expect(page.getByLabel('List name')).toHaveValue('Root book roster')
  await expect(page.getByText('Army book replaced')).toHaveCount(0)
})

test('a failed tag read is shown as an error, then Try again restores the library', async ({ page }) => {
  // No idle prefetch, so the library page makes the only tag read and no saved copy covers its failure.
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 0
  })
  await signUp(page, 'Tag failure')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Kept list' })
  await page.goto('/leaderboard')
  // Built server functions are named by hash, so the tag read is picked out by its answer.
  const failFolders = async (route: Route) => {
    const response = await route.fetch()
    const body = await response.text()
    if (body.includes('tagged')) await route.abort('failed')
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
  await expect(total).toHaveText('210/2000')
  const priced = await total.innerText()

  // The name is offered, not demanded; this one is overridden on purpose.
  await renameRoster(page, 'Nurgle 2k')

  await page.getByRole('link', { name: 'Rosters' }).click()
  // The library prices every list in one answer, so each row asks for nothing of its own.
  await expect(page.locator('[data-roster="Nurgle 2k"]')).toContainText('210/2000')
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
  await expect(page.getByText('Leading')).toBeVisible()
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

  await page.goto('/rosters')
  await chooseLibraryAction(page, 'Nurgle 2k', 'Duplicate')
  await page.getByRole('link', { name: /Copy of Nurgle 2k/ }).click()
  await expect(page.getByLabel('List name')).toHaveValue('Copy of Nurgle 2k')
  await page.locator('[data-unit="Immortals"]').getByRole('button', { name: 'Immortals', exact: true }).click()
  await expect(page.getByLabel('Immortals models')).toHaveText('6')
  await page.goto('/rosters')
  const href = await page.getByRole('link', { name: /Copy of Nurgle 2k/ }).getAttribute('href')
  const sharedUrl = new URL(href!, page.url()).href

  await context.addInitScript(() => {
    window.print = () => document.documentElement.setAttribute('data-print-called', 'true')
  })
  const print = page.waitForEvent('popup')
  await (await openLibraryShare(page, 'Copy of Nurgle 2k')).getByRole('button', { name: /^Print/ }).click()
  const printedRoster = await print
  await expect(printedRoster.locator('html')).toHaveAttribute('data-print-called', 'true')
  await printedRoster.close()

  const setup = await openLibraryShare(page, 'Copy of Nurgle 2k')
  const promoted = page.waitForResponse((response) => response.ok() && Boolean(response.request().postData()?.includes('"unlisted"')))
  await setup.getByText('Unlisted', { exact: true }).click()
  await promoted
  await expect(setup.getByRole('radio', { name: /^Unlisted/ })).toBeChecked()
  await page.keyboard.press('Escape')

  // Public reads exactly as unlisted does. What it adds is being listed on the
  // owner's profile, which is the only place the two values look different.
  const publishing = await openLibraryShare(page, 'Copy of Nurgle 2k')
  const published = page.waitForResponse((response) => response.ok() && Boolean(response.request().postData()?.includes('"public"')))
  await publishing.getByText('Public', { exact: true }).click()
  await published
  await expect(publishing.getByRole('radio', { name: /^Public/ })).toBeChecked()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Account menu for Alice' }).click()
  await page.getByRole('menuitem', { name: 'My profile' }).click()
  const rostersTab = page.getByRole('tab', { name: /rosters/i })
  await expect(async () => {
    await rostersTab.click()
    await expect(page.locator('[data-player-rosters]')).toBeVisible({ timeout: 1000 })
  }).toPass()
  await expect(page.locator('[data-player-rosters]')).toContainText('Copy of Nurgle 2k')

  const firstFrame = await (await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1600, height: 900 } })).newPage()
  await firstFrame.goto(sharedUrl)
  await expect(firstFrame.locator('[data-unit="Immortals"]')).toBeVisible()
  await expect(firstFrame.locator('[data-unit="Overlord"]')).toBeVisible()
  await expect(firstFrame.getByText('This roster has no units.')).toHaveCount(0)
  await expect(firstFrame.getByLabel('Loading roster units')).toHaveCount(0)

  const guest = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage()
  await arrangeByRole(guest)
  await guest.goto(sharedUrl)
  await expect(guest.getByLabel('List name')).toHaveValue('Copy of Nurgle 2k')
  await expect(guest.getByLabel('List name')).toHaveAttribute('readonly', '')
  const duplicateHere = guest.getByRole('menuitem', { name: 'Duplicate to this device' })
  await retryUntilVisible(duplicateHere, () => guest.getByRole('button', { name: 'Roster actions' }).click())
  await guest.getByRole('menuitem', { name: 'Share…' }).click()
  const guestShare = guest.getByRole('dialog', { name: /^Share / })
  await expect(guestShare.getByRole('button', { name: /^Export as text/ })).toBeVisible()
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
})
