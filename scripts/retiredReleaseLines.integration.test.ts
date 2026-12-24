import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { editionCatalogueId } from '../src/core/catalogueEdition'
import type { RosterPick, VsPick } from '../src/core/roster'
import { vsFirstPick } from '../src/core/unitChoices'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { loadCatalogue } from '../src/server/catalogueIndex'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { savedVersionOf, vsDefinitionsOf, vsUnitIdOf } from '../src/shared/vsDataBuild'
import { SAVED_CHOICE_UNAVAILABLE } from '../src/shared/vsDataLegality'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsSummaries } from './lib/vsSnapshotPicks'

// Saved picks still hold the VS IDs of two retired rules versions, which the snapshot keeps only the construction files
// of (`summaries.earlier`), so each pick builds as it did when it was saved and neither version is offered again.
const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const RETIRED = ['legacy-rosters', 'marine-points-1013'] as const

describe.skipIf(!holdsSummaries(directory))('saved picks of a retired release line', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  /** A pick as the retired version saved it: its first pick there, with `options` over it. */
  function savedPick(rulesVersion: string, catalogueId: string, entryId: string, options: VsPick['options'] = {}) {
    const saved = savedVersionOf(loaded, rulesVersion)!
    const unit = vsUnitIdOf(saved, catalogueId, entryId)!
    const {
      unit: _unit,
      size: _size,
      models = {},
      options: first = {},
      ...held
    } = vsFirstPick(vsDefinitionsOf(saved)!, unit, {
      roster: { faction: '', detachments: [] },
    })
    return { entryId, vs: { ...held, models, options: { ...first, ...options } }, rulesVersion } satisfies RosterPick
  }
  const errors = (catalogueId: string, pick: RosterPick, catalogue = loaded) => {
    const list = { catalogueId, detachmentIds: [catalogue.detachments.get(catalogueId)!.options[0]!.id] }
    return calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [pick] }, catalogue, rules)!.errors.map(
      (error) => error.message,
    )
  }
  const onTheBase = ({ rulesVersion: _version, ...pick }: RosterPick) => pick

  it('keeps each line readable without offering it as a rules version', () => {
    const offered = readCatalogueComposition(directory)!.editions.map((entry) => entry.edition.id)
    for (const line of RETIRED) {
      expect(offered).not.toContain(line)
      expect(fs.existsSync(path.join(directory, 'summaries', `${line}.construction.json`))).toBe(true)
      // The summaries file is what the reference and rules readers list a version by.
      expect(fs.existsSync(path.join(directory, 'summaries', `${line}.json`))).toBe(false)
    }
  })

  it('builds a legacy-rosters Intercessor Squad holding a choice only that version offered', () => {
    const marines = '4ef9-15ce-e3e6-36de'
    const pick = savedPick('legacy-rosters', marines, '85b1-eb9a-17a6-e5be', {
      'space-marines.intercessor-squad.intercessor-wargear': { 'space-marines.intercessor-squad.astartes-grenade-launcher': 1 },
    })
    expect(errors(marines, pick)).toEqual([])
    expect(errors(marines, onTheBase(pick))).toContain(SAVED_CHOICE_UNAVAILABLE)

    // A list on the current version's own ID of the book reads that version's own catalogue.
    const { edition } = readCatalogueComposition(directory)!.editions.find((entry) => entry.base)!
    const own = loadCatalogue(directory, edition, { snapshotDirectory: directory, base: loaded })!
    const ownBook = editionCatalogueId(edition.id, marines)
    expect(errors(ownBook, pick, own)).toEqual([])
    expect(errors(ownBook, onTheBase(pick), own)).toContain(SAVED_CHOICE_UNAVAILABLE)
  })

  it('builds a marine-points-1013 Custodes Witchseeker Squad', () => {
    const custodes = '1f19-6509-d906-ca10'
    const pick = savedPick('marine-points-1013', custodes, '23ec-128a-efbe-797f')
    expect(errors(custodes, pick)).toEqual([])
    expect(errors(custodes, onTheBase(pick))).toContain(SAVED_CHOICE_UNAVAILABLE)
  })

  // A pick filed under the line's prefix of its book but no rules version builds on the base, where Venatari Custodians
  // are a datasheet per loadout.
  describe('a base Venatari pick filed under a retired line’s book', () => {
    const custodes = '1f19-6509-d906-ca10'
    const unit = 'adeptus-custodes.venatari-with-verutum-lances'
    const priced = (pick: RosterPick) => {
      const list = { catalogueId: custodes, detachmentIds: [loaded.detachments.get(custodes)!.options[0]!.id] }
      return calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [pick] }, loaded, rules)!
    }
    const saved = (swapped: number) =>
      priced({
        entryId: '15e2-1903-8d94-f574',
        catalogueId: `marine-points-1013~${custodes}`,
        vs: {
          models: { [`${unit}.venatari`]: 3 },
          options: { [`${unit}.venatari-custodian-venatari-lance`]: { [`${unit}.kinetic-destroyer-and-tarsis-buckler`]: swapped } },
        },
      })

    it.each([
      [0, 'pc-312dec2428fb16de3cf10023'],
      [3, 'pc-9d2efb88504315c54ff6d340'],
    ])('with %i swapped is priced as the datasheet its whole squad was armed as', (swapped, entryId) => {
      const added = priced({ entryId, vs: vsFirstPickOf(loaded, { catalogueId: custodes, detachmentIds: [] }, entryId)! }).units[0]!
      const { units, errors: found } = saved(swapped)
      expect(found).toEqual([])
      expect(units[0]).toMatchObject({ name: added.name, points: added.points })
    })

    it('asks to reselect a squad that mixed the two, which no datasheet fields', () => {
      expect(saved(1).errors.map((error) => error.message)).toContain(SAVED_CHOICE_UNAVAILABLE)
    })
  })
})
