import { expect, it, vi } from 'vitest'
import type { Roster } from '../core/battle'
import { bookOf } from './catalogue.fixtures'
import { withFrozenCombat } from './rosterUsage'

const mocks = vi.hoisted(() => ({ units: null as unknown }))
vi.mock('./app', () => ({ app: vi.fn() }))
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => mocks.units }))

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
const book = bookOf({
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
      ],
    },
  ],
})
/** VS Data's units giving the squad a conditional save, whose summary, which the freeze keeps as its label, is `words` long. */
const savedWith = (words: number) => ({
  units: {
    squad: {
      id: 'squad',
      invulnerableSaves: [
        {
          profile: 'stats',
          roll: 4,
          conditional: true,
          summary: { blocks: [{ paragraph: [{ text: 'w'.repeat(words) }] }], questions: [] },
        },
      ],
    },
  },
  abilities: {},
  aliases: {},
})

it('fields a list whose freeze would pass an army’s budget without one', async () => {
  const frozen = async (words: number) => {
    mocks.units = savedWith(words)
    return 'frozenCombat' in (await withFrozenCombat(list(), book, null))
  }
  expect([await frozen(100), await frozen(500 * 1024)]).toEqual([true, false])
})
