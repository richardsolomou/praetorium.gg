import { expect, test, type Page } from './test'
import {
  befriend,
  seededRoster,
  followLink,
  setupBattle,
  NECRON_UNITS,
  signInAsPreview,
  signUp,
  uniqueName,
  expectNoPageOverflow,
  PHONE,
  scoreboard,
  retryUntilVisible,
  practiceBattle,
} from './account'
import { productSql, battleIdFor } from './storage'
import { NATIVE_BROWSER_BRIDGE_SCRIPT } from './native.harness'
import { PREVIEW_ALLY_NAME, PREVIEW_OPPONENT_NAME, PREVIEW_PLAYER_NAME, PREVIEW_RIVAL_NAME } from '../scripts/lib/previewPeople'
import { screenshot } from './screenshots'

/** Dates a battle ahead of the public battles other tests play meanwhile, in its summary too, which the feed orders by. */
async function dateAhead(token: string, minutes: number) {
  const id = await battleIdFor(token)
  const at = Date.now() + minutes * 60 * 1000
  await productSql`UPDATE battles SET created_at = ${at} WHERE id = ${id}`
  await productSql`UPDATE battle_summaries SET at = ${at} WHERE battle_id = ${id}`
}

/**
 * Opens the signed-out home page with a preview battle as its hero, the most recent public battle,
 * reloaded past the public feed's short hold.
 */
