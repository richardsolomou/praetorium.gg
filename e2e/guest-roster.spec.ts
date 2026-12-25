import { expect, type Page, test } from './test'
import {
  retryUntilVisible,
  signUp,
  uniqueName,
  shotAtWidths,
  recordSaves,
  PHONE,
  startRoster,
  buildFaction,
  openSetupPart,
  pressBattleSize,
  setupReview,
} from './account'
import { add } from './builder.harness'
import { SIGN_IN_REQUIRED } from '../src/core/session'
import { lastPathSegment, guestDraft } from './storage'
import { screenshot } from './screenshots'

/** A visitor starts a Necrons list from the rosters page, with no account behind them, and opens it in the builder. */
async function startGuestRoster(page: Page) {
  await startRoster(page, { disposition: 'Take and Hold' })
  await expect(page.getByLabel('Add a unit')).toBeVisible()
}

const DRAFT_KEY = 'praetorium.guest-draft'

/** A visitor's setup starts from the usual defaults without asking for an account's own. */
test('a visitor opens a new roster without a refused account read', async ({ page }) => {
  const refused: Promise<boolean>[] = []
  page.on('response', (response) => {
    if (response.url().includes('/_serverFn/'))
      refused.push(
        response.text().then(
          (body) => body.includes(SIGN_IN_REQUIRED),
          () => false,
        ),
      )
  })
  await page.goto('/rosters/new')
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('heading', { name: 'New roster', exact: true })).toBeVisible()
  expect(await Promise.all(refused)).not.toContain(true)
})

/**
 * Trying the builder is the one thing a visitor may make here.
 *
 * The list is priced by the same server functions an account's list is, and it is
 * kept in the browser rather than anywhere else, so the only request that ever stores
 * it is the one made after the visitor has signed up.
 */
test('a visitor builds and prices a list without saving it', async ({ page }) => {
  const saves = recordSaves(page)
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')

  // Priced by the server, whatever the current data says the unit costs.
  await expect(page.locator('[data-stat="points"]')).not.toHaveText(/^0\//)
  await expect(page.locator('[data-slot="roster-meta"]')).toContainText('10 models')
  await page.getByRole('button', { name: 'Necron Warriors', exact: true }).click()
  await page.getByRole('button', { name: 'More models in Necron Warriors' }).click()
  await expect(page.locator('[data-slot="roster-meta"]')).toContainText('11 models')
  // A VS Data pick saves its count per kind of model, here its one kind.
  await expect.poll(() => guestDraft(page)).toContain('"necrons.necron-warriors.necron-warrior":11')
  await page.reload()
  await expect(page.locator('[data-slot="roster-meta"]')).toContainText('11 models')
  await expect(page.getByRole('button', { name: /to (your collection|favourite datasheets)$/ })).toHaveCount(0)
  expect(saves).toEqual([])
})

test('a visitor can open a datasheet when the roster is too large for a URL', async ({ page }) => {
  await page.route(/\/(reference|construction)-[a-f0-9]+\.bin$/, (route) => route.abort())
  await page.route('**/_serverFn/**', (route) => {
    const request = route.request()
    const payload = new URL(request.url()).searchParams.get('payload')
    // A contextual datasheet sends an entry ID for the sheet and an entry ID for each roster pick.
    if (request.method() === 'GET' && payload?.includes('"everyWeapon"') && payload.split('"entryId"').length > 2) {
      return route.fulfill({ status: 431 })
    }
    return route.continue()
  })
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await page.getByRole('button', { name: 'View Necron Warriors datasheet', exact: true }).click()

  await expect(page.getByRole('link', { name: 'Open full datasheet in a new tab' })).toHaveAttribute(
    'href',
    /\/datasheets\/necron-warriors$/,
  )
})

test("a visitor's list follows an edit made in another tab", async ({ page, context }) => {
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await expect.poll(() => guestDraft(page)).toContain('"picks":[{')
  const other = await context.newPage()
  await other.goto(page.url())
  await other.waitForLoadState('networkidle')
  await add(other, 'Immortals')

  await expect(page.locator('[data-unit="Immortals"]').first()).toBeVisible()
})

test('a visitor starting a list is told when storage refuses it, and stays on the new roster', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.goto('/rosters/new')
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => {
    Object.defineProperty(localStorage, 'setItem', {
      value: () => {
        throw new DOMException('Storage full', 'QuotaExceededError')
      },
    })
  })
  await page.getByRole('button', { name: 'Build Necrons', exact: true }).click()

  await expect(page.getByRole('main')).toContainText('This browser is not keeping lists')
  expect(new URL(page.url()).pathname).toBe('/rosters/new')
  await screenshot(page, 'guest-roster-mobile-unkept.png')
})

