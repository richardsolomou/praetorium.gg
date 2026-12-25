import { expect, type Page, test } from './test'
import {
  chooseRosterAction,
  discoverableRoster,
  retryUntilVisible,
  signUp,
  uniqueName,
  renameRoster,
  setRosterAccess,
  addUnit,
  PHONE,
} from './account'
import { annotateUnit, expectNoHorizontalOverflow, shot, closePicker } from './builder.harness'
import { productOperator, userIdFor, lastPathSegment } from './storage'
import { screenshot } from './screenshots'

const UNIT = 'Immortals'
const NOTE = 'Discovery note stays with the owner'
const SPACE_MARINES_DISCOVER = '/rosters?view=discover&faction=mfm-1-7~e0af-67df-9d63-8fb7'

async function addNotedUnit(page: Page) {
  await addUnit(page, UNIT)
  await closePicker(page)
  await page.locator(`[data-unit="${UNIT}"]`).getByRole('button', { name: UNIT, exact: true }).click()
  await annotateUnit(page, 'Note', NOTE)
  const back = page.getByRole('button', { name: 'Back to roster' })
  if (await back.isVisible()) await back.click()
}

async function filterTo(page: Page, choices: { faction: string; detachment: string }) {
  await expect(page.getByRole('heading', { name: 'Recent activity' })).toBeVisible()
  for (const [filter, label, option] of [
    ['faction', 'Faction', choices.faction],
    ['detachment', 'Detachment', choices.detachment],
  ] as const) {
    const pill = page.locator(`[data-filter="${filter}"]`)
    // A detachment is named with its cost, and once counted every choice with how many lists it finds: "Cursed Legion · 1 DP 3".
    const choice = page.getByRole('button', { name: new RegExp(`^${option}( · \\d+ DP)?( \\d+)?$`) })
    await retryUntilVisible(choice, () => pill.getByRole('button', { name: label }).click())
    await choice.click()
    await expect(pill).toContainText(option, { timeout: 60_000 })
    await page.keyboard.press('Escape')
  }
}

