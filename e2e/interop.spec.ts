import { expect, test, type Page } from './test'
import { add, arrangeByRole } from './builder.harness'
import { readFile } from 'node:fs/promises'
import { custodesOfficial } from '../src/core/rosterText.custodes.fixture'
import { necronsOfficial } from '../src/core/rosterText.necrons.fixture'
import { blackTemplarsNewRecruit } from '../src/core/rosterText.blackTemplars.fixture'
import { salamandersOfficial } from '../src/core/rosterText.salamanders.fixture'
import {
  confirmRosterSetup,
  chooseBattlefield,
  seededRoster,
  retryUntilVisible,
  signUp,
  waitForRosterSave,
  chooseRosterAction,
  desktopContext,
  practiceBattle,
  openLibraryShare,
  openImport,
} from './account'
import { screenshot } from './screenshots'

/** A joiner written beneath the unit it joins, after that unit's own lines. */
const joined = (host: string, joiner: string, tags: string) =>
  new RegExp(`${host} \\([^)]*\\)[^\\n]*\\n(?: {2}[^+\\n][^\\n]*\\n)* {2}\\+ ${joiner} \\[${tags}`)

test('the roster paste field recognizes a batch of New Recruit links', async ({ page }) => {
  await signUp(page, 'Batch importer')
  const dialog = await openImport(page)
  await dialog.getByLabel('Roster text').fill('https://www.newrecruit.eu/help\nhttps://www.newrecruit.eu/about')
  await dialog.getByRole('button', { name: 'Find lists' }).click()
  const results = dialog.getByRole('list', { name: 'Lists found' })
  await expect(results.getByText('This is not a New Recruit share link.', { exact: true })).toHaveCount(1)
  await expect(results).toContainText('https://www.newrecruit.eu/help')
  await expect(results).toContainText('https://www.newrecruit.eu/about')
})

