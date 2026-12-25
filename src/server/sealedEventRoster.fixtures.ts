import { type CatalogueEdition, editionCatalogueId } from '../core/catalogueEdition'
import { saveRosterSchema } from '../contracts/schemas'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import type { VsLoaded } from '../shared/vsLoaded'
import { gladiusList, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'
import { record } from '../core/vsRecord.fixtures'

const captain = 'space-marines.captain-in-gravis-armour'
/** The saved datasheet entry the frozen maps read as the Captain in Gravis Armour. */
const captainEntry = '152d-fdb1-dfcd-2251'

const captainRecords = {
  definitions: {
    unit: {
      [captain]: record('Captain in Gravis Armour', {
        faction: spaceMarines.faction,
        coreAbilities: [],
        factionKeywords: ['ADEPTUS ASTARTES'],
        keywords: ['CHARACTER', 'IMPERIUM', 'INFANTRY', 'GRAVIS', 'ADEPTUS ASTARTES', 'CAPTAIN'],
        sizes: [1],
      }),
    },
    model: { [`${captain}.captain`]: record('Captain in Gravis Armour', { unit: captain, min: 1, max: 1, wargear: {} }) },
  },
  factions: [
    {
      id: spaceMarines.faction,
      detachments: [],
      units: [{ id: captain, name: 'Captain in Gravis Armour', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }] }],
    },
  ],
} satisfies Parameters<typeof vsOnlyLoaded>[0]

export function sealedEventRosterFixture(status: CatalogueEdition['status']) {
  const edition = { id: 'codex', name: 'Test codex', status }
  // Its books carry the version's prefix (`codex~<book>`), which the list names its book by.
  const catalogue = vsOnlyCatalogue({ ...vsOnlyLoaded(captainRecords), edition } as VsLoaded)
  const list = { ...gladiusList, catalogueId: editionCatalogueId(edition.id, spaceMarines.catalogueId), limit: 1000 }
  const vs = { ...vsFirstPickOf(catalogue, list, captainEntry)!, warlord: `${captain}.captain` }
  const saved = {
    id: 'roster',
    ...saveRosterSchema.parse({
      name: 'Army',
      catalogueId: list.catalogueId,
      detachmentIds: [...list.detachmentIds],
      disposition: null,
      limit: list.limit,
      picks: [{ entryId: captainEntry, vs }],
      prep: null,
      waivedRules: [],
    }),
  }
  const rules = {
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map(),
  }
  return { saved, catalogue, rules, edition }
}
