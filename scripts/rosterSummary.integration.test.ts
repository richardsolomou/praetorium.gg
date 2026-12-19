import fs from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { PriceInput } from '../src/contracts/schemas'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// check_roster reads army data through the app; here it serves the installed snapshot.
const snapshot = vi.hoisted(() => ({ value: null as null | { catalogue: unknown; rules: unknown } }))
vi.mock('../src/server/app', () => ({
  app: () => ({ catalogueFor: async () => snapshot.value!.catalogue, rulesFor: async () => snapshot.value!.rules }),
}))

const { rosterSummary } = await import('../src/server/rosterTools')

/** A Necron Cursed Legion and Skyshroud Spearhead list at 2,000 points, as saved picks. */
const NECRON_LIST: Omit<PriceInput, 'units'> = {
  catalogueId: 'b654-a18a-ea1-3bf2',
  detachmentIds: ['c4ee-83c7-812c-5ff0', '51c2-e233-ea51-14df'],
  disposition: 'purge-the-foe',
  limit: 2000,
}

/** Tomb Blades with Nebuloscopes and Particle Beamers, leaving the free Shieldvanes off. */
const TOMB_BLADES: PriceInput['units'][number] = {
  entryId: '77cf-f4ac-7e36-6464',
  vs: {
    models: { 'necrons.tomb-blades.tomb-blade': 3 },
    options: {
      'necrons.tomb-blades.tomb-blade-wargear': { 'necrons.tomb-blades.nebuloscope': 3 },
      'necrons.tomb-blades.tomb-blade-twin-gauss-blaster': { 'necrons.tomb-blades.particle-beamer': 3 },
    },
  },
}

describe.skipIf(!fs.existsSync(directory))('the wargear check_roster says a list leaves off', () => {
  beforeAll(() => {
    snapshot.value = sharedSnapshot(directory)
  }, 180_000)

  it('lists the Shieldvanes Tomb Blades leave off as a trade-off, with the Move and save they trade', async () => {
    const summary = await rosterSummary({ ...NECRON_LIST, name: 'Army', picks: [TOMB_BLADES] })
    expect({
      free: summary?.freeWargearLeftOut.map((item) => item.wargear),
      tradeOffs: summary?.wargearTradeOffs?.map(({ wargear, changes }) => ({ wargear, changes })),
    }).toEqual({
      free: expect.not.arrayContaining(['Shieldvanes']),
      tradeOffs: [{ wargear: 'Shieldvanes', changes: ['M 12" → 8"', 'Sv 4+ → 3+'] }],
    })
  })

  it('marks the Shieldvanes unmeasured where the Tomb Blades can’t be fielded to tell', async () => {
    const summary = await rosterSummary({ ...NECRON_LIST, name: 'Army', picks: [{ ...TOMB_BLADES, attachedTo: 5 }] })
    expect({
      free: summary?.freeWargearLeftOut.map(({ wargear, unmeasured }) => ({ wargear, unmeasured })),
      tradeOffs: summary?.wargearTradeOffs,
    }).toEqual({
      free: [{ wargear: 'Shieldvanes', unmeasured: true }],
      tradeOffs: [],
    })
  })

  /** An Aeldari list of Corsair Voidscarred as VS Data fields them, leaving their free Mistshield off, and these picks after. */
  const voidscarred = (...after: PriceInput['units']) => {
    const loaded = snapshot.value!.catalogue as LoadedCatalogue
    const catalogueId = [...loaded.index.catalogues.values()].find((book) => book.name === 'Xenos - Aeldari')!.id
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => loaded.index.definitions.get(id)?.name === 'Corsair Voidscarred',
    )!
    const vs = vsFirstPickOf(loaded, { catalogueId, detachmentIds: [] }, entryId)!
    return rosterSummary({
      catalogueId,
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      name: 'Army',
      picks: [{ entryId, vs }, ...after],
    })
  }

  // A Mistshield gives its bearer a 4+ invulnerable save, which no model had, and makes nothing worse.
  it('lists the Mistshield Corsair Voidscarred leave off as free, as the save it adds leaves no model worse off', async () => {
    const summary = await voidscarred()
    expect({
      free: summary?.freeWargearLeftOut.filter((item) => item.wargear === 'Mistshield'),
      tradeOffs: summary?.wargearTradeOffs.filter((item) => item.wargear === 'Mistshield'),
    }).toEqual({ free: [{ unit: 'Corsair Voidscarred', entry: 1, wargear: 'Mistshield' }], tradeOffs: [] })
  })

  it('marks the Mistshield unmeasured where a unit attached to the Corsair Voidscarred has no datasheet to read', async () => {
    const summary = await voidscarred({ entryId: 'retired-datasheet', attachedTo: 0 })
    expect(summary?.freeWargearLeftOut.find((item) => item.wargear === 'Mistshield')).toMatchObject({ unmeasured: true })
  })
})
