import fs from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { editionCatalogueId } from '../core/catalogueEdition'
import { catalogueEditionLoaders } from './catalogueEditions'
import { loadCatalogue } from './catalogueIndex'
import { referenceDatasheetBySlug, referenceFactionDatasheets } from './referenceCatalogue'
import { spaceMarines, VS_ONLY_RULES_VERSION, vsOnlySnapshot } from './vsOnly.fixtures'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
/** The Space Marines datasheet, whose saved entry ID the frozen names call "Damned Legionnaires [Legends]". */
const own = { entryId: 'de04-7058-de9d-d8b8', unit: 'space-marines.damned-legionnaires' } as const
/** The Legends unit of the same name, which Agents of the Imperium print and Space Marines may ally. */
const ally = 'imperial-agents.damned-legionnaires-legends'

const unit = (faction: string, keyword: string, extra: Record<string, unknown> = {}) =>
  record('Damned Legionnaires', {
    faction,
    coreAbilities: [],
    factionKeywords: [keyword],
    keywords: ['INFANTRY', keyword],
    sizes: [5],
    ...extra,
  })
const model = (of: string) => ({ [`${of}.legionnaire`]: record('Legionnaire', { unit: of, min: 5, max: 5, wargear: {} }) })
const priced = (id: string) => ({ id, name: 'Damned Legionnaires', tiers: [{ copies: { from: 1 }, costs: [{ models: 5, points: 90 }] }] })

describe('the reference pages of a rules version that lists only some books', () => {
  const directory = vsOnlySnapshot({
    definitions: {
      faction: {
        [spaceMarines.faction]: record('Adeptus Astartes', { allies: [{ units: [ally] }] }),
        'imperial-agents': record('Agents of the Imperium'),
      },
      unit: {
        [own.unit]: unit(spaceMarines.faction, 'ADEPTUS ASTARTES'),
        [ally]: unit('imperial-agents', 'AGENTS OF THE IMPERIUM', { legends: true }),
      },
      model: { ...model(own.unit), ...model(ally) },
    },
    factions: [
      { id: spaceMarines.faction, detachments: [], units: [priced(own.unit)] },
      { id: 'imperial-agents', detachments: [], units: [priced(ally)] },
    ],
  })
  afterAll(() => fs.rmSync(directory, { recursive: true, force: true }))
  const base = loadCatalogue(directory)
  const versions = catalogueEditionLoaders(
    directory,
    () => base,
    () => null,
  )
  /** What each address a book's datasheet list links opens, by the listed unit's entry ID. */
  const opened = async (catalogueId: string) => {
    const catalogue = versions.catalogueFor(catalogueId)!
    const canonical = versions.canonicalFor(catalogueId)
    const listed = await referenceFactionDatasheets(catalogue, { catalogueId, query: '' })
    return listed.map(({ id, slug }) => [
      id,
      referenceDatasheetBySlug(
        { catalogue: () => catalogue, rules: () => null, canonicalCatalogue: () => canonical },
        { catalogueId, slug },
      )?.id,
    ])
  }

  it('opens a listed unit that shares its name with an ally whose own book the rules version leaves out', async () => {
    const marines = editionCatalogueId(VS_ONLY_RULES_VERSION, spaceMarines.catalogueId)
    expect(await opened(marines)).toContainEqual([own.entryId, own.entryId])
    expect(versions.canonicalFor(marines)!.datasheets.map((sheet) => sheet.id)).not.toContain(`vs:${ally}`)
  })
})
