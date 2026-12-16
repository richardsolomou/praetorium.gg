import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Selection } from '../src/core/evaluate'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { rosterDatasheetSelections } from '../src/shared/rosterDatasheetContext'
import type { LoadedRules } from '../src/shared/rules'
import { buildLoadoutPick, buildPick } from '../src/shared/vsDataBuild'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const aeldari = '34a5-8c7e-f468-82d1'
const wraithknight = '9049-3d27-e0d4-924b'
const leftArm = 'cf1d-2009-4d08-c00a/1603-a55a-1b30-74f4'
const heavyWraithcannon = '45fe-f9a6-a991-a2d1'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a saved pick read through its translation', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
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

  // Its kept catalogue choices change nothing it fights with, down to the order its weapons attack in, which main's
  // loadout tree took from the catalogue choice it kept.
  it('fights a translated War Dog Moirax exactly as the same pick picked today', () => {
    const chaosKnights = { catalogueId: '46d8-abc8-ef3a-9f85', detachmentIds: [] }
    const moirax = 'ac91-fe54-bd09-4145'
    const picked = {
      entryId: moirax,
      vs: {
        models: { 'chaos-knights.war-dog-moirax.war-dog-moirax': 1 },
        options: {
          'chaos-knights.war-dog-moirax.war-dog-moirax-graviton-pulsar': { 'chaos-knights.war-dog-moirax.conversion-beam-cannon': 1 },
        },
      },
    }
    // The catalogue choice the options map files that conversion beam cannon under.
    const kept = { ...picked, choices: { '8429-5740-f1fd-0046/f9a1-251a-ee9f-707f': 'cf3a-bab9-317c-17d6' } }
    const fought = (pick: typeof picked) =>
      rosterCombatant(loaded, rules, { ...chaosKnights, entryId: moirax, picks: [pick], pickIndex: 0 })!.carriers.map(
        (carrier) => `${carrier.name}: ${carrier.weapons.map((weapon) => weapon.name).join(', ')}`,
      )
    expect(fought(kept)).toEqual(fought(picked))
  })
})