test('signing up keeps the list a visitor built', async ({ page }) => {
  const saves = recordSaves(page)
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await expect(page.locator('[data-stat="points"]')).not.toHaveText(/^0\//)
  const id = lastPathSegment(page.url())

  await page.getByRole('button', { name: 'Save roster' }).click()
  await page.waitForURL(/\/sign-in\?next=%2Frosters&join=true$/)
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Your name').fill(uniqueName('Visitor'))
  await page.getByLabel('Email').fill(`visitor-${crypto.randomUUID()}@example.test`)
  await page.getByLabel('Password').fill('a-long-enough-password')
  await page.getByRole('button', { name: 'Create account and save roster' }).click()

  await page.waitForURL(new RegExp(`/rosters/${id}$`))
  await expect(page.locator('[data-unit="Necron Warriors"]').first()).toBeVisible()
  expect(await guestDraft(page)).toBe('')
  await page.goto('/rosters')
  await expect(page.locator('[data-roster]')).toHaveCount(1)
  expect(saves).toHaveLength(1)
})

test('signing in later asks before saving a list left on the device', async ({ page }) => {
  const saves = recordSaves(page)
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await expect.poll(() => guestDraft(page)).toContain('"picks":[{')
  await signUp(page, uniqueName('Returning'))

  await page.goto('/rosters')
  await expect(page.getByRole('heading', { name: 'Save the roster you started?' })).toBeVisible()
  expect(saves).toEqual([])
  await page.getByRole('button', { name: 'Save it' }).click()
  await page.waitForURL(/\/rosters\/[^/]+$/)
  await expect(page.locator('[data-unit="Necron Warriors"]').first()).toBeVisible()
})

test('a list left on the device can be discarded after signing in', async ({ page }) => {
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await expect.poll(() => guestDraft(page)).toContain('"picks":[{')
  await signUp(page, uniqueName('Returning'))

  await page.goto('/rosters')
  await page.getByRole('button', { name: 'Discard it' }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'No rosters yet' })).toBeVisible()
})

test('a visitor with no roster is offered both ways in, and told the device limit only once they keep one', async ({ page }) => {
  const limit = page.getByText('Without an account, this device keeps one roster.', { exact: false })
  await page.goto('/rosters')
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('heading', { name: 'No rosters yet' })).toBeVisible()
  await expect(limit).toHaveCount(0)
  await page.getByRole('button', { name: 'Import a list', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Import roster', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Build a roster', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'New roster', exact: true })).toBeVisible()

  await startGuestRoster(page)
  const builder = page.url()
  await page.goto('/rosters')
  await expect(limit).toBeVisible()
  // A second one waits for an account, and the page leads back to the first.
  await page.goto('/rosters/new')
  await expect(page.getByRole('heading', { name: 'This device keeps one roster' })).toBeVisible()
  await page.getByRole('link', { name: 'Open your roster', exact: true }).click()
  await expect(page).toHaveURL(builder)
})