async function featurePreviewBattle(page: Page, token: string) {
  await dateAhead(token, 60)
  await expect(async () => {
    await page.goto('/')
    await expect(page.locator('[data-home-featured]')).toHaveAttribute('href', `/battles/${token}`, { timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

test('shows the faction icon for an unqualified frozen army', async ({ page }) => {
  await signUp(page, uniqueName('Historical faction'))
  await dateAhead('preview-casual-incursion', 30)
  const battle = page.locator('[data-battle-shelf="Public games"] a[href="/battles/preview-casual-incursion"]')
  const mark = battle.locator('[data-faction-mark="space-marines"]').first()
  await expect(async () => {
    await page.goto('/battles?view=public')
    await expect(battle).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(mark).toBeVisible()
    await expect(mark).toHaveCSS('mask-image', /faction-icons\/space-marines/)
    expect((await page.request.get('/api/faction-icons/space-marines')).ok()).toBe(true)
    await battle.scrollIntoViewIfNeeded()
    await screenshot(page, `historical-battle-faction-${width}.png`)
  }
})

test('asks a signed-in player whose provider supplied no name to choose one', async ({ page }) => {
  const { email } = await signUp(page, uniqueName('Nameless'))
  await productSql`UPDATE "user" SET name = '' WHERE email = ${email}`
  await page.goto('/')

  const prompt = page.getByRole('dialog', { name: 'Choose a display name' })
  await expect(prompt).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(prompt).toBeVisible()
  await screenshot(page, 'home-nameless-prompt.png')

  await prompt.getByRole('textbox', { name: 'Display name' }).fill('Castellan')
  await prompt.getByRole('button', { name: 'Save name' }).click()
  await expect(prompt).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Account menu for Castellan' })).toBeVisible()
})

test('offers a secondary account-creation button below sign-in', async ({ page }) => {
  await page.goto('/sign-in?next=%2Frosters')
  const switchAccount = page.getByRole('button', { name: 'I need an account' })
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(switchAccount).toBeVisible()
    const switchBounds = await switchAccount.boundingBox()
    const signInBounds = await page.locator('form').getByRole('button', { name: 'Sign in', exact: true }).boundingBox()
    expect(switchBounds!.y).toBeGreaterThan(signInBounds!.y + signInBounds!.height)
    expect(switchBounds!.width).toBeLessThan(signInBounds!.width)
    await screenshot(page, `sign-in-account-switch-${width}.png`)
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  await switchAccount.click()
  await expect(page.getByRole('heading', { name: 'Join Praetorium' })).toBeVisible()
  await expect(page.getByLabel('Your name')).toBeVisible()
  await expect(page).toHaveURL('/sign-in?next=%2Frosters')

  await page.getByRole('button', { name: 'I already have an account' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible()
  await expect(page.getByLabel('Your name')).toHaveCount(0)
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expectNoPageOverflow(page)
  }
})

/**
 * The home page is the front door for both kinds of visitor.
 *
 * A player who already has games opens it to get back to them; somebody who has
 * never signed in sees only public activity, so a practice battle stays off it.
 */
test('shows active practice battles to their player but not visitors', async ({ page, browser }) => {
  const name = uniqueName('Watcher')
  await signUp(page, name)
  // A battle is listed once every army is in.
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Watcher army' })
  const battleUrl = await practiceBattle(page, roster)

  await page.goto('/')
  const battlePath = new URL(battleUrl).pathname
  // Set up but not begun, so nothing says a game is on yet and the roster still leads.
  await expect(page.locator('[data-home-band]')).toContainText('Watcher army')
  await expect(page.locator('[data-live-game]')).toHaveCount(0)
  await expect(page.locator('[data-battle-shelf="In progress"] a')).toHaveAttribute('href', battlePath)

  const visitor = await browser.newContext()
  const guest = await visitor.newPage()
  try {
    await guest.goto('/')
    await expect(guest.getByRole('main').locator(`a[href="${battlePath}"]`)).toHaveCount(0)
  } finally {
    await visitor.close()
  }
})

test('explains how it works before public activity and opens an account-free matchup', async ({ page }) => {
  await page.goto('/')

  const features = page.locator('[data-home-features]')
  for (const name of [
    'Optimize your wargear',
    'Tournament lists',
    'Points updates',
    'Your collection',
    'Play your way',
    'Ability reminders',
    'Replay and record',
    'Friends and groups',
    'King of the Colosseum',
  ]) {
    await expect(features.getByRole('heading', { name, exact: true })).toBeVisible()
  }
  const steps = page.getByRole('region', { name: 'From list to final score' })
  const activity = page.locator('[data-battle-shelf="Public games"], [data-public-empty]')
  expect((await steps.boundingBox())!.y).toBeLessThan((await activity.boundingBox())!.y)
  await steps.getByRole('link', { name: /Test your matchups/ }).click()

  await expect(page).toHaveURL('/simulator')
  await expect(page.getByRole('heading', { name: 'Combat simulator', exact: true })).toBeVisible()
})

test('each home page action a visitor takes opens its tool without an account', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: /Test your matchups/ })).toHaveAttribute('href', '/simulator')
  await expect(page.getByRole('link', { name: 'Browse factions' })).toHaveAttribute('href', '/factions')
  await followLink(page.getByRole('link', { name: 'Discover armies', exact: true }), /\/rosters\?view=discover/)
  await expect(page.getByRole('heading', { name: 'Recent activity' })).toBeVisible()
  await page.goto('/')
  await followLink(page.getByRole('link', { name: 'Build an army', exact: true }), '/rosters/new')
  await expect(page.getByRole('heading', { name: 'New roster', exact: true })).toBeVisible()

  await page.goto('/')
  await followLink(page.getByRole('link', { name: 'Try importing a list' }), /\/rosters/)
  await expect(page.getByRole('dialog', { name: 'Import roster', exact: true })).toBeVisible()

  await page.goto('/')
  await followLink(page.getByRole('link', { name: 'Create an account', exact: true }).first(), /\/sign-in/)
  await expect(page.getByRole('heading', { name: 'Join Praetorium' })).toBeVisible()
})

test.describe('the featured battle', () => {
  test.describe.configure({ mode: 'default' })

  test('the home page fits a phone at both signed-out and signed-in widths', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await featurePreviewBattle(page, 'preview-casual-doubles')
    await expectNoPageOverflow(page)

    const featuredBattle = page.locator('[data-home-featured]')
    for (const [first, second] of [
      [PREVIEW_PLAYER_NAME, PREVIEW_ALLY_NAME],
      [PREVIEW_OPPONENT_NAME, PREVIEW_RIVAL_NAME],
    ]) {
      const firstName = featuredBattle.getByText(first, { exact: true })
      const secondName = featuredBattle.getByText(second, { exact: true })
      await expect(firstName).toBeVisible()
      await expect(secondName).toBeVisible()
      expect((await secondName.boundingBox())!.y).toBeGreaterThan((await firstName.boundingBox())!.y)
    }

    await signUp(page, uniqueName('Narrow'))
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expectNoPageOverflow(page)
  })

  test('a finished featured battle omits the repeated result', async ({ page }) => {
    await featurePreviewBattle(page, 'preview-casual-finished')
    const featured = page.locator('[data-home-featured]')
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(featured).toHaveAttribute('href', '/battles/preview-casual-finished')
      await expect(featured.getByText('35', { exact: true })).toBeVisible()
      await expect(featured).not.toContainText('wins')
      await featured.scrollIntoViewIfNeeded()
      await screenshot(page, `finished-featured-battle-${width}.png`)
    }
  })
})

test('offers native notification permission in the notifications panel and retries device setup', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.addInitScript({
    content: `window.ReactNativeWebView = {
      postMessage(message) {
        const request = JSON.parse(message);
        if (request.type !== 'native-push') return;
        const fail = request.prompt && localStorage.getItem('e2e-push-fail-once') === 'true';
        if (request.prompt) localStorage.setItem('e2e-push-granted', 'true');
        if (fail) localStorage.removeItem('e2e-push-fail-once');
        const answer = fail
          ? { status: 'unavailable' }
          : localStorage.getItem('e2e-push-granted') === 'true'
            ? { status: 'granted', token: 'ExponentPushToken[e2e-device]', platform: 'ios' }
            : { status: 'undetermined' };
        queueMicrotask(() => window.dispatchEvent(new CustomEvent('praetorium-native-push', {
          detail: { id: request.id, ...answer }
        })));
      }
    };
    ${NATIVE_BROWSER_BRIDGE_SCRIPT}`,
  })
  await signUp(page, uniqueName('Notified'))
  await page.goto('/profile')
  await expect(page.getByText('Notifications on your phone')).toHaveCount(0)
  await expect(page.getByRole('switch', { name: 'Send notifications to my devices' })).toHaveCount(0)
  await page.goto('/')

  const offer = page.getByRole('region', { name: 'Turn on notifications' })
  const bell = page.locator('[data-mobile-app-header] [data-notifications-button]')
  const openPanel = () => retryUntilVisible(page.getByText('Nothing new'), () => bell.click())
  await openPanel()
  await expect(offer.getByRole('button', { name: 'Allow notifications' })).toBeVisible()
  await expectNoPageOverflow(page)
  await screenshot(page, 'home-notification-offer.png')

  await offer.getByRole('button', { name: 'Not now' }).click()
  await page.reload()
  await openPanel()
  await expect(offer).toHaveCount(0)

  await page.evaluate(() => {
    localStorage.removeItem('praetorium-notifications-dismissed')
    localStorage.setItem('e2e-push-fail-once', 'true')
  })
  await page.reload()
  await openPanel()
  await offer.getByRole('button', { name: 'Allow notifications' }).click()
  await expect(offer.getByRole('button', { name: 'Retry notifications' })).toBeVisible()
  await expect(offer.getByText('This device could not be set up for notifications.')).toBeVisible()
  await screenshot(page, 'home-notification-retry.png')
  await offer.getByRole('button', { name: 'Retry notifications' }).click()
  await expect(offer).toHaveCount(0)
  await page.goto('/profile')
  await expect(page.getByText('Notifications on your phone')).toHaveCount(0)
  await expect(page.getByRole('switch', { name: 'Send notifications to my devices' })).toHaveCount(0)
})

