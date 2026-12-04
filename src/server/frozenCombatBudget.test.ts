import { expect, it, vi } from 'vitest'
import type { Roster } from '../core/battle'
import { app } from './app'
import { submittedBattleCommand } from './battleSubmission'
import { bookOf } from './catalogue.fixtures'
import { rosterForUse, withFrozenCombat } from './rosterUsage'

vi.mock('./app', () => ({ app: vi.fn() }))
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))
vi.mock('./rosterUsage', async (importOriginal) => ({ ...(await importOriginal<typeof import('./rosterUsage')>()), rosterForUse: vi.fn() }))

const kb = 1024
const list = (frozenBytes?: number): Roster => ({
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
  ...(frozenBytes ? { frozenCombat: { table: ['x'.repeat(frozenBytes)], units: {} } } : {}),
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

it('fields a list whose freeze would pass an army’s budget without one', async () => {
  const frozen = async (bulky: boolean) => 'frozenCombat' in (await withFrozenCombat(list(), bookWith(bulky), null))
  expect([await frozen(false), await frozen(true)]).toEqual([true, false])
})

it.each([
  { beside: 500 * kb, kept: true },
  { beside: 700 * kb, kept: false },
])('fields a list beside $beside bytes of other frozen armies keeping its freeze: $kept', async ({ beside, kept }) => {
  vi.mocked(rosterForUse).mockResolvedValue({ saved: {} as never, snapshot: list(200 * kb) })
  vi.mocked(app).mockReturnValue({
    service: { refereeFieldsFor: async () => null, frozenCombatBytesBeside: async () => beside },
  } as never)
  const command = await submittedBattleCommand('alice', 'token', { kind: 'attach-saved-roster', rosterId: 'roster' })
  expect(command.kind === 'attach-roster' && 'frozenCombat' in command.roster).toBe(kept)
})
