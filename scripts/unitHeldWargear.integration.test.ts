import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const necrons = 'b654-a18a-ea1-3bf2'

/** A battle's lines of models, which split off a model only for wargear a model carries, never for what the unit has. */
describe.skipIf(!holdsVsData(directory))('model lines for wargear', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  // A Chaos Icon is the Possessed's to carry, so the model carrying it stands on its own line.
  it('splits off the Possessed carrying a Chaos Icon', () => {
    const catalogueId = bookNamed(loaded, 'Chaos - Chaos Space Marines')
    const possessed = firstPick(loaded, { catalogueId, detachmentIds: [] }, unitNamed(loaded, catalogueId, 'Possessed'), {
      options: { 'chaos-space-marines.possessed.possessed-wargear': { 'chaos-space-marines.possessed.chaos-icon': 1 } },
    })
    const lines = calculateRosterPrice(
      { catalogueId, detachmentIds: [], disposition: null, limit: 3000, units: [possessed] },
      loaded,
      rules,
    )!.units[0]!.modelLines
    expect(lines?.find((line) => line.wargear.some((piece) => piece.name === 'Chaos Icon'))?.models).toBe(1)
  })

  // VS Data names no carrier for a Plasmacyte, which the unit has for every three of its Destroyers.
  it.each([
    { entryId: '2080-b768-3cd5-7665', unit: 'ophydian-destroyers', models: 3 },
    { entryId: '2080-b768-3cd5-7665', unit: 'ophydian-destroyers', models: 6 },
    { entryId: 'd353-6bfd-a702-7457', unit: 'skorpekh-destroyers', models: 3 },
    { entryId: 'd353-6bfd-a702-7457', unit: 'skorpekh-destroyers', models: 6 },
  ])('counts a VS pick of $models $unit with their Plasmacytes as one line of models', ({ entryId, unit, models }) => {
    const model = `necrons.${unit}.${unit.replace(/s$/, '')}`
    const plasmacytes = models / 3
    const vs = { models: { [model]: models }, options: { [`${model}-wargear`]: { [`necrons.${unit}.plasmacyte`]: plasmacytes } } }
    const priced = calculateRosterPrice(
      { catalogueId: necrons, detachmentIds: [], disposition: null, limit: 3000, units: [{ entryId, vs }] },
      loaded,
      rules,
    )!.units[0]!
    expect({
      modelLines: priced.modelLines,
      models: priced.size.models,
      plasmacytes: priced.wargear.find((piece) => piece.name === 'Plasmacyte')?.count,
    }).toEqual({ modelLines: undefined, models, plasmacytes })
  })
})