test("a visitor's roster is listed on the rosters page as a saved one is", async ({ page }) => {
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await expect.poll(() => guestDraft(page)).toContain('"picks":[{')
  const builder = page.url()

  // The server cannot see the draft, only the cookie saying there is one, so its rosters page holds a row rather than saying there are none.
  const firstFrame = await (await page.request.get('/rosters')).text()
  expect(firstFrame).toContain('Loading your rosters')
  expect(firstFrame).not.toContain('No rosters yet')
  await page.goto('/rosters')
  const row = page.locator('[data-roster]')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Necrons')
  await expect(row).toContainText('1 unit')
  await expect(row.getByText(/^\d+\/\d+$/)).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Rosters' }).getByRole('link')).toHaveText(['Mine', 'Discover', 'Friends', 'Saved'])
  await shotAtWidths(page, 'round4-visitor-rosters')
  await row.getByRole('link').click()
  await expect(page).toHaveURL(builder)
})

test('a visitor keeping a roster is asked to sign up for a second one', async ({ page }) => {
  const saves = recordSaves(page)
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await expect.poll(() => guestDraft(page)).toContain('"picks":[{')
  const kept = await guestDraft(page)
  await page.goto('/rosters')
  await page.waitForLoadState('networkidle')
  const prompt = page.getByRole('dialog', { name: 'Keep more than one roster' })

  await retryUntilVisible(prompt, () => page.getByRole('button', { name: 'New roster', exact: true }).click())
  await expect(prompt.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/sign-in?next=%2Frosters&join=true')
  await shotAtWidths(page, 'round4-second-roster')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Import roster' }).click()
  await expect(prompt).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Actions for / }).click()
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(prompt).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('/rosters?view=public')
  await expect(page.getByRole('heading', { name: 'Public rosters' })).toBeVisible()

  expect([await guestDraft(page), saves]).toEqual([kept, []])
})

test("a visitor's account-only roster actions ask them to sign up", async ({ page }) => {
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await page.locator('[data-unit="Necron Warriors"]').getByRole('button', { name: 'Unit actions for Necron Warriors' }).click()
  await page.getByRole('menuitem', { name: 'Save loadout' }).click()
  await expect(page.getByRole('dialog', { name: 'Save loadouts with an account' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect.poll(() => guestDraft(page)).toContain('"picks":[{')
  await page.goto('/rosters')
  await page.getByRole('button', { name: /^Actions for / }).click()
  await page.getByRole('menuitem', { name: 'Create variant' }).click()

  await expect(page.getByRole('dialog', { name: 'Make variants with an account' })).toBeVisible()
})

test("a visitor's Friends tab offers an account rather than an empty list", async ({ page }) => {
  await page.goto('/rosters?view=friends')

  await expect(page.getByRole('heading', { name: 'See what your friends are building' })).toBeVisible()
})

test("a visitor's list for an army the data no longer holds can be started again", async ({ page }) => {
  await page.goto('/rosters')
  await page.waitForLoadState('networkidle')
  await page.evaluate(
    (key) =>
      localStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          id: 'guest-missing-army',
          draft: { name: '', catalogueId: 'no-such-faction', detachmentIds: [], disposition: null, limit: 2000, picks: [], prep: null },
        }),
      ),
    DRAFT_KEY,
  )
  await page.goto('/rosters/guest-missing-army')

  await expect(page.getByRole('heading', { name: 'This army is not available' })).toBeVisible()
  await page.getByRole('button', { name: 'Start a new list' }).click()
  await page.waitForURL(/\/rosters$/)
  await expect(page.getByRole('heading', { name: 'No rosters yet' })).toBeVisible()
})

