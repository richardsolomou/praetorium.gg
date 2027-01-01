import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { type Browser, chromium, expect, type Locator, type Page } from '@playwright/test'
import { necronsOfficial } from '../src/core/rosterText.necrons.fixture'
import { SCREENSHOT_SCALE, screenshotSizesJson } from '../src/client/features/docs/screenshotSizes'
import { isEntryPoint } from './lib/entryPoint'
import { PREVIEW_EMAIL, PREVIEW_PASSWORD } from './seedPreview'

const DIRECTORY = 'src/client/features/docs/screenshots'

type Shoot = (name: string, frame: Locator, highlight?: Locator, clipHeight?: number) => Promise<void>

const press = (button: Locator, arrived: Locator) =>
  expect(async () => {
    if (await arrived.isVisible()) return
    await button.click({ timeout: 4_000 })
    await expect(arrived).toBeVisible({ timeout: 6_000 })
  }).toPass({ timeout: 45_000 })

async function signUp(page: Page, name = 'Aurelia') {
  const { origin } = new URL(page.url())
  const account = { name, email: `docs-${crypto.randomUUID()}@example.test`, password: 'correct-horse-battery' }
  const response = await page.request.post(`${origin}/api/auth/sign-up/email`, { data: account, headers: { origin } })
  if (!response.ok()) throw new Error(`Signing up failed with HTTP ${response.status()}`)
}

/** Addresses in a picture read as the public site's, not the dev server's. */
const publicAddress = (input: Locator) =>
  input.evaluate((element) => {
    const field = element as HTMLInputElement
    field.value = field.value.replace(/^https?:\/\/[^/]+/, 'https://praetorium.gg')
  })

