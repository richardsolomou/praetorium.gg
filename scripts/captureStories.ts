import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium, expect, type Locator, type Page } from '@playwright/test'
import { SCREENSHOT_SCALE, screenshotSizesJson } from '../src/client/features/docs/screenshotSizes'
import { isEntryPoint } from './lib/entryPoint'
import { PREVIEW_EMAIL, PREVIEW_PASSWORD } from './seedPreview'

const DIRECTORY = 'src/client/features/changes/screenshots'

/** Presses until the page has hydrated enough to answer. */
const press = (button: Locator, arrived: () => Promise<unknown>) =>
  expect(async () => {
    await button.click({ timeout: 5_000 })
    await arrived()
  }).toPass({ timeout: 60_000 })

/** The seeded player, whose groups, tournaments and battles name only sample players. */
async function signIn(page: Page, origin: string) {
  const data = { email: PREVIEW_EMAIL, password: PREVIEW_PASSWORD }
  const signedIn = await page.request.post(`${origin}/api/auth/sign-in/email`, { data, headers: { origin } })
  if (!signedIn.ok()) throw new Error(`Signing in failed with HTTP ${signedIn.status()}; run the preview seed first`)
}

const SEEDED_ROSTER = '/rosters/preview-necrons-cursed-skyshroud'