test('a list can be copied as Praetorium text', async ({ browser }) => {
  const page = await (await browser.newContext({ ...desktopContext, permissions: ['clipboard-read', 'clipboard-write'] })).newPage()

  await signUp(page, 'Alice')

  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty' })
  await add(page, 'Immortals')
  await add(page, 'Overlord')
  await page.locator('[data-unit="Overlord"]').getByRole('button', { name: 'Attach to unit: Overlord' }).click()
  await page.getByRole('menu').getByRole('menuitem', { name: 'Immortals', exact: true }).click()
  await page
    .locator('[data-unit="Immortals"]')
    .getByRole('button', { name: /^Immortals/ })
    .click()
  for (let models = 6; models <= 10; models++) {
    await page.getByRole('button', { name: 'More models in Immortals' }).click()
    await expect(page.getByLabel('Immortals models')).toHaveText(String(models))
  }
  // Immortals take one weapon or the other for the whole squad, so the export has to
  // carry whichever was picked.
  const loadout = page.locator('aside[aria-label="Loadout"]')
  await loadout.locator('li[role="button"][aria-label="Tesla carbine"]').click()
  await expect(page.getByText('10x Tesla carbine')).toBeVisible()

  await chooseRosterAction(page, 'Export')
  const dialog = page.getByRole('dialog', { name: 'Export roster' })
  const text = dialog.locator('pre')
  const body = dialog.locator('[data-slot="dialog-body"]')
  await page.setViewportSize({ width: 390, height: 500 })
  await expect(dialog).toContainText('Necrons roster')
  await expect(dialog).toContainText('Awakened Dynasty')
  await expect(dialog).toContainText('Immortals')
  await expect(text).toContainText(/10× Immortal — [^\n]*Tesla carbine/)
  await expect(text).toContainText(joined('Immortals', 'Overlord', 'Leader'))
  await expect(text).toContainText(/\nPraetorium\.gg · v\d+\.\d+\.\d+ · (?:.+ · )?Ruleset: \S+\s*$/)
  await expect.poll(() => dialog.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0)
  await expect.poll(() => body.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0)
  await expect(dialog.getByRole('button', { name: 'Copy text' })).toBeInViewport()
  await expect(body).toHaveJSProperty('scrollTop', 0)
  await dialog.getByRole('button', { name: 'Copy text' }).click()
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible()
  const readable = await page.evaluate(() => navigator.clipboard.readText())
  expect(readable).toMatch(/Immortals \(10 models, [\d,]+ pts\)/)
  await screenshot(dialog, 'gw-text-export-phone.png')
  await page.setViewportSize({ width: 1440, height: 500 })
  await expect.poll(() => dialog.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0)
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeInViewport()
  await screenshot(dialog, 'gw-text-export-desktop.png')
  await page.setViewportSize({ width: 390, height: 500 })
  await body.evaluate((element) => element.scrollTo({ top: element.scrollHeight }))
  await screenshot(dialog, 'gw-text-export-footer-phone.png')
  await body.evaluate((element) => element.scrollTo({ top: 0 }))
  await expect(dialog.getByRole('group', { name: 'Text layout' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /^(Readable|Compact|ListForge|Warmind|WTC-style)$/ })).toHaveCount(0)
  await expect.poll(() => text.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
  const downloaded = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download text' }).click()
  const download = await downloaded
  expect(await readFile(await download.path(), 'utf8')).toBe(readable)
  const review = await openImport(page)
  await review.getByLabel('Roster text').fill(readable)
  await review.getByRole('button', { name: 'Import pasted roster', exact: true }).click()
  await expect(review).toContainText('2 of 2 matched entries')
  await expect(review).toContainText('Praetorium total')
  await expect(review.getByRole('alert')).toHaveCount(0)
  await review.getByRole('button', { name: 'Import roster', exact: true }).click()
  await page.waitForURL(/\/rosters\/[^/]+$/)
  await page.reload()
  await expect(page.locator('[data-unit="Immortals"]')).toHaveCount(1)
  await chooseRosterAction(page, 'Export')
  const saved = page.getByRole('dialog', { name: 'Export roster' })
  await expect(saved.locator('pre')).toContainText(/Immortals \(10 models, [\d,]+ pts\)/)
  await expect(saved.locator('pre')).toContainText(/10× Immortal — [^\n]*Tesla carbine/)
  await expect(saved.locator('pre')).toContainText(joined('Immortals', 'Overlord', 'Leader'))
})

/**
 * Pastes a roster into review, saves every matched entry and reloads the saved roster. `points` gives the Praetorium
 * total, and the export's own where the current rules price the list differently; `repriced` names a unit whose own
 * price moved, which the review lists for checking before the list imports anyway.
 */
async function importReviewed(
  page: Page,
  text: string,
  entries: number,
  points?: { current: string; reported?: string; repriced?: string },
) {
  const review = await openImport(page)
  await review.getByLabel('Roster text').fill(text)
  await review.getByRole('button', { name: 'Import pasted roster', exact: true }).click()
  await expect(review).toContainText(`${entries} of ${entries} matched entries`)
  if (points) {
    await expect(review.locator('[data-import-figure="current"]')).toHaveText(points.current)
    if (points.reported) await expect(review.locator('[data-import-figure="reported"]')).toHaveText(points.reported)
    else {
      await expect(review.locator('[data-import-figure="reported"]')).toHaveCount(0)
      await expect(review.getByRole('img', { name: 'Everything matched', exact: true })).toBeVisible()
    }
  }
  if (points?.repriced) await expect(review.getByRole('alert')).toContainText(points.repriced)
  else await expect(review.getByRole('alert')).toHaveCount(0)
  await review.getByRole('button', { name: points?.repriced ? 'Import anyway' : 'Import roster', exact: true }).click()
  await page.waitForURL(/\/rosters\/[^/]+$/)
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await page.reload()
  await expect(page.locator('[data-unit]')).toHaveCount(entries)
  await chooseRosterAction(page, 'Export')
  return page.getByRole('dialog', { name: 'Export roster' })
}

test('an import whose printed total differs from the Praetorium total warns instead of showing a clean match', async ({ page }) => {
  await signUp(page, 'Mismatched importer')
  const review = await openImport(page)
  await review.getByLabel('Roster text').fill(`Mismatched army (2000 Points)

Necrons
Awakened Dynasty
Strike Force (2,000 Points)

CHARACTER

Technomancer (70 Points)
  • Warlord

Exported with BattleBase, Data Version: v20260812`)
  await review.getByRole('button', { name: 'Import pasted roster', exact: true }).click()
  await expect(review).toContainText('1 of 1 matched entry')
  await expect(review.locator('[data-import-figure="reported"]')).toHaveText('2000 points')
  await expect(
    review.getByRole('term').filter({ hasText: 'Export total' }).getByRole('img', { name: 'Differs from the Praetorium total' }),
  ).toBeVisible()
  await expect(review.getByRole('img', { name: 'Everything matched', exact: true })).toHaveCount(0)
})

test('official and New Recruit rosters keep their units, choices and attachments after import and reload', async ({ page }) => {
  await arrangeByRole(page)
  await signUp(page, 'Importer')
  const custodes = await importReviewed(page, custodesOfficial, 10, { current: '2000 points' })
  for (const line of [
    'First test — 2,000 / 2,000 pts',
    // The export writes VS Data's spelling of the wargear, whatever the imported list spelled.
    '2× Adrathic Combi-destructor',
    'Auric Exemplar',
    'Flawless Bladework',
    'Memento Moritoi',
    'Augury Uplink',
    joined('Custodian Guard Sodality', 'Shield.Captain', 'Leader'),
  ])
    await expect(custodes.locator('pre')).toContainText(line)

  // MFM 1.7 cut the Chronomancer by 10 points since this export.
  const necrons = await importReviewed(page, necronsOfficial, 7, {
    current: '990 points',
    reported: '1000 points',
    repriced: 'Chronomancer',
  })
  for (const line of [
    'CL 1K - Nekrosor & Chronomancer — 990 / 1,000 pts',
    'Force Disposition: Purge the Foe',
    joined('Lokhust Heavy Destroyers', 'Chronomancer', 'Support, Warlord'),
    joined('Lokhust Destroyers', 'Lokhust Lord', 'Leader'),
    joined('Skorpekh Destroyers', 'Skorpekh Lord', 'Leader'),
    '· Enhancement: Murdermind',
    '· Enhancement: Mark of the Nekrosor',
    /3× Lokhust Heavy Destroyer — [^\n]*Gauss destructor/,
    /6× Lokhust Destroyer — [^\n]*Gauss cannon/,
    // Plasmacytes are unit-wide wargear, not carried by two of the Destroyers.
    '6× Skorpekh Destroyer — Skorpekh hyperphase weapons',
    'Unit: 2× Plasmacyte',
  ])
    await expect(necrons.locator('pre')).toContainText(line)
  await necrons.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.locator('[data-unit="Chronomancer"]')).toContainText('Supporting')
  await expect(page.locator('[data-unit="Chronomancer"]')).toContainText('Lokhust Heavy Destroyers')

  const templars = await importReviewed(page, blackTemplarsNewRecruit, 16, { current: '2015 points', reported: '2000 points' })
  for (const line of [
    'Test — 2,015 / 2,000 pts',
    'Black Templars',
    "Marshal's Household",
    'Assault Brethren',
    'Tacticus Attack Force',
    'Force Disposition: Take and Hold',
    // A unit imported as a VS pick names its Enhancement as VS Data spells it.
    /Enhancement: Imperium['’]s Sword/,
    'Eversor Assassin',
  ])
    await expect(templars.locator('pre')).toContainText(line)
  await page.setViewportSize({ width: 390, height: 700 })
  await expect(templars.getByRole('button', { name: 'Copy text' })).toBeInViewport()
  await templars.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.locator('[data-unit="Eversor Assassin"]')).toBeVisible()
  for (const [leader, bodyguard] of [
    ['Chaplain Grimaldus', 'Crusader Squad'],
    ['Apothecary', 'Crusader Squad'],
    ['Bladeguard Ancient', 'Bladeguard Veteran Squad'],
    ['High Marshal Helbrecht', 'Sword Brethren Squad'],
    ['Castellan', 'Sword Brethren Squad'],
  ])
    await expect(page.locator(`[data-unit="${leader}"]`)).toContainText(bodyguard)
})

