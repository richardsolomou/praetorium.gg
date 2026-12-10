import { expect, test } from './test'
import { expectNoPageOverflow } from './account'
import { screenshot } from './screenshots'

const factions = [
  { name: 'Blood Angels', slug: 'blood-angels' },
  { name: 'Dark Angels', slug: 'dark-angels' },
  { name: 'Salamanders', slug: 'salamanders' },
  { name: 'Space Marines', slug: 'space-marines' },
]

test('Custodes reference retains cards with unsupported battle timing', { tag: '@catalogue' }, async ({ page }) => {
  const factionPath = '/factions/adeptus-custodes'
  await page.goto(factionPath)
  const detachments = page.getByRole('region', { name: 'Detachments', exact: true })
  for (const [name, count] of [
    ['Aquilan Shield', 3],
    ['Auric Champions', 2],
    ['Dread Host', 3],
    ['Emissaries Imperatus', 3],
    ['Emperor’s Chosen', 3],
    ['Grav-Assault Force', 3],
    ['Guardians of the Throne', 6],
    ['Honoured Companions', 3],
    ['Lions of the Emperor', 3],
    ['Might of the Moritoi', 3],
    ['Null Maiden Vigil', 3],
    ['Shadowkeepers', 3],
    ['Solar Watch', 3],
  ] as const) {
    await expect(detachments.getByRole('link', { name: new RegExp(`^${name}\\s`, 'i') })).toContainText(`${count} stratagems`)
  }
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await detachments.getByRole('link', { name: /^Guardians of the Throne\s/i }).scrollIntoViewIfNeeded()
    await screenshot(page, `custodes-detachment-counts-${width}.png`)
  }
  await detachments.getByRole('link', { name: /^Guardians of the Throne\s/i }).click()
  const stratagems = page.getByRole('region', { name: 'Stratagems', exact: true })
  await expect(stratagems.locator('article')).toHaveCount(6)
  await expect(stratagems).toContainText('Superhuman Focus')
  await expect(stratagems).toContainText('In Auramite Clad')
  await page.reload()
  await expect(stratagems.locator('article')).toHaveCount(6)
  const firstCard = stratagems.locator('article').first()
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    // Content loading above the cards can push the first one back out after it was scrolled to.
    await expect(async () => {
      await firstCard.scrollIntoViewIfNeeded()
      await expect(firstCard).toBeInViewport({ timeout: 1000 })
    }).toPass()
    await expectNoPageOverflow(page)
    await screenshot(page, `guardians-stratagems-${width}.png`)
  }
  await page.goto(`${factionPath}/detachments/auric-champions`)
  await expect(stratagems.locator('article')).toHaveCount(2)
  await expect(stratagems).toContainText('Gilded Champion')
  await expect(stratagems).toContainText('Duty Unto Death')
})

test('current Redeemer rules include Machine Spirit', { tag: '@catalogue' }, async ({ page }) => {
  await page.goto('/factions/space-marines/datasheets/land-raider-redeemer')
  const ability = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Wrath of the Machine Spirit', exact: true }) })
  await expect(ability.locator('[data-rule-summary]').first()).toBeVisible()
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.reload()
    await expect(ability.locator('[data-rule-summary]').first()).toBeVisible()
    await page.getByRole('heading', { name: 'Wrath of the Machine Spirit', exact: true }).scrollIntoViewIfNeeded()
    await screenshot(page, `redeemer-current-${width}.png`)
  }
})

test('rules history labels recorded status dates rather than publisher dates', { tag: '@catalogue' }, async ({ page }) => {
  for (const path of ['/factions/space-marines']) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(path)
    await expect(page).toHaveURL(path)
    const history = page.locator('main details').filter({ has: page.locator('summary', { hasText: 'Rules history' }) })
    await history.locator('summary').click()
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(history).toContainText(
        'These dates record status changes in Praetorium; publisher release and effective dates can differ.',
      )
      const events = history.getByRole('listitem')
      await expect(events.first()).toBeVisible()
      for (const event of await events.all()) await expect(event).toHaveText(/ · (Preview|Release|Archive) recorded$/)
      await expectNoPageOverflow(page)
      await screenshot(page, `status-history-${path.split('/').at(-1)}-${width}.png`)
    }
  }
})

test('faction cards open current rules, the only rules version offered', { tag: '@catalogue' }, async ({ page }) => {
  for (const faction of factions) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/factions')
    const row = page.locator(`[data-faction="${faction.name}"]`).first()
    const link = row.getByRole('link', { name: new RegExp(`^${faction.name}`) })
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(link).toHaveAttribute('href', `/factions/${faction.slug}`)
      await expect(row).toContainText(/\d+ detachments?/)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await link.click()
    await expect(page).toHaveURL(new RegExp(`/factions/${faction.slug}$`))
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(page.getByRole('heading', { level: 1, name: faction.name, exact: true })).toBeVisible()
      await expect(page.locator('main header [data-rules-version]')).toHaveCount(0)
      await expect(page.getByRole('combobox', { name: 'Rules version' })).toHaveCount(0)
      await expectNoPageOverflow(page)
      await screenshot(page, `rules-chips-${faction.slug}-${width}.png`)
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/factions/dark-angels/rules/470a-6daa-9014-12df')
  await expect(page).toHaveURL(/\/factions\/dark-angels$/)
  await page.goto('/factions/necrons?rules=mfm-1-5')
  await expect(page).toHaveURL(/\/factions\/necrons$/)
  await page.goto('/factions/necrons/rules/mfm-1-5/datasheets/overlord')
  await expect(page).toHaveURL(/\/factions\/necrons\/datasheets\/overlord$/)
})

test('versioned reference addresses move permanently to their version-free page', { tag: '@catalogue' }, async ({ request }) => {
  for (const [from, to] of [
    ['/factions/necrons/rules/mfm-1-6/datasheets/immortals?from=search', '/factions/necrons/datasheets/immortals?from=search'],
    ['/factions/necrons/rules/mfm-1-5/detachments/awakened-dynasty', '/factions/necrons/detachments/awakened-dynasty'],
    ['/factions/necrons/rules/no-such-version/datasheets', '/factions/necrons/datasheets'],
    ['/factions/necrons/rules/mfm-1-6', '/factions/necrons'],
  ]) {
    const response = await request.get(from, { maxRedirects: 0 })
    expect(response.status(), from).toBe(301)
    expect(response.headers()['cache-control'], from).toBe('public, max-age=3600')
    const location = new URL(response.headers().location, 'http://origin')
    expect(location.pathname + location.search, from).toBe(to)
  }
})

test('a detachment address under a faction that borrows it opens the printing faction’s page', { tag: '@catalogue' }, async ({ page }) => {
  await page.goto('/factions/dark-angels/detachments/gladius-task-force')
  await expect(page).toHaveURL(/\/factions\/space-marines\/detachments\/gladius-task-force$/)
  await expect(page.getByRole('heading', { name: 'Gladius Task Force', level: 1 })).toBeVisible()
})
