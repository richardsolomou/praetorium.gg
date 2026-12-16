import fs from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { NECRON_DESTROYER_LIST } from './necronDestroyerList.fixtures'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// check_roster reads army data through the app; here it serves the installed snapshot.
const snapshot = vi.hoisted(() => ({ value: null as null | { catalogue: unknown; rules: unknown } }))
vi.mock('../src/server/app', () => ({
  app: () => ({ catalogueFor: async () => snapshot.value!.catalogue, rulesFor: async () => snapshot.value!.rules }),
}))

const { rosterSummary } = await import('../src/server/rosterTools')

describe.skipIf(!fs.existsSync(directory))('the wargear check_roster says a list leaves off', () => {
  beforeAll(() => {
    snapshot.value = sharedSnapshot(directory)
  }, 180_000)

  it('lists the Shieldvanes Tomb Blades leave off as a trade-off, with the Move and save they trade', async () => {
    const { units, ...list } = NECRON_DESTROYER_LIST
    const tombBlades = units.find((pick) => pick.vs?.models['necrons.tomb-blades.tomb-blade'])!
    const summary = await rosterSummary({ ...list, name: 'Army', picks: [tombBlades] })
    expect({
      free: summary?.freeWargearLeftOut.map((item) => item.wargear),
      tradeOffs: summary?.wargearTradeOffs?.map(({ wargear, changes }) => ({ wargear, changes })),
    }).toEqual({
      free: expect.not.arrayContaining(['Shieldvanes']),
      tradeOffs: [{ wargear: 'Shieldvanes', changes: ['M 12" → 8"', 'Sv 4+ → 3+'] }],
    })
  })

  it('marks the Shieldvanes unmeasured where the Tomb Blades can’t be fielded to tell', async () => {
    const { units, ...list } = NECRON_DESTROYER_LIST
    const tombBlades = units.find((pick) => pick.vs?.models['necrons.tomb-blades.tomb-blade'])!
    const summary = await rosterSummary({ ...list, name: 'Army', picks: [{ ...tombBlades, attachedTo: 5 }] })
    expect({
      free: summary?.freeWargearLeftOut.map(({ wargear, unmeasured }) => ({ wargear, unmeasured })),
      tradeOffs: summary?.wargearTradeOffs,
    }).toEqual({
      free: [{ wargear: 'Shieldvanes', unmeasured: true }],
      tradeOffs: [],
    })
  })
})