/** Pictures of wide screens, each taken as a phone shows it so that its words can be read there. */
const PICTURES: Record<string, (page: Page, shoot: Shoot) => Promise<void>> = {
  setup: async (page, shoot) => {
    await page.goto('/rosters/new')
    const bar = page.locator('[data-slot="roster-setup-bar"]')
    await press(
      page.getByRole('button', { name: 'Build Space Marines', exact: true }).first(),
      bar.getByRole('button', { name: /^Faction: / }),
    )
    await shoot('build-an-army-setup', page.locator('main'), bar, 260)
  },
  battle: async (page, shoot) => {
    await signUp(page)
    await page.goto('/battles')
    const checklist = page.locator('[data-setup-checklist] ul').first()
    const newBattle = page.getByRole('dialog', { name: 'New battle', exact: true })
    // A player with no roster finds it in the page's menu.
    const item = page.getByRole('menuitem', { name: 'New battle', exact: true })
    await press(page.getByRole('button', { name: 'More for battles' }), item)
    await press(item, newBattle)
    await press(newBattle.getByRole('button', { name: 'Open battle', exact: true }), checklist)
    await shoot('track-a-battle-new-battle', checklist)
  },
  simulator: async (page, shoot) => {
    await page.goto('/simulator')
    const results = page.locator('[data-results-summary]')
    await press(
      page.getByRole('button', { name: 'Try an example', exact: true }),
      page.locator('[data-combat-member="Lieutenant"]').first(),
    )
    await expect(results).toContainText('%', { timeout: 20_000 })
    for (const details of await page.locator('[data-manual-modifiers], [data-combat-buffs]').all())
      if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) await details.locator('summary').first().click()
    await page.getByRole('tab', { name: /^Shooting/ }).click()
    await shoot(
      'compare-loadouts-modifiers',
      page.locator('[data-manual-modifiers]'),
      page.getByRole('tablist', { name: 'Attack modifiers' }),
      440,
    )
    await shoot('compare-loadouts-calculation-uses', page.getByRole('region', { name: 'Applied modifiers', exact: true }))
    await results.locator('details').evaluate((element) => ((element as HTMLDetailsElement).open = true))
    await expect(results.getByText('Combined', { exact: true }).first()).toBeVisible({ timeout: 20_000 })
    await shoot('compare-loadouts-breakdown', results, undefined, 450)
  },
  imports: async (page, shoot) => {
    // The dialog fills a phone's screen, so a shorter one keeps its buttons near what they act on.
    await page.setViewportSize({ width: 480, height: 800 })
    await signUp(page)
    await page.goto('/rosters')
    const dialog = page.getByRole('dialog').filter({ has: page.getByLabel('Roster text') })
    await press(page.getByRole('button', { name: 'Import roster', exact: true }).first(), dialog)
    const open = page.getByRole('dialog').first()
    const accept = open.getByRole('button', { name: 'Import pasted roster', exact: true })
    // A made-up unit, and an Enhancement from a detachment the list didn't take.
    const mistakes = necronsOfficial
      .replace('Enhancements: Murdermind', 'Enhancements: Veil of Darkness')
      .replace('CHARACTERS', 'BATTLELINE\n\nCanoptek Gardener (90 Points)\n  • 10x Canoptek Gardener\n\nCHARACTERS')
    await open.getByLabel('Roster text').fill(mistakes)
    await open.getByLabel('Roster text').evaluate((element) => {
      element.blur()
      element.scrollTop = 0
    })
    await shoot('import-a-roster-paste', open, accept)
    await press(accept, open.getByRole('button', { name: 'Import anyway', exact: true }))
    await shoot('import-a-roster-shortfall', open, open.getByRole('button', { name: 'Import anyway', exact: true }))
    await open.getByRole('button', { name: 'Edit pasted text', exact: true }).click()
    await open.getByLabel('Roster text').fill(necronsOfficial)
    await press(accept, open.locator('[data-import-figure="current"]'))
    await shoot('import-a-roster-review', open, open.locator('[data-import-figure="current"]'))
  },
  account: async (page, shoot) => {
    await signUp(page)
    await page.goto('/profile')
    const setUp = page.getByRole('button', { name: 'Set up authenticator' })
    await expect(setUp).toBeEnabled({ timeout: 30_000 })
    await shoot('account-two-factor', page.locator('#sign-in-methods'), setUp)
    const calendar = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Calendar', exact: true }) })
    const copy = calendar.getByRole('button', { name: 'Copy link' })
    await press(calendar.getByRole('button', { name: 'Get calendar link' }), copy)
    await publicAddress(calendar.getByLabel('Calendar link'))
    await shoot('calendar-link', calendar, copy)
  },
  search: async (page, shoot) => {
    await page.goto('/')
    const search = page.getByPlaceholder('Search everything…')
    await press(page.getByRole('button', { name: 'Search Praetorium', exact: true }).filter({ visible: true }).first(), search)
    await search.fill('bolt rifle')
    const dialog = page.getByRole('dialog').first()
    await expect(dialog.getByText(/^Matches/).nth(1)).toBeVisible({ timeout: 30_000 })
    await shoot('search-results', dialog, dialog.getByText(/^Matches/).nth(1), 520)
  },
  notifications: async (page, shoot) => {
    const name = `Brannoc ${crypto.randomUUID().slice(0, 8)}`
    await signUp(page, name)
    const friend = await page
      .context()
      .browser()!
      .newPage({ baseURL: new URL(page.url()).origin })
    await friend.goto('/privacy')
    await signUp(friend)
    await friend.goto('/friends')
    const found = friend.locator(`[data-person="${name}"]`)
    await expect(async () => {
      if (await friend.getByText('Sent requests').isVisible()) return
      await friend.getByPlaceholder('Search by account name').fill('')
      await friend.getByPlaceholder('Search by account name').fill(name)
      await found.getByRole('button', { name: 'Add friend' }).click({ timeout: 4_000 })
      await expect(friend.getByText('Sent requests')).toBeVisible({ timeout: 4_000 })
    }).toPass({ timeout: 45_000 })
    await friend.close()
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/privacy')
    const bell = page.getByRole('button', { name: 'Notifications, 1 unread notification' })
    await shoot('notifications-bell', page.locator('aside').filter({ has: bell }), bell)
    const panel = page.locator('[data-slot="popover-content"]')
    const read = panel.getByRole('button', { name: 'Mark all read' })
    await press(bell, read)
    await shoot('notifications-panel', panel, read)
  },
  events: async (page, shoot) => {
    const { origin } = new URL(page.url())
    const signedIn = await page.request.post(`${origin}/api/auth/sign-in/email`, {
      data: { email: PREVIEW_EMAIL, password: PREVIEW_PASSWORD },
      headers: { origin },
    })
    if (!signedIn.ok()) throw new Error(`Signing in failed with HTTP ${signedIn.status()}`)
    await page.goto('/groups/preview-group')
    const group = page.locator('main')
    await shoot('groups-page', page.locator('[data-standings]'))
    const newBattle = page.getByRole('dialog', { name: 'New battle', exact: true })
    const groupGames = newBattle.getByRole('group', { name: 'Or start a group game' })
    // Its placeholder has the same name and goes as the dialog arrives.
    await press(group.getByRole('button', { name: 'New battle', exact: true }), groupGames)
    await shoot('groups-new-game', newBattle, groupGames, 760)
    await page.goto('/groups/preview-group#fixtures')
    const league = page.locator('[data-group-league]')
    await shoot('groups-round-robin', league, league.getByRole('button', { name: 'Start battle', exact: true }))
    await page.goto('/groups/preview-group-elimination#fixtures')
    const game = page.locator('[data-own-game]')
    await shoot('groups-last-list-standing', game, game.getByRole('button', { name: 'Choose your list', exact: true }))
  },
}