test(`allied roster slots unlock as the units that free them join`, async ({ page }) => {
  await startRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force' })
  const voidsmen = page.locator('[data-picker-unit="Voidsmen-at-Arms"]')
  await page.getByLabel('Add a unit').fill('Voidsmen-at-Arms')
  await page.getByRole('button', { name: 'Toggle Agents of the Imperium' }).click()
  await page.getByRole('button', { name: 'Add Voidsmen-at-Arms', exact: true }).click()
  await page.getByRole('button', { name: 'Add Voidsmen-at-Arms', exact: true }).click()
  // Strike Force allies two Retinue units, and each Character Voidfarers unit frees one more Voidsmen-at-Arms.
  await expect(page.getByRole('button', { name: 'Add Voidsmen-at-Arms', exact: true })).toBeDisabled()
  await expect(voidsmen).toContainText('2/2 in roster')
  await page.getByLabel('Add a unit').fill('Navigator')
  await page.getByRole('button', { name: 'Add Navigator', exact: true }).click()
  await expect(page.locator('[data-unit="Navigator"]')).toBeVisible()
  await page.getByLabel('Add a unit').fill('Voidsmen-at-Arms')
  await expect(page.getByRole('button', { name: 'Add Voidsmen-at-Arms', exact: true })).toBeEnabled()
  await expect(voidsmen).toContainText('2/3 in roster')
  await screenshot(page, `allied-limits.png`)
  await page.getByRole('button', { name: 'Save roster', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Save your roster' })).toBeVisible()
  await screenshot(page, `guest-save.png`, { fullPage: true })
  await page.getByRole('link', { name: 'Back to your roster' }).click()
  await expect(page.locator('[data-unit="Navigator"]')).toBeVisible()
  // Nothing is lost at a larger size, so it saves at once; the bar says so and offers the way back.
  await pressBattleSize(page, /^Onslaught/)
  await expect(page.getByText('Battle size is now Onslaught', { exact: true })).toBeVisible()
  // A smaller one leaves it illegal, which its review says before anything is saved.
  await pressBattleSize(page, /^King of the Colosseum/)
  const review = setupReview(page)
  const unchanged = review.locator('details')
  await expect(unchanged).not.toHaveAttribute('open')
  await unchanged.locator('summary').click()
  await expect(review.getByText('Voidsmen-at-Arms', { exact: false }).first()).toBeVisible()
  await expect(review).toContainText('Avoid editing it in another tab while confirming.')
  await review.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(review).toBeHidden()
  await page.reload()
  await expect(page.locator('[data-unit="Voidsmen-at-Arms"]')).toHaveCount(2)
  await expect(page.locator('[data-unit="Navigator"]')).toBeVisible()
  await expect(page.locator('[data-slot="roster-meta"]')).toContainText('Onslaught')
})

test('saving a guest roster does not discard it when browser storage is unavailable', async ({ page }) => {
  await startGuestRoster(page)
  // Refused before the edit, as each edit is kept the moment it is made and Save then has nothing new to write.
  await page.evaluate(() =>
    Object.defineProperty(localStorage, 'setItem', {
      value: () => {
        throw new DOMException('Storage unavailable', 'QuotaExceededError')
      },
    }),
  )
  await add(page, 'Necron Warriors')
  await page.getByRole('button', { name: 'Save roster', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Allow browser storage to save it')
  await expect(page.locator('[data-unit="Necron Warriors"]')).toBeVisible()
})

test('a failed unit-limit check can be retried without losing the roster', async ({ page }) => {
  await page.route('**/assets/reference-*.bin', (route) => route.abort())
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await expect(page.locator('[data-unit="Necron Warriors"]')).toBeVisible()
  await expect(page.locator('[data-stat="points"]')).not.toHaveText(/^0\//)
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'POST') await route.abort()
    else await route.continue()
  })
  await add(page, 'Immortals')
  await expect(page.getByRole('alert')).toContainText('Could not check unit limits')
  // The list keeps the units its last price drew, with that price's total marked out of date. The footer's label runs on
  // into a separator (`Out of date · `), so it matches from the start.
  await expect(page.locator('[data-unit="Necron Warriors"]')).toBeVisible()
  await expect(page.getByText(/^Out of date/)).toBeVisible()
  await page.getByLabel('Add a unit').fill('Overlord')
  await expect(page.getByRole('button', { name: 'Add Overlord', exact: true })).toBeDisabled()
  await page.unroute('**/_serverFn/**')
  // The search above queues its own price check, which can land first and clear the failure.
  const retry = page.getByRole('button', { name: 'Retry', exact: true })
  await expect(async () => {
    if (await retry.isVisible()) await retry.click({ timeout: 1_000 })
    await expect(page.locator('[data-unit="Immortals"]')).toBeVisible({ timeout: 1_000 })
  }).toPass()
  await expect(page.getByRole('button', { name: 'Add Overlord', exact: true })).toBeEnabled()
  await expect(page.getByText(/^Out of date/)).toHaveCount(0)
})

test('a list nothing could price since it opened says so, keeps its units saved, and shows them on Retry', async ({ page }) => {
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await expect(page.locator('[data-unit="Necron Warriors"]')).toBeVisible()
  // Opened again with no rules on the device to price it and the service's price refused.
  await page.route('**/assets/reference-*.bin', (route) => route.abort())
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'POST') await route.abort()
    else await route.continue()
  })
  await page.reload()
  await expect(page.getByText(/Could not check this roster.s units/)).toBeVisible()
  await expect(page.getByText('Could not check', { exact: true })).toBeVisible()
  await expect(page.getByText('Add your first unit')).toHaveCount(0)
  await page.unroute('**/_serverFn/**')
  await page.unroute('**/assets/reference-*.bin')
  const retry = page.getByRole('button', { name: 'Retry', exact: true })
  await expect(async () => {
    if (await retry.first().isVisible()) await retry.first().click({ timeout: 1_000 })
    await expect(page.locator('[data-unit="Necron Warriors"]')).toBeVisible({ timeout: 1_000 })
  }).toPass()
  await expect(page.getByText('Could not check', { exact: true })).toHaveCount(0)
})

