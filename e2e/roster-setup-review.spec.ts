import { downloadOfflineAppAtOnce, waitForOfflineApp } from './offline'
import { expect, type Locator, test, type Page } from './test'
import {
  retryUntilVisible,
  savedArmy,
  waitForRosterSave,
  desktopContext,
  pressBattleSize,
  setupReview,
  buildFaction,
  chooseOption,
  confirmSetupReview,
  pressDetachments,
  renameRoster,
} from './account'
import { add, expectNoHorizontalOverflow } from './builder.harness'
import { screenshot } from './screenshots'

async function reviewedArmy(page: Page) {
  const { id, operator } = await savedArmy(page, 'Setup review', { name: 'Reviewed army' })
  await page.goto(`/rosters/${id}`)
  await expect(page.getByLabel('List name')).toHaveValue('Reviewed army')
  const loadout = page.locator('aside[aria-label="Loadout"]')
  const enhancement = loadout.getByRole('button', { name: 'Select Mark of the Nekrosor', exact: true })
  await retryUntilVisible(enhancement, () => page.getByRole('button', { name: 'Skorpekh Lord', exact: true }).click())
  await waitForRosterSave(page, () => enhancement.click())
  await expect(page.locator('[data-unit="Skorpekh Lord"]')).toContainText('Mark of the Nekrosor')
  const back = page.getByRole('button', { name: 'Back to roster', exact: true })
  if (await back.isVisible()) await back.click()
  return { id, operator, source: (await operator.roster(id))! }
}
async function shrink(page: Page) {
  await pressBattleSize(page, /^King of the Colosseum/)
  // That size takes one detachment, so the picker asks which to keep before anything is reviewed.
  const picker = page.getByRole('dialog', { name: 'Detachments', exact: true })
  await expect(picker).toContainText('at most 1 detachment')
  await expect(picker.getByRole('button', { name: 'Done', exact: true })).toBeDisabled()
  await picker.getByRole('button', { name: 'Select Skyshroud Spearhead', pressed: true }).click()
  await picker.getByRole('button', { name: 'Done', exact: true }).click()
  const review = setupReview(page)
  await expect(review.getByLabel('Roster change preview')).toBeVisible()
  return review
}

const phone = { width: 390, height: 900 }

async function expectNoOverlap(first: Locator, second: Locator) {
  await expect(second).toBeVisible()
  const [a, b] = [(await first.boundingBox())!, (await second.boundingBox())!]
  expect(b.y >= a.y + a.height || b.y + b.height <= a.y).toBe(true)
}

test('setup preview cancellation and exact saved result', async ({ page }) => {
  await page.setViewportSize(desktopContext.viewport)
  const { id, operator } = await reviewedArmy(page)
  await page.setViewportSize(phone)
  await page.getByRole('button', { name: 'Back to roster', exact: true }).click()
  await page.getByRole('button', { name: 'Skorpekh Lord', exact: true }).click()
  const loadout = page.locator('aside[aria-label="Loadout"]')
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: 'No enhancement', exact: true }).click())
  await expect(page.locator('[data-unit="Skorpekh Lord"]')).not.toContainText('Mark of the Nekrosor')
  await waitForRosterSave(page, () => loadout.getByRole('button', { name: 'Select Mark of the Nekrosor', exact: true }).click())
  await expect(page.locator('[data-unit="Skorpekh Lord"]')).toContainText('Mark of the Nekrosor')
  await page.getByRole('button', { name: 'Back to roster', exact: true }).click()
  await page.setViewportSize(desktopContext.viewport)
  const source = (await operator.roster(id))!

  let review = await shrink(page)
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    await expect(review).toContainText('Removed: Skyshroud Spearhead')
    await expect(review).toContainText('Removed choices: Mark of the Nekrosor')
    await expect(review).toContainText('Over budget by')
    await expect(review).toContainText('Skorpekh Lord')
    await expectNoHorizontalOverflow(review)
    const attention = review.getByRole('region', { name: 'Needs attention' })
    await expect(attention).toContainText('Over budget by')
    await expect(review.getByRole('region', { name: 'Setup changes' })).not.toContainText('Visibility')
    await expect(review.getByRole('region', { name: 'Detachment changes' }).getByText('Removed: Skyshroud Spearhead')).toHaveCSS(
      'color',
      'rgb(245, 122, 122)',
    )
    await attention.scrollIntoViewIfNeeded()
    await screenshot(review, `setup-review-top-${viewport.width}.png`)
    await review.getByText('Removed choices: Mark of the Nekrosor', { exact: true }).scrollIntoViewIfNeeded()
    await screenshot(review, `setup-review-${viewport.width}.png`)
  }
  await page.setViewportSize(desktopContext.viewport)
  // Back returns to the choice as it stood, and Cancel drops it.
  await review.getByRole('button', { name: 'Back', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Detachments', exact: true })
  await expect(picker.getByRole('button', { name: 'Select Skyshroud Spearhead', pressed: false })).toBeVisible()
  await picker.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(review).toBeVisible()
  await review.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect((await operator.roster(id))!.picks).toBe(source.picks)
  expect((await operator.roster(id))!.limit).toBe(source.limit)
  await page.reload()
  await expect(page.locator('[data-unit="Skorpekh Lord"]')).toContainText('Mark of the Nekrosor')
  review = await shrink(page)
  await waitForRosterSave(page, () => review.getByRole('button', { name: 'Confirm changes' }).click())
  await page.reload()
  const saved = (await operator.roster(id))!
  expect(saved.limit).toBe(600)
  expect(JSON.parse(saved.detachmentId)).toHaveLength(1)
  expect(JSON.parse(saved.picks)).toHaveLength(JSON.parse(source.picks).length)
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    await expect(page.locator('[data-unit="Skorpekh Lord"]')).not.toContainText('Mark of the Nekrosor')
    await screenshot(page, `setup-saved-${viewport.width}.png`)
  }
})

