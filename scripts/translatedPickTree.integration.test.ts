import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Selection } from '../src/core/evaluate'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterDatasheetSelections } from '../src/shared/rosterDatasheetContext'
import { buildLoadoutPick, buildPick } from '../src/shared/vsDataBuild'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const aeldari = '34a5-8c7e-f468-82d1'
const wraithknight = '9049-3d27-e0d4-924b'
const leftArm = 'cf1d-2009-4d08-c00a/1603-a55a-1b30-74f4'
const heavyWraithcannon = '45fe-f9a6-a991-a2d1'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a saved pick read through its translation', () => {
  let loaded: LoadedCatalogue

  beforeAll(() => {
    ;({ catalogue: loaded } = loadSnapshot(directory))
  })

  const list = { catalogueId: aeldari, detachmentIds: [] }
  const vs = {
    models: {},
    options: { 'aeldari.wraithknight.wraithknight-scattershield': { 'aeldari.wraithknight.heavy-wraithcannon': 1 } },
  }
  const translated = {
    entryId: wraithknight,
    choices: { [leftArm]: heavyWraithcannon },
    spreads: { [leftArm]: { [heavyWraithcannon]: 1 } },
    vs,
  }
  const names = (selection: Selection): string[] => [
    loaded.index.definitions.get(selection.id)?.name ?? '',
    ...(selection.selections ?? []).flatMap(names),
  ]

  // VS Data arms a VS pick, so the catalogue choices a translation kept beside its `vs` arm neither of its trees.
  it('builds both trees of a Wraithknight from its VS Data choices alone, whatever catalogue choices it kept', () => {
    const fresh = { entryId: wraithknight, vs }
    expect(buildPick(loaded, translated, list, {})!.selection).toEqual(buildPick(loaded, fresh, list, {})!.selection)
    const loadout = buildLoadoutPick(loaded, translated, list, {})!.selection!
    expect(loadout).toEqual(buildLoadoutPick(loaded, fresh, list, {})!.selection)
    // The loadout tree still takes the heavy wraithcannon its VS Data choice swaps the scattershield for.
    expect(names(loadout)).not.toContain('Scattershield')
  })

  // Every reader takes a VS pick's default tree; only #3397's catalogue reads take its loadout tree (`withVsLoadoutTrees`).
  it("projects a Wraithknight's default tree for its list, and its loadout tree only when asked", () => {
    const projection = rosterDatasheetSelections(loaded, { ...list, picks: [translated] })
    const unit = projection.detachments.length
    expect([names(projection.selections[unit]!), names(projection.loadoutSelections()[unit]!)]).toEqual([
      expect.arrayContaining(['Scattershield']),
      expect.not.arrayContaining(['Scattershield']),
    ])
  })
})
