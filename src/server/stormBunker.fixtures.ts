import { record } from '../core/vsRecord.fixtures'
import { pricedUnit, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

/** A unit no frozen map names, which lists hold by its VS Data ID (`vs:`) and which has its own page. */
export const stormBunker = 'space-marines.storm-bunker'

export const withStormBunker = () =>
  vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        unit: {
          [stormBunker]: record('Storm Bunker', {
            faction: spaceMarines.faction,
            coreAbilities: [],
            factionKeywords: ['ADEPTUS ASTARTES'],
            keywords: ['FORTIFICATION', 'IMPERIUM', 'ADEPTUS ASTARTES', 'STORM BUNKER'],
            sizes: [1],
          }),
        },
        model: { [`${stormBunker}.bunker`]: record('Storm Bunker', { unit: stormBunker, min: 1, max: 1, wargear: {} }) },
      },
      factions: [{ id: spaceMarines.faction, detachments: [], units: [pricedUnit(stormBunker, 'Storm Bunker', 1, 90)] }],
    }),
  )
