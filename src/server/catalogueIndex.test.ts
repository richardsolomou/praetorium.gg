import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { editionCatalogueId } from '../core/catalogueEdition'
import { bookIdsOf } from '../shared/catalogueIndex'
import { calculateRosterPrice } from '../shared/pricing'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { readCatalogueComposition } from './catalogueComposition'
import { catalogueRevision, loadCatalogue } from './catalogueIndex'
import { legacyUnitIds } from './vsDataPoints'
import { gladiusList, gladiusTaskForce, intercessorSquad, spaceMarines, VS_ONLY_RULES_VERSION, vsOnlySnapshot } from './vsOnly.fixtures'

it('changes the validation revision when definitions, points, or game rules move', () => {
  const base = { definitions: 'base', points: 'mfm', datacards: 'rules' }
  expect(
    new Set([
      catalogueRevision(base),
      catalogueRevision({ ...base, definitions: 'new-base' }),
      catalogueRevision({ ...base, points: 'new-mfm' }),
      catalogueRevision({ ...base, datacards: 'new-rules' }),
    ]).size,
  ).toBe(4)
})

describe('a snapshot with no BSData definitions', () => {
  it('serves its rules version from VS Data: its books, Detachments and prices', () => {
    const directory = vsOnlySnapshot()
    try {
      const loaded = loadCatalogue(directory)!
      expect(loaded.servedEdition?.id).toBe(VS_ONLY_RULES_VERSION)
      expect(loaded.factions.find((faction) => faction.id === spaceMarines.catalogueId)?.references[0]?.datasheets).toBe(1)
      expect(bookIdsOf(loaded).has(spaceMarines.catalogueId)).toBe(true)
      expect(loaded.detachments.get(spaceMarines.catalogueId)?.options.map((option) => option.id)).toEqual([gladiusTaskForce.detachmentId])
      const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null }
      const pick = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, gladiusList, intercessorSquad.entryId)! }
      const { points, errors } = calculateRosterPrice({ ...list, units: [pick] }, loaded, null)!
      expect({ points, errors }).toEqual({ points: 85, errors: [] })

      // Loaded as its own rules version, as a request for one of its books reads it, its books carry that version's IDs.
      const edition = readCatalogueComposition(directory)!.editions.find((entry) => entry.base)!.edition
      const own = loadCatalogue(directory, edition, { snapshotDirectory: directory })!
      const book = editionCatalogueId(edition.id, spaceMarines.catalogueId)
      expect(own.edition?.id).toBe(edition.id)
      expect(bookIdsOf(own).has(book)).toBe(true)
      expect(own.detachments.get(book)?.options.map((option) => option.id)).toEqual([gladiusTaskForce.detachmentId])
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })

  it('gives the base’s own rules version what the base read, as if it had read the release itself', () => {
    const directory = vsOnlySnapshot()
    try {
      const edition = readCatalogueComposition(directory)!.editions.find((entry) => entry.base)!.edition
      const base = loadCatalogue(directory)!
      const { vs: _read, vsRosterIn: readIn, ...read } = loadCatalogue(directory, edition, { snapshotDirectory: directory })!
      // `vs` and `vsRosterIn` are functions, or hold some, over the same definitions, which never compare equal.
      const { vs: _shared, vsRosterIn: sharedIn, ...shared } = loadCatalogue(directory, edition, { snapshotDirectory: directory, base })!

      expect(shared).toEqual(read)
      // Either reads a pick kept in another rules version there, as the base does.
      expect([sharedIn, readIn].map((rosterIn) => rosterIn?.(edition.id)?.units)).toEqual([base.vsRoster!.units, base.vsRoster!.units])
      expect(shared.vsRoster).toBe(base.vsRoster)
      // Its own revision, over the base's prices and stat lines.
      expect(shared.revision).not.toBe(base.revision)
      expect([Object.keys(shared.vsPoints?.units ?? {}).length, shared.vsProfiles !== undefined]).toEqual([
        Object.keys(base.vsPoints!.units).length,
        true,
      ])
      expect(Object.keys(base.vsPoints!.units)).not.toHaveLength(0)
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })

  it('reads a rules version that froze IDs of its own from its own release, whatever the base read', () => {
    const directory = vsOnlySnapshot()
    try {
      const edition = readCatalogueComposition(directory)!.editions.find((entry) => entry.base)!.edition
      const id = Object.keys(legacyUnitIds)
        .find((key) => key.includes('~'))!
        .split('~')[0]!

      // The snapshot holds no release for that version, so reading its own finds nothing.
      expect(loadCatalogue(directory, { ...edition, id }, { snapshotDirectory: directory, base: loadCatalogue(directory)! })).toBeNull()
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })

  // A snapshot published before the catalogue went VS Data-only still pins and holds BSData's tree: it is read as one without.
  it('serves a snapshot that still holds a BSData tree from VS Data alone', () => {
    const directory = vsOnlySnapshot()
    try {
      const served = loadCatalogue(directory)!
      fs.mkdirSync(path.join(directory, 'definitions'))
      const squad = {
        id: intercessorSquad.entryId,
        name: 'Tree Squad',
        type: 'unit',
        costs: [{ name: 'pts', typeId: 'points', value: 999 }],
      }
      const book = { catalogue: { id: spaceMarines.catalogueId, name: 'Imperium - Adeptus Astartes', selectionEntries: [squad] } }
      fs.writeFileSync(path.join(directory, 'definitions', 'space-marines.json'), JSON.stringify(book))
      fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ definitions: 'tree', summaries: 'vs-only-fixture' }))
      const loaded = loadCatalogue(directory)!
      const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null }
      const pick = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, gladiusList, intercessorSquad.entryId)! }
      expect({
        factions: loaded.factions,
        detachments: [...loaded.detachments],
        points: calculateRosterPrice({ ...list, units: [pick] }, loaded, null)?.points,
      }).toEqual({ factions: served.factions, detachments: [...served.detachments], points: 85 })
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })
})