test('a published army is found, duplicated and edited without changing it, and leaves when made private', async ({ browser }) => {
  test.setTimeout(180_000)
  const viewport = { width: 1440, height: 900 }
  const owner = await (await browser.newContext({ viewport })).newPage()
  const ownerName = uniqueName('Publisher')
  await signUp(owner, ownerName)
  await owner.goto('/rosters')
  await expect(owner.getByRole('navigation', { name: 'Rosters' }).getByRole('link', { name: 'Mine' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await shot(owner.locator('main header'), `roster-library-header.png`)
  const armyName = uniqueName('Found army')
  await discoverableRoster(owner, armyName)
  await addNotedUnit(owner)
  await setRosterAccess(owner, 'Public — listed on your profile', 'public')
  const sourceId = lastPathSegment(owner.url())
  const product = await productOperator()
  const source = await product.roster(sourceId)

  const reader = await (await browser.newContext({ viewport })).newPage()
  await signUp(reader, uniqueName('Finder'))
  await reader.goto('/rosters')
  await reader.getByRole('navigation', { name: 'Rosters' }).getByRole('link', { name: 'Discover', exact: true }).click()
  await expect(reader).toHaveURL(/\/rosters\?view=discover$/)
  await filterTo(reader, { faction: 'Necrons', detachment: 'Cursed Legion' })
  await expect(reader).toHaveURL(/faction=necrons/)
  // Other tests publish Necrons armies meanwhile, and only these filters keep this one on the first page.
  const filtered = reader.url()
  const card = reader.locator(`[data-discovered-roster="${armyName}"]`)
  // The owner is named by a link behind their avatar, whose initial would otherwise run into the name.
  await expect(card).toContainText('Shared by')
  await expect(card.getByRole('link', { name: ownerName, exact: true })).toBeVisible()
  await expect(card).toContainText('Cursed Legion')
  await expect(card).toContainText('Legal')
  await expect(reader.locator('main')).not.toContainText(NOTE)
  await expectNoHorizontalOverflow(reader.locator('main'))
  await shot(reader.locator('main'), `roster-discovery.png`)

  await reader.goto(`/rosters/${sourceId}`)
  await chooseRosterAction(reader, 'Test targets')
  const simulator = reader.getByRole('dialog', { name: 'Test targets', exact: true })
  await expect(simulator.getByRole('group', { name: 'Attacking with', exact: true })).toContainText('Current roster')
  await simulator.getByRole('button', { name: 'Close', exact: true }).click()
  expect(await product.roster(sourceId)).toEqual(source)
  // Going back loads Discover anew with more lists to come. A first frame that differs from the server's draws every list
  // again and drops a press made meanwhile.
  const redrawn: string[] = []
  reader.on('pageerror', (error) => redrawn.push(error.message))
  await reader.goBack()
  await card.getByRole('button', { name: `Duplicate ${armyName}` }).click()
  await reader.waitForURL((url) => /^\/rosters\/[^/]+$/.test(url.pathname))
  expect(redrawn).toEqual([])
  const copyId = lastPathSegment(reader.url())
  expect(copyId).not.toBe(sourceId)
  await expect(reader.getByLabel('List name')).toHaveValue(`Copy of ${armyName}`)
  expect((await product.roster(copyId))?.copiedFromRosterId).toBe(sourceId)
  await renameRoster(reader, 'Edited copy')
  await expect.poll(async () => (await product.roster(copyId))?.name).toBe('Edited copy')
  expect((await product.roster(copyId))?.picks).not.toContain(NOTE)
  expect(await product.roster(sourceId)).toEqual(source)

  const discover = new URL(filtered)
  discover.searchParams.set('q', armyName)
  await reader.goto(discover.toString())
  await expect(card).toContainText('1 copy')
  await reader.getByRole('button', { name: 'Sort: Recent activity' }).click()
  await reader.getByRole('menuitemradio', { name: 'Trending' }).click()
  await expect(reader.getByRole('heading', { name: 'Trending' })).toBeVisible()
  await expect(card).toContainText('1 copy')
  await setRosterAccess(owner, 'Private', 'private')
  await expect(card).toHaveCount(0)
  await reader.reload()
  await expect(reader.getByRole('heading', { name: 'Trending' })).toBeVisible()
  await expect(card).toHaveCount(0)
  await reader.goto(`/rosters/${copyId}`)
  await expect(reader.getByLabel('List name')).toHaveValue('Edited copy')

  // A public list far short of its points stays off Discover, in Recent activity and Trending, though the public list shows it.
  const sparse = uniqueName('Sparse army')
  await product.saveRoster({ ...source!, id: crypto.randomUUID(), name: sparse, picks: '[]', visibility: 'public', now: Date.now() })
  await reader.goto(`/rosters?${new URLSearchParams({ view: 'discover', source: 'community', q: sparse })}`)
  await expect(reader.getByText('No lists match these filters')).toBeVisible()
  await reader.goto(`/rosters?${new URLSearchParams({ view: 'public', q: sparse })}`)
  // A copy from the public list gives it the activity Trending ranks by, so only the points range keeps it off Trending.
  await reader.getByRole('button', { name: `Duplicate ${sparse}` }).click()
  await reader.waitForURL((url) => /^\/rosters\/[^/]+$/.test(url.pathname))
  await reader.goto(`/rosters?${new URLSearchParams({ view: 'discover', source: 'community', q: sparse, order: 'trending' })}`)
  await expect(reader.getByRole('heading', { name: 'Trending', exact: true })).toBeVisible()
  await expect(reader.getByText('No lists match these filters')).toBeVisible()
})

test('a faction page leads to Discover and the public roster filter sheet still narrows armies (phone)', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: PHONE })).newPage()
  await page.goto('/factions/necrons')
  await page.getByRole('link', { name: 'Discover lists' }).click()
  await expect(page).toHaveURL(/\/rosters\?view=discover&faction=necrons$/)
  await page.goto('/rosters?view=public&faction=adeptus-titanicus')
  await expect(page.getByText('No public rosters match these filters')).toBeVisible()
  await expectNoHorizontalOverflow(page.locator('main'))
  await shot(page.locator('main'), 'roster-discovery-empty-phone.png')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page).toHaveURL(/\/rosters\?view=public$/)

  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  await page.getByRole('button', { name: /^Faction/ }).click()
  await page
    .getByRole('button', { name: /^Necrons/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page).toHaveURL(/\/rosters\?view=public&faction=necrons$/)
  await expect(page.getByRole('button', { name: 'Filters, 1 in use' })).toBeVisible()
})

test('the old discovery address keeps its filters in Discover', async ({ page }) => {
  await page.goto('/rosters/discover?faction=necrons&size=2000')
  await expect(page.getByRole('heading', { name: 'Recent activity' })).toBeVisible()
  const search = new URL(page.url()).searchParams
  expect([new URL(page.url()).pathname, search.get('view'), search.get('faction'), search.get('size')]).toEqual([
    '/rosters',
    'discover',
    'necrons',
    '2000',
  ])
})

test('Discover names what a faction takes from the sources chosen, and the public list does not', async ({ page }) => {
  // The seeded battles field this Detachment, and no test's public Orks list spends enough points for Discover to show it.
  await page.goto('/rosters?view=discover&faction=orks')
  const taken = page.getByRole('group', { name: 'Most taken Detachments' }).getByRole('button', { name: /^Taktikal Brigade/ })
  await expect(taken).toHaveAccessibleName(/, taken by \d+(%| lists?)/, { timeout: 60_000 })
  // Ruled out rather than another source chosen: a filter refuses one with no lists, and a list published here would take
  // up to a minute to count. The lines keep the last answer until the next one, so they leave only once it holds nothing.
  await page.locator('[data-filter="source"]').getByRole('button', { name: 'Source', exact: true }).click()
  await page.getByRole('button', { name: 'Exclude Battle', exact: true }).click()
  await expect(page.locator('[data-most-taken]')).toHaveCount(0)
  await page.getByRole('button', { name: /^Battle( \d+)?$/ }).click()
  await expect(taken).toHaveAccessibleName(/, taken by \d+(%| lists?)/)
  await page.keyboard.press('Escape')
  await taken.click()
  await expect(page).toHaveURL(/detachment=/)
  await expect(taken).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/rosters?view=public&faction=orks')
  await expect(page.getByRole('heading', { name: 'Public rosters' })).toBeVisible()
  // Lines would come with an answer of their own, later than the page.
  await page.waitForLoadState('networkidle')
  await expect(page.locator('[data-most-taken]')).toHaveCount(0)
})

