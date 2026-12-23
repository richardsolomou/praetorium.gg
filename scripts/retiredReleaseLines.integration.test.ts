import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick, VsPick } from '../src/core/roster'
import { vsFirstPick } from '../src/core/unitChoices'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { savedVersionOf, vsDefinitionsOf, vsUnitIdOf } from '../src/shared/vsDataBuild'
import { SAVED_CHOICE_UNAVAILABLE } from '../src/shared/vsDataLegality'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsSummaries } from './lib/vsSnapshotPicks'

// Saved picks still hold the VS IDs of two retired rules versions, which the snapshot keeps only the construction files
// of (`summaries.earlier`), so each pick builds as it did when it was saved and neither version is offered again.
const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const RETIRED = ['legacy-rosters', 'marine-points-1013'] as const

describe.skipIf(!holdsSummaries(directory))('saved picks of a retired release line', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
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
  const errors = (catalogueId: string, pick: RosterPick) => {
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    return calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [pick] }, loaded, rules)!.errors.map(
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
  })

  it('builds a marine-points-1013 Custodes Witchseeker Squad', () => {
    const custodes = '1f19-6509-d906-ca10'
    const pick = savedPick('marine-points-1013', custodes, '23ec-128a-efbe-797f')
    expect(errors(custodes, pick)).toEqual([])
    expect(errors(custodes, onTheBase(pick))).toContain(SAVED_CHOICE_UNAVAILABLE)
  })

  // A pick filed under the line's prefix of its book but no rules version builds on the base, where its lance option
  // is retired: it asks to reselect in the book it is built in, rather than standing silently as the first loadout.
  it('asks to reselect a base pick filed under a retired line’s book', () => {
    const custodes = '1f19-6509-d906-ca10'
    const unit = 'adeptus-custodes.venatari-with-verutum-lances'
    const pick = {
      entryId: '15e2-1903-8d94-f574',
      catalogueId: `marine-points-1013~${custodes}`,
      vs: {
        models: { [`${unit}.venatari`]: 3 },
        options: { [`${unit}.venatari-custodian-venatari-lance`]: { [`${unit}.kinetic-destroyer-and-tarsis-buckler`]: 3 } },
      },
    } satisfies RosterPick
    expect(errors(custodes, pick)).toContain(SAVED_CHOICE_UNAVAILABLE)
  })
})
