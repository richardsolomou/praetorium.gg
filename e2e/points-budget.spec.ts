import { expect, test, type Page } from './test'
import {
  armyPlace,
  savedArmy,
  setupRow,
  sideCard,
  waitForRosterSave,
  practiceBattle,
  desktopContext,
  openSetupPart,
  setupReview,
} from './account'
import { expectNoHorizontalOverflow } from './builder.harness'
import { screenshot } from './screenshots'

async function openArmy(page: Page, name: string) {
  const army = await savedArmy(page, 'Points budget', { name })
  await page.goto(`/rosters/${army.id}`)
  await expect(page.getByLabel('List name')).toHaveValue(name)
  return army
}

async function setBudget(page: Page, budget: string) {
  const setup = await openSetupPart(page, 'Battle size')
  await setup.getByLabel('Points limit').fill(budget)
  await setup.getByRole('button', { name: 'Set limit', exact: true }).click()
}

const phone = { width: 390, height: 900 }

/** Runs the checks at desktop and then phone width, and leaves the page at desktop. */
async function atEachWidth(page: Page, check: (width: number) => Promise<void>) {
  for (const viewport of [desktopContext.viewport, phone]) {
    await page.setViewportSize(viewport)
    await check(viewport.width)
  }
  await page.setViewportSize(desktopContext.viewport)
}

test('a custom points budget is validated, enforced, saved and fielded', async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize(desktopContext.viewport)
  const name = 'Budget army'
  const { id, operator } = await openArmy(page, name)
  const points = page.locator('[data-stat="points"]')
  await expect(points).toContainText('/2000')

  await atEachWidth(page, async (width) => {
    // A phone holds the picker in a sheet, so each width opens its own.
    const setup = await openSetupPart(page, 'Battle size')
    // The size's own points show as the box's placeholder, so an empty box plays the full size.
    const budget = setup.getByLabel('Points limit')
    const set = setup.getByRole('button', { name: 'Set limit', exact: true })
    await expect(budget).toHaveValue('')
    await expect(budget).toHaveAttribute('placeholder', '2000')
    for (const [typed, problem] of [
      ['abc', 'Enter a whole number of points.'],
      ['499', 'Choose between 500 and 10,000 points.'],
    ]) {
      await budget.fill(typed)
      await expect(setup.getByRole('alert').filter({ hasText: problem })).toBeVisible()
      await expect(set).toBeDisabled()
    }
    await budget.fill('1000')
    await expect(setup.getByRole('alert')).toHaveCount(0)
    await expect(set).toBeEnabled()
    await screenshot(setup, `budget-setup-${width}.png`)
    await page.keyboard.press('Escape')
    await expect(setup).toBeHidden()
  })

  await setBudget(page, '1000')
  const review = setupReview(page)
  await expect(review.getByLabel('Roster change preview')).toBeVisible()
  await atEachWidth(page, async (width) => {
    await expect(review.getByRole('region', { name: 'Setup changes' })).not.toContainText('Battle size')
    await expect(review).toContainText('2000 → 1000')
    await expect(review).toContainText('Over budget by')
    await expect(review).not.toContainText('Removed:')
    await expect(review).not.toContainText('may cost at most')
    await expectNoHorizontalOverflow(review)
    await screenshot(review, `budget-review-${width}.png`)
  })
  await waitForRosterSave(page, () => review.getByRole('button', { name: 'Confirm changes' }).click())
  await atEachWidth(page, async (width) => {
    await expect(points).toContainText('/1000')
    await expect(page.getByText('Over the points limit', { exact: true })).toBeAttached()
    await expect(page.locator('[data-slot="roster-meta"]')).toContainText('Strike Force · 1,000-point budget')
    await screenshot(page, `budget-over-${width}.png`)
  })

  await page.reload()
  await atEachWidth(page, async () => {
    await expect(points).toContainText('/1000')
  })
  expect(await operator.roster(id)).toMatchObject({ limit: 2000, pointsBudget: 1000 })

  // A client built before custom budgets saves without one and keeps the stored budget.
  const { pointsBudget: _unstated, ...stale } = (await operator.roster(id))!
  await operator.saveRoster({ ...stale, name: `${name} renamed`, automaticName: false, now: Date.now() })
  expect(await operator.roster(id)).toMatchObject({ name: `${name} renamed`, pointsBudget: 1000 })
  await page.reload()
  await expect(page.getByLabel('List name')).toHaveValue(`${name} renamed`)
  // A larger limit costs the list nothing, so it saves without a review.
  await waitForRosterSave(page, () => setBudget(page, '2500'))
  await atEachWidth(page, async () => {
    await expect(points).toContainText('/2500')
    await expect(page.getByText('Within the points limit', { exact: true })).toBeAttached()
  })

  await page.goto('/rosters')
  await atEachWidth(page, async (width) => {
    await expect(page.locator(`[data-roster="${name} renamed"]`)).toContainText('Strike Force · 2,500-point budget')
    await screenshot(page, `budget-library-${width}.png`)
  })

  await practiceBattle(page, `${name} renamed`)
  const armies = page.locator('main')
  await atEachWidth(page, async (width) => {
    // A phone's list names the army, and what it costs is behind its press.
    if (width >= 1024) await expect(sideCard(page, 0).getByText(/^[\d,]+ of 2,500 pts · /)).toBeVisible()
    else await expect(armyPlace(page, 0)).toContainText(`${name} renamed`)
    await expect(setupRow(page, 'missions')).toBeVisible()
    await expectNoHorizontalOverflow(armies)
    await screenshot(armies, `budget-battle-${width}.png`)
  })
})