/** Each story's one part of a screen, by slug. Keep a step only while its screen looks as the story says. */
const STORY_FRAMES: Record<string, (page: Page, origin: string) => Promise<Locator>> = {
  // A visitor's own list, so it takes no account.
  'plan-reserves': async (page, origin) => {
    await page.goto(`${origin}/rosters/new`)
    const add = page.getByRole('button', { name: 'Add units', exact: true })
    await press(page.getByRole('button', { name: 'Build Space Marines', exact: true }).first(), () => add.waitFor({ timeout: 15_000 }))
    const picker = page.getByRole('dialog', { name: 'Add units' })
    await press(add, () => picker.waitFor({ timeout: 5_000 }))
    for (const unit of ['Intercessor Squad', 'Terminator Squad', 'Redemptor Dreadnought', 'Rhino']) {
      await picker.getByLabel('Add a unit').fill(unit)
      await picker
        .getByRole('button', { name: `Add ${unit}`, exact: true })
        .first()
        .click()
    }
    await picker.getByRole('button', { name: 'Close', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Plan reserves', exact: true })
    await press(page.getByRole('button', { name: 'Roster actions', exact: true }), async () => {
      await page.getByRole('menuitem', { name: 'Plan reserves', exact: true }).click({ timeout: 5_000 })
      await dialog.waitFor({ timeout: 5_000 })
    })
    for (const [unit, start] of [
      ['Intercessor Squad', 'Embarked in Rhino'],
      ['Terminator Squad', 'Deep strike'],
      ['Redemptor Dreadnought', 'Strategic reserves'],
    ]) {
      if (start!.startsWith('Embarked in')) {
        await dialog.getByRole('button', { name: `${start!.replace('Embarked', 'Embark')}: ${unit}`, exact: true }).click()
        await dialog.getByRole('group', { name: start, exact: true }).waitFor()
        continue
      }
      const move = { name: `Move ${unit}`, exact: true }
      await dialog.getByRole('button', move).click()
      await page.getByRole('menuitemradio', { name: start, exact: true }).click()
      await expect(dialog.getByRole('region', { name: start, exact: true }).getByRole('button', move)).toBeFocused()
    }
    // It fills a phone's screen, so one as tall as its choices leaves no gap under them.
    await page.setViewportSize({ width: 520, height: 612 })
    return dialog
  },
  'combat-patrol': async (page, origin) => {
    await page.goto(`${origin}/rosters/new`)
    const patrols = page.getByText('1 Combat Patrol', { exact: true }).first()
    await press(page.getByText('Strike Force', { exact: true }).first(), async () => {
      await page.getByText('Combat Patrol', { exact: true }).first().click({ timeout: 5_000 })
      await patrols.waitFor({ timeout: 5_000 })
    })
    const units = page.locator('[data-slot="roster-units"] section').filter({ has: page.getByRole('heading', { name: /^Units/ }) })
    await press(page.getByRole('button', { name: 'Build Necrons', exact: true }).first(), () => units.waitFor({ timeout: 15_000 }))
    return units
  },
  // Shares across every list, which name no player, from the public site: a local stack starts with no tournament lists.
  'tournament-lists': async (page) => {
    await page.goto('https://praetorium.gg/rosters?view=discover&source=tournament&faction=necrons')
    const taken = page.locator('[data-most-taken]')
    await taken.getByText('Most taken units').waitFor()
    return taken.locator('..')
  },
  'start-a-battle': async (page, origin) => {
    const account = { name: 'Aurelia', email: `stories-${Date.now()}@example.test`, password: 'correct-horse-battery' }
    const signedUp = await page.request.post(`${origin}/api/auth/sign-up/email`, { data: account, headers: { origin } })
    if (!signedUp.ok()) throw new Error(`Signing up failed with HTTP ${signedUp.status()}`)
    await page.goto(`${origin}/battles`)
    const checklist = page.locator('[data-setup-checklist] ul').first()
    await press(page.getByRole('button', { name: 'New battle', exact: true }).first(), () => checklist.waitFor({ timeout: 15_000 }))
    return checklist
  },
  'damage-breakdown': async (page, origin) => {
    await page.goto(`${origin}/simulator`)
    const breakdown = page.locator('[data-results-summary] details summary')
    await press(page.getByRole('button', { name: 'Try an example', exact: true }), () => breakdown.waitFor({ timeout: 15_000 }))
    const weapons = page.getByRole('region', { name: 'Shooting by weapon', exact: true })
    await press(breakdown, () => weapons.waitFor({ timeout: 5_000 }))
    return weapons
  },
  // A list of its own, so the seeded one the other frames show keeps its units. A unit added and that version named, then
  // another added, so the pane shows what changed since the named version.
  'version-history': async (page, origin) => {
    await signIn(page, origin)
    await page.goto(`${origin}/rosters/new`)
    await press(page.getByRole('button', { name: 'Build Necrons', exact: true }).first(), () =>
      page.getByRole('button', { name: 'Add units', exact: true }).waitFor({ timeout: 15_000 }),
    )
    const pane = page.getByRole('navigation', { name: 'Version history', exact: true })
    const history = page.getByRole('button', { name: 'History', exact: true })
    const add = async (unit: string) => {
      const picker = page.getByRole('dialog', { name: 'Add units' })
      await press(page.getByRole('button', { name: 'Add units', exact: true }), () => picker.waitFor({ timeout: 5_000 }))
      await picker.getByLabel('Add a unit').fill(unit)
      await picker
        .getByRole('button', { name: `Add ${unit}`, exact: true })
        .first()
        .click()
      await picker.getByRole('button', { name: 'Close', exact: true }).click()
    }
    await add('Immortals')
    // Its menu shows once the save is stored as a version.
    const more = pane.getByRole('button', { name: 'More for Current version', exact: true })
    await press(history, () => more.waitFor({ timeout: 5_000 }))
    await more.click()
    await page.getByRole('menuitem', { name: 'Name this version', exact: true }).click()
    await pane.getByRole('textbox', { name: 'Version name', exact: true }).fill('Before the tournament')
    await pane.getByRole('textbox', { name: 'Version name', exact: true }).press('Enter')
    await pane.getByRole('button', { name: /^Before the tournament/ }).waitFor()
    // At this width the pane covers the list, so it closes before the next unit is added.
    await page.keyboard.press('Escape')
    await pane.waitFor({ state: 'hidden' })
    await add('Necron Warriors')
    await history.click()
    await expect(pane.getByRole('button', { name: /^Current version/ })).toContainText('Necron Warriors', { timeout: 15_000 })
    return pane
  },
  'customise-units': async (page, origin) => {
    await signIn(page, origin)
    await page.goto(`${origin}${SEEDED_ROSTER}`)
    const pane = page.getByRole('complementary', { name: 'Loadout', exact: true })
    await press(page.getByRole('button', { name: 'Unit actions for Skorpekh Lord', exact: true }), async () => {
      await page.getByRole('menuitem', { name: 'Customise unit', exact: true }).click({ timeout: 5_000 })
      await pane.getByRole('button', { name: 'Done', exact: true }).waitFor({ timeout: 5_000 })
    })
    // It fills a phone's screen, so this one ends after the first weapons.
    await page.setViewportSize({ width: 520, height: 700 })
    return pane
  },
  'plan-deployment': async (page, origin) => {
    await signIn(page, origin)
    await page.goto(`${origin}${SEEDED_ROSTER}`)
    const dialog = page.getByRole('dialog')
    await press(page.getByRole('button', { name: 'Roster actions', exact: true }), async () => {
      await page.getByRole('menuitem', { name: 'Plan deployment', exact: true }).click({ timeout: 5_000 })
      await dialog.waitFor({ timeout: 5_000 })
    })
    await dialog.getByRole('button', { name: /^vs Take and Hold/ }).click()
    await dialog.getByRole('button', { name: /^Plan on terrain layout A/ }).click()
    await dialog.getByRole('button', { name: 'Place all', exact: true }).click()
    return dialog
      .locator('svg[viewBox]')
      .filter({ has: page.locator('pattern, g') })
      .first()
  },
  threats: async (page, origin) => {
    await signIn(page, origin)
    await page.goto(`${origin}/tournaments/preview-tournament-swiss`)
    const minimize = page.getByRole('button', { name: 'Minimize dialog', exact: true })
    await press(page.getByText('Resume battle', { exact: true }).first(), () => minimize.waitFor({ timeout: 15_000 }))
    await minimize.click()
    await page
      .getByRole('tab', { name: 'Opponent' })
      .or(page.getByRole('button', { name: 'Opponent', exact: true }))
      .first()
      .click()
    await page.getByRole('button', { name: /^Threats from/ }).click()
    return page.locator('[data-army-threats] ul').first()
  },
  'stream-overlay': async (page, origin) => {
    await page.goto(`${origin}/battles/preview-public-live/overlay`)
    // It has no background of its own, for a stream to show through.
    await page.locator('body').evaluate((body) => (body.style.background = 'var(--color-void)'))
    return page.locator('main')
  },
  achievements: async (page, origin) => {
    await signIn(page, origin)
    const session = (await (await page.request.get(`${origin}/api/auth/get-session`)).json()) as { user: { id: string } }
    await page.goto(`${origin}/users/${session.user.id}?tab=achievements`)
    // Tall enough for every badge, so neither the header nor the tab bar covers one.
    await page.setViewportSize({ width: 520, height: 3000 })
    const badges = page
      .locator('ul')
      .filter({ has: page.locator('[data-achievement]') })
      .last()
    await badges.waitFor()
    await badges.evaluate((list) => Object.assign((list as HTMLElement).style, { maxHeight: '480px', overflow: 'hidden' }))
    return badges
  },
  'import-battles': async (page, origin) => {
    await signIn(page, origin)
    await page.goto(`${origin}/battles`)
    const dialog = page.getByRole('dialog', { name: 'Import battles', exact: true })
    await press(page.getByRole('button', { name: 'Import battles', exact: true }).first(), () => dialog.waitFor({ timeout: 5_000 }))
    return dialog.getByRole('group', { name: 'Where did you play?', exact: true })
  },
  leagues: async (page, origin) => {
    await signIn(page, origin)
    await page.goto(`${origin}/groups/preview-group?tab=league`)
    return page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'League table', exact: true }) })
      .last()
  },
  'swiss-tournaments': async (page, origin) => {
    await signIn(page, origin)
    await page.goto(`${origin}/tournaments/preview-tournament-swiss`)
    return page.getByText('Round 2', { exact: true }).last().locator('xpath=ancestor::*[.//text()="Bye"][1]')
  },
  collection: async (page, origin) => {
    await signIn(page, origin)
    await page.goto(`${origin}/collection`)
    const army = page.getByRole('region', { name: 'Astra Militarum', exact: true })
    for (const count of ['built Cadian Castellan', 'painted Cadian Castellan', 'built Lord Solar Leontus']) {
      const all = army.getByRole('button', { name: `Max ${count} models`, exact: true })
      await expect(async () => {
        if (await all.isEnabled()) await all.click({ timeout: 5_000 })
        await expect(all).toBeDisabled({ timeout: 2_000 })
      }).toPass({ timeout: 60_000 })
    }
    return army
  },
  'compare-rosters': async (page, origin) => {
    await signIn(page, origin)
    await page.goto(`${origin}/tournaments/preview-tournament-swiss`)
    const table = page.getByRole('region', { name: 'All unit matchups', exact: true })
    await press(page.getByRole('button', { name: 'Simulate against AshenOrk', exact: true }), () => table.waitFor({ timeout: 15_000 }))
    await page.getByText(/matchups · Complete$/).waitFor()
    await page.setViewportSize({ width: 520, height: 800 })
    return table
  },
}

