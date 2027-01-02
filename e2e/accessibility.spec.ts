import { expect, test, type Page } from './test'
import {
  addUnit,
  closeSetup,
  openSetup,
  seededRoster,
  setupRow,
  signUp,
  startBattle,
  expectNoPageOverflow,
  practiceBattle,
  PHONE,
} from './account'
import { chooseCombatUnit, openCombatBreakdown } from './combat'
import { screenshot } from './screenshots'

// Controls transition their font size, so measuring before the transitions finish reads the old layout.
async function doubleText(page: Page) {
  await page.addStyleTag({ content: 'html { font-size: 200% }' })
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => !(animation instanceof CSSTransition) || animation.playState !== 'running'),
  )
}

test('opening a battle is operable from the keyboard', async ({ page }) => {
  await signUp(page, 'Alice')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Keyboard army' })
  await page.goto('/battles')
  const initialResponse = await page.request.get('/battles')
  const initialDocument = await initialResponse.text()
  expect(initialDocument).not.toContain('Practice Opponent')
  expect(initialDocument).not.toContain('favourite-factions')
  expect(initialDocument).not.toContain('favourite-detachments')
  await page.reload()

  // Enough tabs to cross the rail: the logo, search, every navigation link,
  // the account menu and community links all come before the page's own first control.
  for (let tabs = 0; tabs < 30; tabs++) {
    if (await page.getByRole('button', { name: 'New battle' }).evaluate((element) => element === document.activeElement)) break
    await page.keyboard.press('Tab')
  }
  const newBattle = page.getByRole('button', { name: 'New battle' })
  await expect(newBattle).toBeFocused()
  await page.keyboard.press('Enter')
  const open = page.getByRole('dialog', { name: 'New battle', exact: true }).getByRole('button', { name: 'Open battle' })
  await expect(open).toBeVisible()
  for (let tabs = 0; tabs < 10; tabs++) {
    if (await open.evaluate((element) => element === document.activeElement)) break
    await page.keyboard.press('Tab')
  }
  await expect(open).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/battles\/[^/]+$/)
  await expect(page.getByRole('heading', { name: /^Set up the battle/ })).toBeVisible()
  // Setup answers from the keyboard too: the mission pack's row opens its choices, and playing none drops the battlefield.
  await expect(setupRow(page, 'battlefield')).toBeVisible()
  await page.locator('[data-setup-fold="settings"] > summary').focus()
  await page.keyboard.press('Enter')
  await setupRow(page, 'pack').getByRole('button').focus()
  await page.keyboard.press('Enter')
  const none = page.getByRole('dialog', { name: 'Mission pack', exact: true }).getByRole('button', { name: /^None/ })
  await expect(none).toBeVisible()
  // Tab to None, as a keyboard player would.
  for (let tabs = 0; tabs < 10; tabs++) {
    if (await none.evaluate((element) => element === document.activeElement)) break
    await page.keyboard.press('Tab')
  }
  await expect(none).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(setupRow(page, 'pack')).toContainText('Scored by hand')
  await expect(setupRow(page, 'battlefield')).toHaveCount(0)
})

test('reduced motion removes meaningful transitions', async ({ page }) => {
  await signUp(page, 'Alice')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Still army' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/battles')

  const button = page.getByRole('button', { name: 'New battle' })
  const duration = await button.evaluate((element) => getComputedStyle(element).transitionDuration)
  expect(Number.parseFloat(duration)).toBeLessThanOrEqual(0.00001)
  // Even the shortest transition draws the old value first, so a new size has to apply at once.
  const sizes = await button.evaluate((element) => {
    const before = getComputedStyle(element).fontSize
    element.style.fontSize = '40px'
    return { before, after: getComputedStyle(element).fontSize }
  })
  expect(sizes.before).not.toBe('40px')
  expect(sizes.after).toBe('40px')
})

test('rendered controls do not reuse ids', async ({ page }) => {
  await page.goto('/')
  const duplicates = await page.locator('[id]').evaluateAll((elements) => {
    const ids = elements.map((element) => element.id)
    return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))]
  })
  expect(duplicates).toEqual([])
})