test('a new player starts a roster from its faction on Home, and Home then leads with it', async ({ page }) => {
  await signUp(page, uniqueName('Starter'))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'What do you play?' })).toBeVisible()
  await screenshot(page, 'home-new-player.png')
  await retryUntilVisible(page.getByLabel('List name'), () =>
    page.getByRole('button', { name: 'Build Necrons', exact: true }).click({ timeout: 1_000 }),
  )

  await page.goto('/')
  const band = page.locator('[data-home-band="roster"]')
  await expect(band).toContainText('Necrons')
  // There is nothing in it to play yet.
  await expect(band.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0)
  await followLink(band.getByRole('link', { name: 'Open roster', exact: true }), /\/rosters\/[^/]+/)
})

test('Battles asks a player with no roster for one first', async ({ page }) => {
  await signUp(page, uniqueName('Idle'))
  await page.goto('/battles')
  await expect(page.getByRole('heading', { name: 'Battles start with a roster' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'New battle', exact: true })).toHaveCount(0)
  await expect(page.locator('[data-battle-shelf="Public games"]')).toBeVisible()
  await screenshot(page, 'home-no-active-game.png')
})

test('Home opens on the game being played, and the navigation says so on every page', async ({ page }) => {
  await signInAsPreview(page)
  await expect(page.locator('[data-home-band="game"]').getByRole('link', { name: 'Resume game', exact: true })).toBeVisible()
  await expect(page.locator('[data-web-app-chrome] [data-live-game]')).toBeVisible()
  await page.setViewportSize(PHONE)
  await page.goto('/factions')
  await expect(page.getByRole('navigation', { name: 'Application sections' }).locator('[data-live-game]')).toBeVisible()
})