async function captureStories(origin: string, slugs: readonly string[]) {
  mkdirSync(DIRECTORY, { recursive: true })
  const browser = await chromium.launch()
  try {
    await Promise.all(
      slugs.map(async (slug) => {
        const frame = STORY_FRAMES[slug]
        if (!frame) throw new Error(`No frame for ${slug}; the stories with one are ${Object.keys(STORY_FRAMES).join(', ')}`)
        // As narrow as a phone, so the words stay readable when What's new draws the picture on one, and tall enough to
        // keep the tab bar out of the frame.
        const page = await browser.newPage({
          viewport: { width: 520, height: 1600 },
          deviceScaleFactor: SCREENSHOT_SCALE,
          reducedMotion: 'reduce',
        })
        const element = await frame(page, origin)
        await element.evaluate((node) => {
          // A dialog brings its own, and its bands run to its edges.
          if (node.getAttribute('role') !== 'dialog') (node as HTMLElement).style.padding = '12px'
        })
        // Lets fonts, icons and a calculation in progress settle.
        await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined)
        await element.screenshot({ path: `${DIRECTORY}/${slug}.png`, animations: 'disabled', caret: 'hide' })
      }),
    )
  } finally {
    await browser.close()
  }
  const files = readdirSync(DIRECTORY).filter((file) => file.endsWith('.png'))
  writeFileSync(
    `${DIRECTORY}/sizes.json`,
    screenshotSizesJson(files.map((file) => [file.slice(0, -'.png'.length), readFileSync(`${DIRECTORY}/${file}`)])),
  )
}

if (isEntryPoint(import.meta.url)) {
  const [origin, ...slugs] = process.argv.slice(2)
  if (!origin) throw new Error('Usage: tsx scripts/captureStories.ts <dev server address> [story slug…]')
  await captureStories(new URL(origin).origin, slugs.length ? slugs : Object.keys(STORY_FRAMES))
}