test('a visitor imports the reported Salamanders detachments and keeps them after reload', async ({ page }) => {
  await arrangeByRole(page)
  const review = await openImport(page)
  await review.getByLabel('Roster text').fill(salamandersOfficial)
  await review.getByRole('button', { name: 'Import pasted roster', exact: true }).click()
  await expect(review).toContainText('12 of 12 matched entries')
  // MFM 1.7 repriced the Rhino and the Redemptor Dreadnought since this export, so the review names both.
  await expect(review.locator('[data-import-figure="reported"]')).toHaveText('1435 points')
  await expect(review.locator('[data-import-figure="current"]')).toHaveText('1450 points')
  await expect(review.getByRole('alert')).toContainText('Rhino')
  await expect(review.getByRole('alert')).toContainText('Redemptor Dreadnought')
  await screenshot(review, 'salamanders-import-review-desktop.png')
  await page.setViewportSize({ width: 390, height: 700 })
  await screenshot(review, 'salamanders-import-review-phone.png')
  await review.getByRole('button', { name: 'Open imported draft', exact: true }).click()
  await page.waitForURL(/\/rosters\/[^/]+$/)
  await expect(page.locator('[data-unit]')).toHaveCount(12)
  await page.reload()
  await expect(page.locator('[data-unit]')).toHaveCount(12)
  for (const [leader, count] of [
    ['Adrax Agatone', 1],
    ["Vulkan He'stan", 1],
    ['Apothecary', 2],
  ] as const) {
    const cards = page.locator(`[data-unit="${leader}"]`)
    await expect(cards).toHaveCount(count)
    for (const card of await cards.all()) await expect(card).toContainText('Infernus Squad')
  }
  await chooseRosterAction(page, 'Export')
  const exported = page.getByRole('dialog', { name: 'Export roster' })
  for (const line of ['Dudes — 1,450 / 2,000 pts', 'Salamanders', 'Deathwatch Support', "Forgefather's Seekers", 'Detachments (3 DP): '])
    await expect(exported.locator('pre')).toContainText(line)
  await screenshot(exported, 'salamanders-import-export-phone.png')
})