async function capture(browser: Browser, origin: string, key: string) {
  const page = await browser.newPage({
    baseURL: origin,
    viewport: { width: 480, height: 1400 },
    deviceScaleFactor: SCREENSHOT_SCALE,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(20_000)
  await page.goto('/privacy')
  await PICTURES[key]!(page, async (name, frame, highlight, clipHeight) => {
    await frame.scrollIntoViewIfNeeded()
    // A dialog and the side menu have room of their own; anything else would sit flush against the picture's edge.
    await frame.evaluate((element) => {
      if (!element.matches('[role="dialog"], aside')) (element as HTMLElement).style.padding = '12px'
    })
    await highlight?.evaluate((element) => element.setAttribute('data-docs-highlight', ''))
    const height = clipHeight && (await frame.evaluate((element) => (element as HTMLElement).style.maxHeight))
    if (clipHeight)
      await frame.evaluate(
        (element, limit) => Object.assign((element as HTMLElement).style, { maxHeight: `${limit}px`, overflow: 'hidden' }),
        clipHeight,
      )
    await frame.screenshot({
      path: `${DIRECTORY}/${name}.png`,
      animations: 'disabled',
      caret: 'hide',
      style:
        '[data-docs-highlight] { outline: 2px solid var(--color-parchment) !important; outline-offset: 3px !important; } [data-sonner-toaster], [data-native-app-tabs] { display: none !important; }',
    })
    if (clipHeight)
      await frame.evaluate((element, was) => Object.assign((element as HTMLElement).style, { maxHeight: was, overflow: '' }), height)
    await highlight?.evaluate((element) => element.removeAttribute('data-docs-highlight'))
  })
}

if (isEntryPoint(import.meta.url)) {
  const [origin, ...keys] = process.argv.slice(2)
  if (!origin) throw new Error(`Usage: tsx scripts/captureDocs.ts <dev server address> [${Object.keys(PICTURES).join('|')}…]`)
  const browser = await chromium.launch()
  const results = await Promise.allSettled(
    (keys.length ? keys : Object.keys(PICTURES)).map((key) =>
      capture(browser, new URL(origin).origin, key).catch((error: unknown) => {
        throw new Error(`${key}: ${String(error).slice(0, 400)}`)
      }),
    ),
  )
  await browser.close()
  const files = readdirSync(DIRECTORY).filter((file) => file.endsWith('.png'))
  writeFileSync(
    `${DIRECTORY}/sizes.json`,
    screenshotSizesJson(files.map((file) => [file.slice(0, -'.png'.length), readFileSync(`${DIRECTORY}/${file}`)])),
  )
  for (const result of results) if (result.status === 'rejected') console.error(result.reason)
  if (results.some((result) => result.status === 'rejected')) process.exitCode = 1
}
