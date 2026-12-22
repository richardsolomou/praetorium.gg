import type { CatalogueEdition } from '../core/catalogueEdition'
import { saveRosterSchema } from '../contracts/schemas'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { gladiusList, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const captain = 'space-marines.captain-in-gravis-armour'
/** The saved datasheet entry the frozen maps read as the Captain in Gravis Armour. */
const captainEntry = '152d-fdb1-dfcd-2251'
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })

/** The VS Data seed with a Captain in Gravis Armour, priced as the release prices one. */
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

/** An Incursion list of one Captain, its Warlord, as a sealed event seals it under a rules version of `status`. */
export function sealedEventRosterFixture(status: CatalogueEdition['status']) {
  const edition = { id: 'codex', name: 'Test codex', status }
  const loaded = vsOnlyCatalogue(vsOnlyLoaded(captainRecords))
  const catalogue = { ...loaded, edition }
  const list = { ...gladiusList, limit: 1000 }
  const vs = { ...vsFirstPickOf(loaded, list, captainEntry)!, warlord: `${captain}.captain` }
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