test('a change that costs the list nothing saves at once, and Undo puts it back', async ({ page }) => {
  await page.setViewportSize(desktopContext.viewport)
  const { id, operator, source } = await reviewedArmy(page)
  await waitForRosterSave(page, () => pressBattleSize(page, /^Onslaught/))
  await expect(setupReview(page)).toHaveCount(0)
  expect((await operator.roster(id))!.limit).toBe(3000)
  // The message leaves the bar it is about in reach.
  await expectNoOverlap(page.locator('[data-slot="roster-setup-bar"]'), page.locator('[data-sonner-toast]'))
  await waitForRosterSave(page, () => page.getByRole('button', { name: 'Undo the setup change', exact: true }).click())
  const undone = (await operator.roster(id))!
  expect({ limit: undone.limit, detachmentId: undone.detachmentId, picks: undone.picks }).toEqual({
    limit: source.limit,
    detachmentId: source.detachmentId,
    picks: source.picks,
  })
})

test('a review refuses a roster changed elsewhere since, and keeps that change', async ({ page, context }) => {
  await page.setViewportSize(desktopContext.viewport)
  const { id, operator, source } = await reviewedArmy(page)
  await pressDetachments(page, 'Skyshroud Spearhead')
  const review = setupReview(page)
  await expect(review).toContainText('Removed choices: Mark of the Nekrosor')
  const second = await context.newPage()
  await second.goto(`/rosters/${id}`)
  await renameRoster(second, 'Concurrent edit')
  await review.getByRole('button', { name: 'Confirm changes' }).click()
  await expect(review.getByRole('alert')).toContainText('changed after your review')
  const kept = (await operator.roster(id))!
  expect({ name: kept.name, detachmentId: kept.detachmentId }).toEqual({ name: 'Concurrent edit', detachmentId: source.detachmentId })
})

test('a new roster takes its battle size before its detachments, and changing its faction later removes its units', async ({ page }) => {
  await page.setViewportSize(desktopContext.viewport)
  await page.goto('/rosters/new')
  await buildFaction(page, 'Necrons')
  await pressBattleSize(page, /^Incursion/)
  await expect(page.getByRole('button', { name: 'Battle size: Incursion', exact: true })).toBeVisible()
  await pressDetachments(page, 'Cryptek Conclave')
  await add(page, 'Immortals')
  await chooseOption(page, 'Faction', 'Orks')
  await expect(page.getByRole('dialog', { name: 'Detachments', exact: true })).toContainText('removes 1 unit from this list')
  await pressDetachments(page, 'War Horde')
  await confirmSetupReview(page)
  await expect(page.getByRole('combobox', { name: 'Faction' })).toContainText('Orks')
  await expect(page.locator('[data-unit]')).toHaveCount(0)
})

test('reviewed setup survives an offline reload and reconnects with the same selected units', async ({ page, context }) => {
  await downloadOfflineAppAtOnce(page)
  test.setTimeout(240_000)
  const { id, operator, source } = await reviewedArmy(page)
  await waitForOfflineApp(page)
  await context.setOffline(true)
  const review = await shrink(page)
  await review.getByRole('button', { name: 'Confirm changes' }).click()
  await expect(review).toBeHidden()
  await expect(page.locator('[data-unit="Skorpekh Lord"]')).not.toContainText('Mark of the Nekrosor')
  expect((await operator.roster(id))!.limit).toBe(source.limit)
  await page.reload()
  await expect(page.locator('[data-unit="Skorpekh Lord"]')).not.toContainText('Mark of the Nekrosor')
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(async () => (await operator.roster(id))!.limit, { timeout: 30_000 }).toBe(600)
  const saved = (await operator.roster(id))!
  expect(JSON.parse(saved.picks)).toHaveLength(JSON.parse(source.picks).length)
  await page.reload()
  await expect(page.locator('[data-unit="Skorpekh Lord"]')).not.toContainText('Mark of the Nekrosor')
})