test('Discover offers loadout filters across a large faction with Legends visible', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('praetorium:hidden-datasheet-sources', '[]'))
  await page.goto(SPACE_MARINES_DISCOVER)
  await page.locator('[data-filter="unit"]').getByRole('button', { name: 'Unit', exact: true }).click()
  for (const unit of ['Intercessor Squad', 'Sternguard Veteran Squad', 'Centurion Assault Squad [Legends]']) {
    await expect(page.getByRole('button', { name: `Set a loadout for ${unit}`, exact: true })).toBeVisible({ timeout: 60_000 })
  }
})

test('Discover keeps a saved Legends unit filter visible with Legends hidden', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('praetorium:hidden-datasheet-sources', '["legends","crucible"]'))
  await page.goto(`${SPACE_MARINES_DISCOVER}&unit=centurion-assault-squad-legends`)
  await expect(page.locator('[data-filter="unit"]')).toContainText('Centurion Assault Squad [Legends]')
})

test('Trending keeps unranked rosters and loads more of them on scroll', async ({ browser }) => {
  const viewport = { width: 1440, height: 900 }
  const publisher = await (await browser.newContext({ viewport })).newPage()
  const account = await signUp(publisher, uniqueName('Prolific publisher'))
  const userId = await userIdFor(account.email)
  const product = await productOperator()
  const source = (await product.roster('preview-necrons-cursed-skyshroud'))!
  const prefix = uniqueName('Scrolled army')
  // A day old, so they don't fill the first page that another test looks for its own newest list on.
  const now = Date.now() - 86_400_000
  for (let index = 0; index < 25; index += 1) {
    await product.saveRoster({
      ...source,
      id: crypto.randomUUID(),
      userId,
      name: `${prefix} ${index}`,
      automaticName: false,
      visibility: 'public',
      now: now + index,
    })
  }

  // A visitor, since a player's own rosters stay off the public list.
  const page = await (await browser.newContext({ viewport })).newPage()
  await page.goto(`/rosters?${new URLSearchParams({ view: 'discover', source: 'community', q: prefix })}`)
  const trending = page.getByRole('menuitemradio', { name: 'Trending' })
  await retryUntilVisible(trending, () => page.getByRole('button', { name: 'Sort: Recent activity' }).click())
  await trending.click()
  await expect(page.getByRole('heading', { name: 'Trending', exact: true })).toBeVisible()
  const first = page.locator(`[data-discovered-roster="${prefix} 24"]`)
  const last = page.locator(`[data-discovered-roster="${prefix} 0"]`)
  await expect(first).toBeInViewport()
  await page.mouse.move(720, 400)
  await expect(async () => {
    await page.mouse.wheel(0, 20_000)
    await expect(last).toBeInViewport({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  await expect(first).toHaveCount(0)
  // Rows measure themselves as they first draw and the wheel's scroll runs on past the check, so the page can still be
  // moving. The row it saves on leaving is the one the reload restores, so it leaves at rest with the last row in full view.
  await expect(last).toBeInViewport({ ratio: 1 })
  await expect
    .poll(() =>
      page.evaluate(() => {
        const top = window.scrollY
        return new Promise<boolean>((resolve) => setTimeout(() => resolve(window.scrollY === top), 300))
      }),
    )
    .toBe(true)
  await screenshot(page, `roster-discovery-scrolled.png`)
  await page.reload()
  await expect(last).toBeInViewport()
  const gaps = await page.locator('[data-roster-row]').evaluateAll((rows) => {
    const bounds = rows.map((row) => row.getBoundingClientRect())
    return bounds.slice(1).map((row, index) => row.top - bounds[index].bottom)
  })
  expect(gaps).toEqual(gaps.map(() => 0))
})

test('public rosters keep a chosen order in the address across filter changes', async ({ page }) => {
  await page.goto('/rosters?view=public')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Sort: Recently updated' }).click()
  await page.getByRole('menuitemradio', { name: 'A to Z' }).click()
  await expect(page).toHaveURL(/[?&]sort=name-asc/)
  await page.goto('/rosters?view=public&sort=name-asc&faction=necrons')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page).toHaveURL(/\/rosters\?view=public&sort=name-asc$/)
  await expect(page.getByRole('button', { name: 'Sort: A to Z' })).toBeVisible()
})
