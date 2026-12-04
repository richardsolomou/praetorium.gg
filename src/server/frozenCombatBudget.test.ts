import { expect, it, vi } from 'vitest'
import type { Roster } from '../core/battle'
import { bookOf } from './catalogue.fixtures'
import { withFrozenCombat } from './rosterUsage'

vi.mock('./app', () => ({ app: vi.fn() }))
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))

const kb = 1024
const list = (): Roster => ({
  name: 'Army',
  text: 'Squad',
  built: {
    catalogueId: 'cat',
    revision: 'rev',
    limit: 2000,
    detachment: null,
    disposition: null,
    printedDefaults: true,
    picks: [{ entryId: 'squad' }],
    units: [{ key: 'u0', name: 'Squad', points: 100, models: 1 }],
  },
})

/** One unit, with an ability that alone takes more than an army may freeze where `bulky`. */
const bookWith = (bulky: boolean) =>
  bookOf({
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'model',
        profiles: [
          {
            id: 'stats',
            name: 'Squad',
            typeName: 'Unit',
            characteristics: [
              { name: 'T', $text: '4' },
              { name: 'W', $text: '2' },
            ],
          },
          ...(bulky
            ? [
                {
                  id: 'bulk',
                  name: 'Bulk',
                  typeName: 'Abilities',
                  characteristics: [{ name: 'Description', $text: 'Words '.repeat(80 * kb) }],
                },
              ]
            : []),
        ],
      },
    ],
  })

// Projecting an ability past an army's budget reads all its words, which takes longer than a test's default allowance.
it('fields a list whose freeze would pass an army’s budget without one', { timeout: 30_000 }, async () => {
  const frozen = async (bulky: boolean) => 'frozenCombat' in (await withFrozenCombat(list(), bookWith(bulky), null))
  expect([await frozen(false), await frozen(true)]).toEqual([true, false])
})