test('keeps the navigation rail controls on screen at double text size', async ({ page }) => {
  await page.goto('/battles')
  await page.waitForLoadState('networkidle')
  await doubleText(page)
  const rail = page.locator('[data-web-app-chrome]')
  const outside = await rail.evaluate((element) =>
    ['nav[aria-label="Army"]', '[aria-label="Search Praetorium"]', '[aria-label="Sign in, account menu"]'].some((selector) => {
      const bounds = element.querySelector(selector)!.getBoundingClientRect()
      return bounds.width === 0 || bounds.right > innerWidth || bounds.bottom > innerHeight
    }),
  )
  expect(outside).toBe(false)
  await rail.getByRole('navigation', { name: 'Reference' }).getByRole('link', { name: 'Missions' }).click()
  await expect(page).toHaveURL(/\/missions/)
  // The last section may run past the screen; the rail scrolls it into reach.
  await rail.getByRole('navigation', { name: 'Play' }).getByRole('link', { name: 'Battles' }).click()
  await expect(page).toHaveURL(/\/battles/)
})

test.describe('a touch device', () => {
  test.use({ hasTouch: true, viewport: PHONE })

  // Below 16px iOS zooms the page when the field takes focus, and the zoom carries
  // the fixed application header and tabs off the screen.
  test('renders no text field small enough to zoom the page', async ({ page }) => {
    await page.goto('/sign-in')
    await page.getByRole('button', { name: 'Search Praetorium' }).click()
    await expect(page.getByPlaceholder('Search everything')).toBeVisible()

    const sizes = await page
      .locator('input:not([type="checkbox"]):not([type="radio"]), textarea')
      .evaluateAll((fields) =>
        fields.filter((field) => field.checkVisibility()).map((field) => Number.parseFloat(getComputedStyle(field).fontSize)),
      )

    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16)
  })

  test('keeps unit picker rows, loadout controls and application tabs inside their bounds at double text size', async ({ page }) => {
    await signUp(page, 'Large text')
    await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty' })
    await doubleText(page)
    await page.getByLabel('Add a unit').fill('Immortals')
    const row = page.locator('[data-picker-unit="Immortals"]')
    const overlaps = await row.evaluate((element) => {
      const bounds = (selector: string) => element.querySelector(selector)!.getBoundingClientRect()
      const edge = element.getBoundingClientRect().right
      const name = element.querySelector('button[aria-label$=" datasheet"]')!.getBoundingClientRect()
      const actions = [bounds('[aria-label^="Add Immortals to"]'), bounds('[data-points]'), bounds('[data-onboarding="picker-add"]')]
      return actions.some(
        (action) =>
          action.right > edge + 1 ||
          (action.left < name.right && name.left < action.right && action.top < name.bottom && name.top < action.bottom),
      )
    })
    expect(overlaps).toBe(false)
    await page.getByRole('button', { name: 'Add Immortals', exact: true }).click()
    await expect(page.locator('[data-unit="Immortals"]')).toHaveCount(1)

    await page.keyboard.press('Escape')
    const tabs = page.getByRole('navigation', { name: 'Application sections' })
    await expect(tabs).toBeVisible()
    const clipped = await tabs.getByRole('link').evaluateAll((links) =>
      links.some((link) => {
        const label = link.querySelector('span')!.getBoundingClientRect()
        const bounds = link.getBoundingClientRect()
        return label.left < bounds.left - 1 || label.right > bounds.right + 1
      }),
    )
    expect(clipped).toBe(false)

    await page
      .locator('[data-unit="Immortals"]')
      .getByRole('button', { name: /^Immortals/ })
      .click()
    const more = page.getByRole('button', { name: 'More models in Immortals', exact: true })
    expect(await more.evaluate((button) => button.getBoundingClientRect().right <= innerWidth)).toBe(true)
    await more.click()
    await expect(page.getByLabel('Immortals models')).toHaveValue('6')
  })

  test('keeps reserve counts, the battle scoreboard and phase control readable at double text size', async ({ page }) => {
    await signUp(page, 'Large text battle')
    const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty' })
    await addUnit(page, 'Immortals')
    await practiceBattle(page, roster)
    await doubleText(page)
    const reserves = await openSetup(page, 'reserves')
    await expect(reserves).toContainText('reserve points')
    const outside = await reserves.evaluate((section) => {
      const bounds = section.getBoundingClientRect()
      return [...section.querySelectorAll('.chip')].some((chip) => chip.getBoundingClientRect().right > bounds.right + 1)
    })
    expect(outside).toBe(false)
    await closeSetup(reserves)
    await startBattle(page)
    const end = page.getByRole('button', { name: 'End the command phase' })
    await expect(end).toBeVisible()
    const unreadable = await page.locator('[data-scoreboard]').evaluate((board) => {
      const title = board.querySelector('h1')!.getBoundingClientRect()
      const covered = [...board.querySelectorAll('.figure')].some((figure) => {
        const bounds = figure.getBoundingClientRect()
        return bounds.left < title.right && title.left < bounds.right && bounds.top < title.bottom && title.top < bounds.bottom
      })
      const button = [...document.querySelectorAll('[data-turn-control] button')].find(
        (candidate) => candidate.textContent === 'End the command phase',
      )!
      return { covered, clipped: button.scrollWidth > button.clientWidth }
    })
    expect(unreadable).toEqual({ covered: false, clipped: false })
  })

  test('keeps simulator units, weapon headings and result figures apart at double text size', async ({ page }) => {
    await page.goto('/simulator')
    await page.waitForLoadState('networkidle')
    await doubleText(page)
    await chooseCombatUnit(page, 'Attacker', 'Necrons', 'Immortals')
    await chooseCombatUnit(page, 'Defender', 'Space Marines', 'Intercessor Squad')
    const labels = page.locator('p.eyebrow', { hasText: /^Range$/ }).filter({ visible: true })
    await expect(labels.first()).toBeVisible()
    const headingsOverlap = await labels.evaluateAll((ranges) =>
      ranges.some((range) => {
        const cells = [...range.parentElement!.parentElement!.children].map((cell) => {
          const text = document.createRange()
          text.selectNodeContents(cell.querySelector('p')!)
          return text.getBoundingClientRect()
        })
        return cells.some((cell, at) => {
          const next = cells[at + 1]
          return next !== undefined && cell.right > next.left && cell.top < next.bottom && next.top < cell.bottom
        })
      }),
    )
    expect(headingsOverlap).toBe(false)
    await screenshot(page, 'simulator-large-text-controls.png')
    await expect.poll(() => new URL(page.url()).searchParams.get('s')).not.toBeNull()
    const summary = page.locator('[data-results-summary]')
    await expect(summary.locator('[data-combat-wipe]').first()).toContainText('%')
    await openCombatBreakdown(page)
    const figuresOverlap = await summary.evaluate((element) =>
      [...element.querySelectorAll('[data-result-numbers]')].some((row) => {
        const figures = [...row.children].map((child) => {
          const text = document.createRange()
          text.selectNodeContents(child)
          return text.getBoundingClientRect()
        })
        return figures.some((figure, at) =>
          figures
            .slice(at + 1)
            .some(
              (other) => figure.left < other.right && other.left < figure.right && figure.top < other.bottom && other.top < figure.bottom,
            ),
        )
      }),
    )
    expect(figuresOverlap).toBe(false)
  })

  test('keeps the account menu on screen at double text size', async ({ page }) => {
    await page.goto('/battles')
    await page.waitForLoadState('networkidle')
    await doubleText(page)
    await page.locator('[data-mobile-app-header]').getByRole('button', { name: 'Account menu' }).click()
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem', { name: 'Sign in' })).toBeVisible()
    const outside = await menu.evaluate((element) => {
      const bounds = element.getBoundingClientRect()
      return bounds.left < 0 || bounds.right > innerWidth
    })
    expect(outside).toBe(false)
  })

  test('keeps page tabs inside the screen at double text size, scrolled to the current one', async ({ page }) => {
    await signUp(page, 'Tabs')
    await page.goto('/')
    await page.locator('[data-mobile-app-header]').getByRole('button', { name: 'Account menu for Tabs' }).click()
    await page.getByRole('menuitem', { name: 'My profile' }).click()
    await expect(page.getByRole('tab', { name: 'Collection' })).toBeVisible()
    await doubleText(page)
    await expectNoPageOverflow(page)

    await page.addInitScript(() =>
      addEventListener('DOMContentLoaded', () =>
        document.head.append(Object.assign(document.createElement('style'), { textContent: 'html { font-size: 200% }' })),
      ),
    )
    await page.goto('/rosters?view=discover&source=tournament')
    await expect(page.getByRole('navigation', { name: 'Rosters' }).getByRole('link', { name: 'Discover' })).toBeInViewport({
      ratio: 0.99,
    })
  })
})