test(`the picker retains checked rows during loadout repricing`, async ({ page }) => {
  await startGuestRoster(page)
  await add(page, 'Necron Warriors')
  await page.getByLabel('Add a unit').fill('')
  await expect(page.getByRole('button', { name: 'Add Overlord', exact: true })).toBeEnabled()
  const checkedRow = (await page.locator('[data-picker-unit="Necron Warriors"]').textContent())!
  await page.getByRole('button', { name: 'Necron Warriors', exact: true }).click()
  const more = page.getByRole('button', { name: 'More models in Necron Warriors' })
  await expect(more).toBeEnabled()
  let intercepted = false
  const { promise: gate, resolve: release } = Promise.withResolvers<void>()
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'POST') {
      intercepted = true
      await gate
    }
    await route.continue()
  })
  try {
    await more.click()
    await expect.poll(() => intercepted).toBe(true)
    const picker = page.locator('div[data-onboarding="roster-picker"]')
    await expect(picker).not.toContainText('Checking unit limits')
    await expect(picker.locator('[data-picker-unit="Necron Warriors"]')).toHaveText(checkedRow)
    await expect(page.getByRole('button', { name: 'Add Overlord', exact: true })).toBeEnabled()
    await screenshot(picker, `picker-repricing.png`)
    release()
    await expect(page.getByRole('button', { name: 'Add Overlord', exact: true })).toBeEnabled()
    await expect(picker).not.toContainText('Checking unit limits')
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test(`a detachment card selects from its name and opens its reference only from the reference icon`, async ({ page }) => {
  await page.goto('/rosters/new')
  await buildFaction(page, 'Necrons')
  const setup = await openSetupPart(page, 'Detachments')
  const card = setup.getByRole('button', { name: 'Select Awakened Dynasty', exact: true })
  const reference = page.getByRole('dialog', { name: 'Awakened Dynasty' })

  await card.getByText('Awakened Dynasty', { exact: true }).click()
  await expect(card).toHaveAttribute('aria-pressed', 'true')
  await expect(reference).toHaveCount(0)

  await setup.getByRole('button', { name: 'View Awakened Dynasty detachment reference' }).click()
  await expect(reference).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(reference).toBeHidden()
  await expect(card).toHaveAttribute('aria-pressed', 'true')

  await card.getByText('Awakened Dynasty', { exact: true }).click()
  await expect(card).toHaveAttribute('aria-pressed', 'false')
})