test('a roster is played from its row and from Home', async ({ page }) => {
  await signUp(page, uniqueName('Row player'))
  const roster = await seededRoster(page, {
    faction: 'Necrons',
    detachment: 'Awakened Dynasty',
    name: 'Row army',
    picks: [NECRON_UNITS.Immortals],
  })
  await page.goto('/')
  await expect(page.locator('[data-home-band="roster"]').getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await page.goto('/rosters')
  await page.getByRole('button', { name: `Play ${roster}`, exact: true }).click()
  await expect(page).toHaveURL(/\/battles\/[^/]+$/)
  await expect(page.locator('[data-panel][data-side="0"]')).toContainText(roster)
})

test('a finished battle against a friend opens their battles together', async ({ browser }) => {
  const hostContext = await browser.newContext()
  const guestContext = await browser.newContext()
  const host = await hostContext.newPage()
  const guest = await guestContext.newPage()
  try {
    await signUp(guest, uniqueName('Guest'))
    const guestRoster = await seededRoster(guest, { faction: 'Death Guard', detachment: 'Shamblerot Vectorium', name: 'Guest list' })
    await signUp(host, uniqueName('Host'))
    const hostRoster = await seededRoster(host, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Host list' })

    await befriend(host, guest)
    const played = await setupBattle(host, guest, { hostRoster, guestRoster })
    await host.getByRole('button', { name: 'Battle options' }).click()
    await host.getByRole('menuitem', { name: 'Concede battle' }).click()
    await host.getByRole('alertdialog').getByRole('button', { name: 'Concede battle' }).click()
    await expect(scoreboard(host).getByRole('heading')).toContainText('wins by concession')
    await host.getByRole('link', { name: 'Your battles together' }).click()
    await expect(host.locator('[data-head-to-head]')).toBeVisible()
    await expect(host.locator('[data-battle-history]').locator(`a[href="${new URL(played).pathname}"]`)).toHaveCount(1)
  } finally {
    await Promise.all([hostContext.close(), guestContext.close()])
  }
})

/**
 * Choosing a faction navigates, so the table it opens has an address to send.
 *
 * The control is a combobox rather than component state for exactly this reason,
 * and only a browser can prove the choice reaches the URL and the table. The open
 * is retried because this is the first interaction after a navigation, and a click
 * that lands before hydration is swallowed rather than failing.
 */
test('the leaderboard gives each faction table an address', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.goto('/leaderboard')
  await expect(page.locator('h1').first()).toHaveText('Leaderboard')
  await expectNoPageOverflow(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  const chooser = page.getByRole('combobox', { name: 'Faction' })
  await retryUntilVisible(page.getByRole('option').first(), () => chooser.click())

  // Whichever faction the seeded battles produced: the list is what has been played.
  const faction = page.getByRole('option').nth(1)
  const name = ((await faction.textContent()) ?? '').trim()
  await faction.click()

  await expect(page).toHaveURL(/\/leaderboard\?faction=/)
  await expect(page.locator('[data-standings] h2')).toContainText(name)
})

/**
 * A profile answers a visitor with no account, and only with battles they may watch.
 *
 * The page is reached from the leaderboard. Only a browser proves the whole chain: the
 * row links to the profile, the profile renders signed out, and its record is folded
 * rather than empty.
 */
test('a signed-out visitor opens a player profile from the leaderboard', async ({ page }) => {
  await page.goto('/leaderboard')
  const first = page.locator('[data-standing] a').first()
  // Scoped to the name span: the avatar draws an initial inside the same link.
  const name = ((await first.locator('.truncate').first().textContent()) ?? '').trim()
  await first.click()

  // The leader may be an administrator or supporter, whose badge follows the name inside the heading.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(new RegExp(`^${RegExp.escape(name)}`, 'i'))
  // The record is the tab a profile opens on, so it is on screen without a click.
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Record')
  await expect(page.locator('[data-service-record]')).toContainText('Service record')
  await expect(page.locator('[data-rankings]')).toContainText('Everyone')
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await page.setViewportSize({ width: 1440, height: 900 })

  // The panel is controlled by the address, so a tab click before hydration moves nothing.
  await followLink(page.getByRole('tab', { name: /battles/i }), /tab=battles/)
  await expect(page.locator('[data-battle-shelf]')).toBeVisible()
})
