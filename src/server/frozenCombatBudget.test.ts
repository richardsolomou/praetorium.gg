import { expect, it, vi } from 'vitest'
import type { Roster } from '../core/battle'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { withFrozenCombat } from './rosterUsage'
import { intercessorSquad, spaceMarines, squadProfileRecords, vsOnlyLoaded, vsOnlyProfiled } from './vsOnly.fixtures'

const mocks = vi.hoisted(() => ({ units: null as unknown }))
vi.mock('./app', () => ({ app: vi.fn() }))
// Served VS Data's units are read from the release on disk; each test gives the squad the save it needs.
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => mocks.units }))

const loaded = vsOnlyProfiled(vsOnlyLoaded(squadProfileRecords))
const list = (): Roster => ({
  name: 'Army',
  text: 'Intercessor Squad',
  built: {
    catalogueId: spaceMarines.catalogueId,
    revision: 'rev',
    limit: 2000,
    detachment: null,
    disposition: null,
    printedDefaults: true,
    picks: [
      {
        entryId: intercessorSquad.entryId,
        vs: vsFirstPickOf(loaded, { catalogueId: spaceMarines.catalogueId, detachmentIds: [] }, intercessorSquad.entryId)!,
      },
    ],
    units: [{ key: 'u0', name: 'Intercessor Squad', points: 85, models: 5 }],
  },
})
/** VS Data's units giving the squad a conditional save, whose summary, which the freeze keeps as its label, is `words` long. */
const savedWith = (words: number) => ({
  units: {
    [intercessorSquad.entryId]: {
      id: intercessorSquad.entryId,
      invulnerableSaves: [
        {
          profile: `${intercessorSquad.unit}.line`,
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
    return 'frozenCombat' in (await withFrozenCombat(list(), loaded, null))
  }
  expect([await frozen(100), await frozen(500 * 1024)]).toEqual([true, false])
})
