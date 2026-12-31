import { expect, test } from './test'
import { screenshot } from './screenshots'

const cases = [
  // A Legends sheet prints its Legends line's keyword, which VS Data spells Twin-linked.
  { faction: 'aeldari', sheet: 'warp-hunter-legends', ability: 'Twin-linked' },
  { faction: 'drukhari', sheet: 'venom', ability: 'Twin-linked' },
  { faction: 'aeldari', sheet: 'fire-prism', ability: 'Linked Fire' },
  { faction: 'tyranids', sheet: 'norn-assimilator', ability: 'Harpooned' },
  { faction: 'chaos-daemons', sheet: 'great-unclean-one', ability: 'Reverberating Summons' },
  { faction: 'agents-of-the-imperium', sheet: 'culexus-assassin', ability: 'Psychic Assassin' },
  { faction: 'astra-militarum', sheet: 'deathstrike', ability: 'Plasma Warhead' },
  { faction: 'leagues-of-votann', sheet: 'arkanyst-evaluator', ability: 'Overcharge' },
  { faction: 'space-marines', sheet: 'judiciar', ability: 'Fights First' },
  { faction: 'astra-militarum', sheet: 'basilisk', ability: 'Indirect Fire' },
  { faction: 'astra-militarum', sheet: 'gaunts-ghosts', ability: 'Benefit Of Cover' },
]

for (const { faction, sheet, ability } of cases) {
  test(`${sheet} explains ${ability}`, async ({ page }) => {
    await page.goto(`/factions/${faction}/datasheets/${sheet}`)
    await page.waitForLoadState('networkidle')
    // An ability's words may name the rule as well as its chip, and either explains it; a weapon's is in capitals.
    await page
      .getByRole('button', { name: new RegExp(`^${ability}$`, 'i') })
      .first()
      .click()
    await expect(page.getByRole('tooltip').locator('[data-rule-summary]')).toBeVisible()
    await screenshot(page, 'tooltip.png')
  })
}

test('Lady Malys keeps her two melee weapons separate', async ({ page }) => {
  await page.goto('/factions/drukhari/datasheets/lady-malys')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(page.getByRole('heading', { name: /Melee weapons 2/i })).toBeVisible()
    await screenshot(page, `separate-weapons-${width}.png`)
  }
})

test('Eradicator Hunter profiles explain their Melta ability', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/factions/space-marines/datasheets/eradicator-squad-with-melta-rifles')
    await page.waitForLoadState('networkidle')
    const weapon = page.locator('tbody[aria-label="melta rifle profiles" i]').getByRole('row')
    await expect(weapon.filter({ hasText: 'HUNTER: MONSTER/VEHICLE' })).toBeVisible()
    await weapon.last().getByRole('button', { name: 'MELTA 2', exact: true }).click()
    await expect(page.getByRole('tooltip').locator('[data-rule-summary]')).toBeVisible()
    await screenshot(page, `tooltip-${width}.png`)
  }
})

test('the smallest phone splits no weapon name and keeps every figure on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  // A long one-word name, a long conditional ability, and a unit of several models.
  for (const sheet of [
    'chaos-space-marines/datasheets/defiler',
    'space-marines/datasheets/land-speeder',
    'necrons/datasheets/the-silent-king',
  ]) {
    await page.goto(`/factions/${sheet}`)
    await expect(page.locator('tr[id^="profile-"]').first()).toBeVisible()
    const broken = await page.locator('main table').evaluateAll((tables) =>
      tables.flatMap((table) => {
        const range = document.createRange()
        const texts = document.createTreeWalker(table, NodeFilter.SHOW_TEXT)
        const found: string[] = []
        while (texts.nextNode()) {
          const text = texts.currentNode as Text
          for (const word of text.data.matchAll(/[^\s/-]+/g)) {
            range.setStart(text, word.index)
            range.setEnd(text, word.index + word[0].length)
            const boxes = [...range.getClientRects()].filter((box) => box.width > 0)
            if (new Set(boxes.map((box) => Math.round(box.top))).size > 1 || boxes.some((box) => box.right > window.innerWidth))
              found.push(word[0])
          }
        }
        return found
      }),
    )
    expect(broken, sheet).toEqual([])
    await screenshot(page, `smallest-phone-${sheet.split('/').at(-1)}.png`)
  }
})

test('an invulnerable save stands under the Save it goes with', async ({ page }) => {
  // Measured in one step, as the page draws the save anew when VS Data's own loads; endless while either is missing.
  const apart = () =>
    page.locator('main').evaluate((main) => {
      const middle = (element: Element) => {
        const box = element.getBoundingClientRect()
        return box.left + box.width / 2
      }
      const heading = [...main.querySelectorAll('*')].find((element) => !element.childElementCount && element.textContent === 'Sv')
      const figure = main.querySelector('[data-slot="invulnerable-save"] .figure')
      return heading && figure ? Math.abs(middle(heading) - middle(figure)) : Infinity
    })
  // A unit of one stat line, whose two saves share a row, and a unit of several models, whose save is a row of their table.
  for (const sheet of ['drukhari/datasheets/wyches', 'aeldari/datasheets/swooping-hawks']) {
    await page.goto(`/factions/${sheet}`)
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await expect.poll(apart, `${sheet} at ${width}px`).toBeLessThanOrEqual(2)
    }
  }
})
