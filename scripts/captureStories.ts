import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium, expect, type Locator, type Page } from '@playwright/test'
import { SCREENSHOT_SCALE, screenshotSizesJson } from '../src/client/features/docs/screenshotSizes'
import { isEntryPoint } from './lib/entryPoint'

const DIRECTORY = 'src/client/features/changes/screenshots'

/** Presses until the page has hydrated enough to answer. */
const press = (button: Locator, arrived: () => Promise<unknown>) =>
  expect(async () => {
    await button.click({ timeout: 5_000 })
    await arrived()
  }).toPass({ timeout: 60_000 })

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
      const choice = dialog.getByRole('combobox', { name: `Where ${unit} starts`, exact: true })
      await choice.click()
      await page.getByRole('option', { name: start, exact: true }).click()
      await expect(choice).toContainText(start!)
    }
    // It fills a phone's screen, so one as tall as its choices leaves no gap under them.
    await page.setViewportSize({ width: 520, height: 560 })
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
        await element.evaluate((node) => ((node as HTMLElement).style.padding = '12px'))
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
