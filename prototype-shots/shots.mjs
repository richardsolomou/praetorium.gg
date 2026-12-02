// Screenshots for richardsolomou/richardsolomou-hedge#9: every unit, Build and View, each placement, phone and desktop.
import { createRequire } from 'node:module'
const require = createRequire('/home/coder/.t3/worktrees/praetorium.gg/t3-0d2529af-24bb7f99bde5e09f/package.json')
const { chromium } = require('@playwright/test')

const BASE = process.env.BASE ?? 'http://127.0.0.1:34385'
const OUT = process.env.OUT ?? '/tmp/wgl-shots'
const ONLY = process.env.ONLY // a width name, for a debug run
const ARMIES = [
  { faction: 'Astra Militarum', units: ['Leman Russ Battle Tank', 'Baneblade', 'Cadian Shock Troops'] },
  { faction: 'Space Marines', units: ['Redemptor Dreadnought', 'Sternguard Veteran Squad'] },
  { faction: 'Imperial Knights', units: ['Knight Paladin'] },
]
const WIDTHS = [
  { name: 'phone', width: 430 },
  { name: 'desktop', width: 1280 },
]
const PLACEMENTS = ['off', 'heading', 'beside']
// Choices taken before the screenshots, so View mode has a sponson, special, heavy and carapace weapon to label.
const PREPARE = {
  'Leman Russ Battle Tank': (page) => page.locator('[data-one-of$="wargear-3"]').getByText('2× Heavy bolter', { exact: true }).click(),
  'Cadian Shock Troops': async (page) => {
    await page.getByRole('combobox', { name: 'Swap a Lasgun' }).click()
    await page.getByRole('option', { name: 'Plasma gun' }).click()
  },
  'Sternguard Veteran Squad': (page) => page.getByRole('button', { name: 'More Heavy Bolter' }).click(),
  'Knight Paladin': (page) => page.locator('[data-one-of$="knight-paladin-wargear"]').getByText('Ironstorm missile pod', { exact: true }).click(),
}
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-')
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

async function until(check, what, timeout = 30_000) {
  const end = Date.now() + timeout
  for (;;) {
    try {
      if (await check()) return
    } catch {}
    if (Date.now() > end) throw new Error(`timed out: ${what}`)
    await sleep(300)
  }
}

async function newRoster(page, faction) {
  await page.goto(`${BASE}/rosters`)
  const dialog = page.getByRole('dialog', { name: 'Create roster' })
  await until(async () => {
    if (await dialog.isVisible()) return true
    await page.getByRole('button', { name: 'New roster', exact: true }).first().click({ timeout: 2000 })
    return false
  }, 'setup dialog')
  const search = page.getByPlaceholder('Search factions…')
  await until(async () => {
    if (await search.isVisible()) return true
    await dialog.getByRole('combobox', { name: 'Faction' }).click({ timeout: 2000 })
    return false
  }, 'faction search')
  await search.fill(faction)
  await page.getByRole('option', { name: faction, exact: true }).click()
  await dialog.getByRole('button', { name: /^Select / }).first().click()
  const dispositions = dialog.getByRole('group', { name: 'Force disposition' }).getByRole('button')
  if ((await dispositions.count()) > 1) await dispositions.first().click()
  await dialog.getByRole('button', { name: 'Create roster' }).click()
  await page.waitForURL(/\/rosters\/[^/]+$/)
}

async function addUnit(page, name) {
  const picker = page.getByLabel('Add a unit')
  await until(async () => {
    if (await picker.isVisible()) return true
    await page.getByRole('button', { name: 'Add units', exact: true }).click({ timeout: 2000 })
    return false
  }, 'unit picker')
  await picker.fill(name)
  await page.getByRole('button', { name: `Add ${name}`, exact: true }).click()
  await page.locator(`[data-unit="${name}"]`).first().waitFor()
}

async function setMode(page, mode) {
  const button = page.getByRole('group', { name: 'Roster mode' }).getByRole('button', { name: mode, exact: true })
  await button.click()
  await until(async () => (await button.getAttribute('aria-pressed')) === 'true', `mode ${mode}`)
}

async function setPlacement(page, placement) {
  await until(async () => {
    const now = await page.locator('[data-placement]').getAttribute('data-placement', { timeout: 2000 })
    if (now === placement) return true
    await page.evaluate((next) => window.prototypePlacement(next), placement)
    return false
  }, `placement ${placement}`)
  await sleep(200)
}

async function openUnit(page, name, mode) {
  await page.locator(`[data-unit="${name}"] button`).first().click()
  const loadout = page.locator('h2.rubric', { hasText: /^Loadout$/ }).locator('..')
  await loadout.last().waitFor()
  if (mode === 'Build') await page.locator('[data-one-of]').first().waitFor()
  await sleep(600)
  return loadout.last()
}

async function closeUnit(page, width) {
  if (width.name !== 'phone') return
  await page.keyboard.press('Escape')
  await sleep(500)
}

const browser = await chromium.launch()
const made = []
try {
  for (const width of WIDTHS.filter((one) => !ONLY || one.name === ONLY)) {
    for (const army of ARMIES) {
      const context = await browser.newContext({ viewport: { width: width.width, height: 3200 }, deviceScaleFactor: 1 })
      const page = await context.newPage()
      await newRoster(page, army.faction)
      for (const unit of army.units) await addUnit(page, unit)
      await page.keyboard.press('Escape')
      for (const mode of ['Build', 'View']) {
        await setMode(page, mode)
        for (const unit of army.units) {
          const loadout = await openUnit(page, unit, mode)
          if (mode === 'Build' && PREPARE[unit]) {
            await setPlacement(page, 'off')
            await PREPARE[unit](page)
            await sleep(800)
          }
          for (const placement of PLACEMENTS) {
            await setPlacement(page, placement)
            const file = `${OUT}/${slug(unit)}--${mode.toLowerCase()}--${placement}--${width.name}.png`
            await loadout.screenshot({ path: file })
            made.push(file)
            console.log(file)
          }
          await closeUnit(page, width)
        }
      }
      await context.close()
    }
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await browser.close()
}
console.log(`${made.length} screenshots`)
