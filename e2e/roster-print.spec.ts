import { expect, test, type Page } from './test'
import {
  seededRoster,
  signInAsPreview,
  signUp,
  uniqueName,
  waitForRosterSave,
  takeWargear,
  addUnit,
  chooseRosterAction,
  chooseRosterDisplay,
  createRoster,
  planStart,
  practiceBattle,
  refuseWrites,
  retryUntilVisible,
  PHONE,
} from './account'
import { attach } from './builder.harness'
import { carries } from './exportText'
import { NATIVE_BRIDGE_SCRIPT, parseNativeActionRequest } from '../mobile/src/nativeActions'
import { lastPathSegment } from './storage'
import { PREVIEW_PLAYER_NAME } from '../scripts/lib/previewPeople'
import { screenshot } from './screenshots'

for (const { faction, detachment, unit, group, name, label } of [
  {
    faction: 'Adepta Sororitas',
    detachment: 'Bringers of Flame',
    unit: 'Palatine',
    group: 'Enhancements',
    name: 'Fire and Fury',
    label: 'Enhancement',
  },
  {
    faction: 'Necrons',
    detachment: 'Skyshroud Spearhead',
    unit: 'Lokhust Destroyers',
    group: 'Unit upgrades',
    name: 'Deepening Madness',
    label: 'Upgrade',
  },
]) {
  test(`${unit} prints ${name} and its summary with its datasheet`, async ({ page }) => {
    await page.addInitScript(
      ({ unit: unitName, name: specialName }) => {
        window.print = () => {
          const datasheet = document.querySelector(`[data-print-datasheet="${unitName}"]`)
          document.documentElement.dataset.printedSummary =
            datasheet?.querySelector(`[data-print-special="${specialName}"] [data-rule-summary]`)?.textContent ?? ''
        }
      },
      { unit, name },
    )
    await signUp(page, uniqueName('Print ' + label))
    await createRoster(page, { faction, detachment })
    await addUnit(page, unit)
    const card = page.locator(`[data-unit="${unit}"]`)
    const choice = page.getByRole('group', { name: `${unit} ${group}` }).getByRole('button', { name: `Select ${name}`, exact: true })
    await retryUntilVisible(choice, () => card.getByRole('button', { name: new RegExp('^' + unit) }).click())
    await waitForRosterSave(page, () => choice.click())

    await chooseRosterAction(page, 'Print')
    const datasheet = page.locator(`[data-print-datasheet="${unit}"]`)
    await expect(datasheet.getByRole('heading', { name: `${name} (${label})`, exact: true })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-printed-summary', /\S/)
  })
}

/** Marks the page instead of opening the print dialog. */
const recordPrinting = (page: Page) =>
  page.addInitScript(() => {
    window.print = () => {
      document.documentElement.dataset.printed = 'true'
    }
  })

test('a saved army prints its points and identifies the transport an attached unit starts in', async ({ page }) => {
  await recordPrinting(page)
  await signUp(page, uniqueName('Print starting transports'))
  await seededRoster(page, { faction: 'Space Marines', detachment: 'Gladius Task Force' })
  for (const name of ['Land Raider', 'Land Raider', 'Intercessor Squad', 'Captain']) await addUnit(page, name)
  await waitForRosterSave(page, () => attach(page, 'Captain', 'Intercessor Squad'))
  const plan = await planStart(page, 'Intercessor Squad with Captain', 'Embarked in Land Raider #2')
  // A pack can be handed over, so it says where units start only once the roster shows it.
  await waitForRosterSave(page, () => plan.getByRole('switch', { name: 'Show to others', exact: true }).click(), 'startingPlanShown')
  await plan.getByRole('button', { name: 'Close', exact: true }).click()
  const [points, limit] = (await page.locator('[data-stat="points"]').innerText()).split('/')

  await chooseRosterAction(page, 'Print')
  const pack = page.locator('[data-battle-reference-pack]')
  await expect(pack.locator('.pack-headline')).toContainText(`${points?.trim()} / ${limit?.trim()} pts`)
  const secondRaider = pack.locator('[data-print-datasheet="Land Raider"]').last()
  const number = await secondRaider.locator('.pack-number').innerText()
  const squad = pack.locator('[data-print-datasheet="Intercessor Squad"]')
  await expect(squad.locator('[data-print-embark]')).toHaveText(`Starts embarked in Land Raider (unit ${number})`)
  await expect(pack.locator('[data-print-embark]')).toHaveCount(1)
  await expect(page.locator('html')).toHaveAttribute('data-printed', 'true')
})

test('a full saved army prints selected equipment, both detachments and every page', async ({ page }, testInfo) => {
  await signInAsPreview(page)
  await expect(page.getByRole('button', { name: `Account menu for ${PREVIEW_PLAYER_NAME}`, includeHidden: true }).first()).toBeAttached()
  await page.goto('/rosters/preview-necrons-cursed-skyshroud')
  await expect(page.locator('[data-unit]')).toHaveCount(13)
  await chooseRosterAction(page, 'Export as text')
  const exportDialog = page.getByRole('dialog', { name: 'Export as text' })
  const exported = await exportDialog.locator('pre').innerText()
  await exportDialog.getByRole('button', { name: 'Close', exact: true }).click()
  await page.evaluate(() => {
    window.print = () => {
      document.documentElement.dataset.printedDatasheets = String(document.querySelectorAll('[data-print-datasheet]').length)
    }
  })
  await chooseRosterAction(page, 'Print')
  const pack = page.locator('[data-battle-reference-pack]')
  await expect(pack.locator('[data-print-datasheet]')).toHaveCount(13)
  await expect(page.locator('html')).toHaveAttribute('data-printed-datasheets', '13')
  await expect(pack).toContainText('13 units · 48 models')
  await expect(pack).toContainText('Cursed Legion (2 DP) + Skyshroud Spearhead (1 DP)')
  await expect(pack.locator('.pack-fineprint')).toContainText('MFM')
  await expect(pack).toContainText('Warlord')
  await expect(pack.locator('.pack-headline')).toContainText('Purge the Foe')
  await expect(pack.getByRole('heading', { name: /^Cursed Legion$/i })).toBeVisible()
  await expect(pack.getByRole('heading', { name: /^Skyshroud Spearhead$/i })).toBeVisible()
  await expect(pack.getByRole('heading', { name: /Insane Bravery/ })).toHaveCount(1)
  await expect(pack.locator('[data-rule-summary]').first()).toBeVisible()
  const immortals = pack.locator('[data-print-datasheet="Immortals"]')
  await expect(immortals).toContainText('10× Gauss blaster')
  expect(exported).toMatch(carries('10x Immortal', 'Gauss blaster'))
  await page.setViewportSize(PHONE)
  await expect(page.getByRole('button', { name: 'Print battle reference pack', exact: true })).toBeVisible()
  await screenshot(page, 'print-pack-phone.png')
  await page.evaluate(() => {
    Object.defineProperty(window, 'ReactNativeWebView', {
      value: {
        postMessage: (message: string) => {
          if (JSON.parse(message).type === 'native-print') localStorage.setItem('e2e-print-action', message)
        },
      },
    })
  })
  await page.evaluate(NATIVE_BRIDGE_SCRIPT)
  await page.getByRole('button', { name: 'Print battle reference pack', exact: true }).click()
  const nativeAction = parseNativeActionRequest(await page.evaluate(() => localStorage.getItem('e2e-print-action')!))
  if (nativeAction?.kind !== 'print') throw new Error('Native print request missing')
  expect(nativeAction.html.match(/data-print-datasheet=/g)).toHaveLength(13)
  expect(nativeAction.html).not.toContain('<script')
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('button', { name: 'Return to roster', exact: true })).toBeHidden()
  await expect.poll(() => pack.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(false)
  await page.pdf({ path: testInfo.outputPath('battle-reference-pack.pdf'), format: 'A4', printBackground: false, preferCSSPageSize: true })
  await page.pdf({
    path: testInfo.outputPath('battle-reference-pack-colour.pdf'),
    format: 'Letter',
    printBackground: true,
    preferCSSPageSize: true,
  })
  await screenshot(page, 'print-pack-long.png', { fullPage: true })
  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('button', { name: 'Return to roster' }).click()
  await expect(page.locator('[data-unit]')).toHaveCount(13)
})

test('attached datasheets stay grouped and a missing reference never prints a partial pack', async ({ page }) => {
  await recordPrinting(page)
  await signUp(page, uniqueName('Print attachments'))
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Attached army' })
  await chooseRosterAction(page, 'Print')
  const pack = page.locator('[data-battle-reference-pack]')
  await expect(pack).toContainText('0 units · 0 models')
  await expect(pack.locator('[data-print-datasheet]')).toHaveCount(0)
  await expect(page.locator('html')).toHaveAttribute('data-printed', 'true')
  await page.getByRole('button', { name: 'Return to roster' }).click()
  await addUnit(page, 'Immortals')
  await addUnit(page, 'Technomancer')
  await waitForRosterSave(page, () => attach(page, 'Technomancer', 'Immortals'))
  await chooseRosterAction(page, 'Print')
  await expect(pack.locator('[data-print-unit]')).toHaveCount(1)
  await expect(pack.locator('[data-print-datasheet]')).toHaveCount(2)
  await expect(pack.locator('[data-print-datasheet="Technomancer"]')).toContainText('Supporting Immortals')
  await expect(page.locator('html')).toHaveAttribute('data-printed', 'true')
  await page.getByRole('button', { name: 'Return to roster' }).click()
  await page.reload()
  await expect(page.locator('[data-unit]')).toHaveCount(2)
  await refuseWrites(page)
  await chooseRosterAction(page, 'Print')
  await expect(page.getByRole('alert')).toContainText('could not be prepared')
  await expect(page.locator('html')).not.toHaveAttribute('data-printed', 'true')
  await expect(pack).toHaveCount(0)
  await page.unroute('**/_serverFn/**')
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(pack.locator('[data-print-datasheet]')).toHaveCount(2)
  await expect(page.locator('html')).toHaveAttribute('data-printed', 'true')
})

test('a saved mixed-equipment pack agrees with export and the fielded army', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await signUp(page, uniqueName('Print mixed equipment'))
  const name = await seededRoster(page, { faction: 'Death Guard', detachment: 'Champions of Contagion', name: 'Mixed equipment' })
  await addUnit(page, 'Plague Marines')
  const rosterId = lastPathSegment(page.url())
  const card = page.locator('[data-unit="Plague Marines"]')
  await card.getByRole('button', { name: /^Plague Marines/ }).click()
  const loadout = page.locator('aside[aria-label="Loadout"]')
  // The Champion is one model, so his plasma gun is taken from his boltgun's dropdown.
  const champion = loadout.getByLabel('Plague Champion models').locator('xpath=ancestor::p[1]/..')
  await waitForRosterSave(page, () => takeWargear(champion, 'Plasma gun'))
  await loadout.getByRole('combobox', { name: 'Swap a Boltgun' }).click()
  await waitForRosterSave(page, () => page.getByRole('option', { name: 'Plague spewer', exact: true }).click())
  const points = await page.locator('[data-stat="points"]').innerText()
  await chooseRosterAction(page, 'Export as text')
  const dialog = page.getByRole('dialog', { name: 'Export as text' })
  const exported = await dialog.locator('pre').innerText()
  // Each kind of model is one line with what it carries.
  expect(exported).toMatch(carries('3x Plague Marine', 'Boltgun'))
  expect(exported).toMatch(carries('\\d+x Plague Champion', 'Plasma gun'))
  expect(exported).toMatch(carries('\\d+x Plague Marine', 'Plague spewer'))
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await page.addInitScript(() => {
    window.print = () => {
      document.documentElement.dataset.printedCards = String(document.querySelectorAll('[data-unit], [data-print-datasheet]').length)
    }
  })
  await page.goto(`/rosters/${rosterId}?print=true`)
  const pack = page.locator('[data-battle-reference-pack]')
  await expect(pack).toContainText('1 unit · 5 models')
  await expect(pack).toContainText('3× Boltgun')
  await expect(pack).toContainText('1× Plasma gun')
  await expect(pack).toContainText('1× Plague spewer')
  await expect(page.locator('html')).toHaveAttribute('data-printed-cards', '1')
  await page.pdf({ path: testInfo.outputPath('mixed-equipment.pdf'), format: 'A4' })
  await page.getByRole('button', { name: 'Return to roster' }).click()
  const battleUrl = await practiceBattle(page, name)
  await page.goto(`/rosters/${rosterId}?battle=${lastPathSegment(battleUrl)}&print=true`)
  await expect(page.locator('html')).toHaveAttribute('data-printed-cards', '1')
  await expect(page.locator('[data-battle-reference-pack]')).toHaveCount(0)
  const recorded = page.locator('[data-unit="Plague Marines"]')
  await expect(recorded).toContainText('3x Boltgun')
  await expect(recorded).toContainText('Plasma gun')
  await expect(recorded).toContainText('Plague spewer')
  await expect(page.locator('[data-stat="points"]')).toHaveText(points)
  await screenshot(recorded, 'recorded-mixed-equipment.png')
})

test('a fielded army shown as a list prints both names of an attached unit and no controls', async ({ page }) => {
  await signUp(page, uniqueName('Print attached names'))
  const name = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Attached list' })
  for (const unit of ['Immortals', 'Technomancer']) await addUnit(page, unit)
  await waitForRosterSave(page, () => attach(page, 'Technomancer', 'Immortals'))
  const rosterId = lastPathSegment(page.url())
  const battleUrl = await practiceBattle(page, name)
  await page.goto(`/rosters/${rosterId}?battle=${lastPathSegment(battleUrl)}`)
  await chooseRosterDisplay(page, 'Show as list')
  const row = page.locator('[data-roster-row="Immortals"]')
  await expect(row).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  await expect(row.getByText('Immortals')).toBeVisible()
  await expect(row.getByText('Technomancer')).toBeVisible()
  await expect(row.getByRole('button', { name: 'Unit actions for Immortals', exact: true })).toBeHidden()
})
