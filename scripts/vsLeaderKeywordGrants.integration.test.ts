import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, pickSheet, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// A leader's rule that grants itself an ability only while it leads a named kind of unit finds that unit by its VS Data
// name and keywords where no catalogue tree defines it, as every unit is on a VS-only snapshot: both in deployment and on
// the sheet the builder shows.
describe.skipIf(!holdsVsData(directory))('Lord of the Host on a Lord Exultant', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  const lordLeading = (unit: string, attached = true) => {
    const catalogueId = bookNamed(loaded, "Chaos - Emperor's Children")
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const picks = [
      { ...firstPick(loaded, list, unitNamed(loaded, catalogueId, 'Lord Exultant')), ...(attached ? { attachedTo: 1 } : {}) },
      firstPick(loaded, list, unitNamed(loaded, catalogueId, unit)),
    ]
    const deployment = calculateRosterPrice({ ...list, units: picks, disposition: null, limit: 2000 }, loaded, rules)!.units[0]!
      .prebattleRules
    const sheet = pickSheet(loaded, rules, { ...list, picks, pickIndex: 0 })!
    return { deployment, sheet: sheet.abilities.filter((ability) => ability.kind === 'core').map((ability) => ability.name) }
  }

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('gives Infiltrators and Scouts while it leads an EMPEROR’S CHILDREN BATTLELINE unit', () => {
    const { deployment, sheet } = lordLeading('Infractors')
    expect(deployment).toEqual(expect.arrayContaining(['infiltrators', 'scouts']))
    expect(sheet).toEqual(expect.arrayContaining(['Infiltrators', 'Scouts 6"']))
  })

  it('gives neither while it leads another unit, or none', () => {
    for (const { deployment, sheet } of [lordLeading('Noise Marines'), lordLeading('Infractors', false)]) {
      expect(deployment ?? []).not.toEqual(expect.arrayContaining(['scouts']))
      expect(sheet).not.toContain('Infiltrators')
    }
  })
})
