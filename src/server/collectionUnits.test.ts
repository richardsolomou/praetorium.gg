import { expect, it } from 'vitest'
import { collectionDatasheets, groupCollection } from '../core/collection'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import { collectionUnitsFor } from './collectionUnits'
import { intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })

/** The seed release with a unit no frozen map names, which lists hold by its VS Data ID (`vs:`) and which has its own page. */
const bunker = 'space-marines.storm-bunker'
const withBunker = () =>
  vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        unit: {
          [bunker]: record('Storm Bunker', {
            faction: spaceMarines.faction,
            coreAbilities: [],
            factionKeywords: ['ADEPTUS ASTARTES'],
            keywords: ['FORTIFICATION', 'IMPERIUM', 'ADEPTUS ASTARTES', 'STORM BUNKER'],
            sizes: [1],
          }),
        },
        model: { [`${bunker}.bunker`]: record('Storm Bunker', { unit: bunker, min: 1, max: 1, wargear: {} }) },
      },
      factions: [
        {
          id: spaceMarines.faction,
          detachments: [],
          units: [{ id: bunker, name: 'Storm Bunker', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }] }],
        },
      ],
    }),
  )

it('holds a datasheet under the entry ID a collection saved it by on a catalogue with no tree, at the page its book prints', () => {
  const loaded = withBunker()
  const sheets = collectionDatasheets(collectionUnitsFor(loaded, null))
  const page = compileCanonicalCatalogue(loaded, { summaries: 'summaries-revision' }).datasheets.find(
    (sheet) => sheet.catalogueId === spaceMarines.catalogueId && sheet.id === intercessorSquad.entryId,
  )

  expect(page).toBeDefined()
  expect(sheets.get(intercessorSquad.entryId)).toMatchObject({
    catalogueId: spaceMarines.catalogueId,
    name: 'Intercessor Squad',
    slug: page?.slug,
    points: 85,
  })
})

it('files a unit VS Data adds after the frozen entries, under its VS Data ID, keeping the frozen ones first', () => {
  const shelf = collectionUnitsFor(withBunker(), null).find(({ catalogueId }) => catalogueId === spaceMarines.catalogueId)

  const ids = shelf?.units.map(({ id }) => id) ?? []

  expect(ids).toContain(intercessorSquad.entryId)
  expect(ids.at(-1)).toBe(`vs:${bunker}`)
  expect(shelf?.units.at(-1)).toMatchObject({ name: 'Storm Bunker', points: 90 })
})

it('reads a saved collection and wishlist on a catalogue with no tree under their army, keeping every entry and count', () => {
  const units = collectionUnitsFor(vsOnlyCatalogue(), null)
  // A datasheet VS Data no longer reads, as a retired one a collection still holds.
  const retired = '0000-0000-0000-0000'
  const shelf = groupCollection(
    [
      { entryId: intercessorSquad.entryId, models: 10, built: 5, painted: 2 },
      { entryId: retired, models: 3 },
    ],
    units,
  )
  const wishlist = groupCollection([{ entryId: intercessorSquad.entryId, models: 5 }], units)
  const read = (groups: typeof shelf) =>
    groups.map(({ catalogueId, models, entries }) => ({
      catalogueId,
      models,
      entries: entries.map((entry) => [entry.entryId, entry.models]),
    }))

  expect(read(shelf)).toEqual(
    expect.arrayContaining([
      { catalogueId: spaceMarines.catalogueId, models: 10, entries: [[intercessorSquad.entryId, 10]] },
      { catalogueId: null, models: 3, entries: [[retired, 3]] },
    ]),
  )
  expect(shelf).toHaveLength(2)
  expect(read(wishlist)).toEqual([{ catalogueId: spaceMarines.catalogueId, models: 5, entries: [[intercessorSquad.entryId, 5]] }])
})