test('an imported roster that offers several dispositions plays the one its battle picks', async ({ page }) => {
  await signUp(page, 'Bob')

  await page.goto('/rosters')
  await retryUntilVisible(page.getByLabel('Roster text'), () => page.getByRole('button', { name: 'Import roster' }).click())
  await page.getByLabel('Roster text').fill(`HLHOTD 2K - C'tan (1995 Points)

Necrons
Hypercrypt Legion and Hand of the Dynasty (3 Detachment Points)
Force Dispositions: Reconnaissance, Take and Hold
Strike Force (2,000 Points)

CHARACTER

Overlord (85 Points)
  • Warlord

Exported with BattleBase, Data Version: v20260812`)
  await page.getByRole('button', { name: 'Import pasted roster' }).click()
  await page.getByRole('dialog', { name: 'Import roster' }).getByRole('button', { name: 'Import roster', exact: true }).click()
  await page.waitForURL(/\/rosters\/[^/]+$/)
  const roster = page.url()

  await practiceBattle(page, "HLHOTD 2K - C'tan")
  await chooseBattlefield(page)

  await page.goto(roster)
  const setup = page.getByRole('dialog', { name: 'Edit roster setup' })
  for (const disposition of ['Take and Hold', 'Reconnaissance']) {
    await chooseRosterAction(page, 'Edit roster setup')
    await setup.getByRole('button', { name: disposition, exact: true }).click()
    await waitForRosterSave(page, () => confirmRosterSetup(setup))
    await page.reload()
    await expect(page.getByText(disposition, { exact: true })).toBeVisible()
    await chooseRosterAction(page, 'Export')
    const exported = page.getByRole('dialog', { name: 'Export roster' })
    await expect(exported.locator('pre')).toContainText(`Force Disposition: ${disposition}\n`)
    await expect(exported.locator('pre')).not.toContainText('Force Dispositions:')
    await screenshot(exported, `selected-disposition-export-${disposition.toLowerCase()}.png`)
    await exported.getByRole('button', { name: 'Close' }).click()
  }
})

for (const count of [0, 1]) {
  test(`an account reviews and saves all ${count} source entries, and cancelling writes nothing`, async ({ page }) => {
    await signUp(page, `Entry count ${count}`)
    const review = await openImport(page)
    const text = `Saved entries (999 Points)\n\nNecrons\nAwakened Dynasty\nForce Disposition: Take and Hold\nStrike Force (2,000 Points)\n\nBATTLELINE\n\n${'Immortals (65 Points)\n • 5x Gauss blaster\n • 5x Close combat weapon\n • Models: 5\n\n'.repeat(count)}Exported with Praetorium.gg vtest\n`
    await review.getByLabel('Roster text').fill(text)
    await review.getByRole('button', { name: 'Import pasted roster', exact: true }).click()
    await expect(review).toContainText(`${count} of ${count} matched ${count === 1 ? 'entry' : 'entries'}`)
    await review.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.locator('[data-roster]')).toHaveCount(0)
    await page.reload()
    await expect(page.locator('[data-roster]')).toHaveCount(0)
    await retryUntilVisible(review.getByLabel('Roster text'), () =>
      page.getByRole('button', { name: 'Import roster', exact: true }).click(),
    )
    await review.getByLabel('Roster text').fill(text)
    await review.getByRole('button', { name: 'Import pasted roster', exact: true }).click()
    await review.getByRole('button', { name: 'Import roster', exact: true }).click()
    await page.waitForURL(/\/rosters\/[^/]+$/)
    await page.reload()
    await expect(page.locator('[data-unit="Immortals"]')).toHaveCount(count)
    await page.goto('/rosters')
    await expect(page.locator('[data-roster]')).toHaveCount(1)
    await (await openLibraryShare(page, 'Saved entries')).getByRole('button', { name: /^Export\b/ }).click()
    const exported = page.getByRole('dialog', { name: 'Export roster' })
    expect((await exported.locator('pre').innerText()).match(/Immortals \(5 models, /g) ?? []).toHaveLength(count)
    if (count === 1) {
      await page.evaluate(() => {
        Object.defineProperty(navigator.clipboard, 'writeText', { value: () => Promise.reject(new Error('clipboard denied')) })
      })
      await exported.getByRole('button', { name: 'Copy text', exact: true }).click()
      await expect(exported.getByRole('alert')).toHaveText('Copy failed. Select the text to copy it.')
      await expect(exported.getByRole('button', { name: 'Copied', exact: true })).toHaveCount(0)
    }
  })
}
