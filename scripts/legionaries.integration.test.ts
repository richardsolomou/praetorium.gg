import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const boltgun = 'chaos-space-marines.legionaries.legionary-boltgun'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('Legionaries added to a list', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('refuses a 10-model squad two of the same special weapon', () => {
    const catalogueId = loaded.factions.find((faction) => faction.name.endsWith('Chaos Space Marines'))!.id
    const detachmentIds = [loaded.detachments.get(catalogueId)!.options[0]!.id]
    const list = { catalogueId, detachmentIds, disposition: null, limit: 2000 }
    const legionaries = pickerUnitsFor(loaded, rules, catalogueId, '', 2000, [], detachmentIds).find((unit) => unit.name === 'Legionaries')!
    const first = vsFirstPickOf(loaded, list, legionaries.id)
    expect(first, 'new Legionaries start as a VS Data pick').toBeDefined()
    const vs = {
      ...first!,
      models: { 'chaos-space-marines.legionaries.aspiring-champion': 1, 'chaos-space-marines.legionaries.legionary': 9 },
      options: { ...first!.options, [boltgun]: { 'chaos-space-marines.legionaries.plasma-gun': 2 } },
    }
    const errors = calculateRosterPrice({ ...list, units: [{ entryId: legionaries.id, vs }] }, loaded, rules)!.errors
    expect(errors.map((error) => `${error.entryName}: ${error.message}`)).toContainEqual(
      expect.stringMatching(/^Legionaries: takes at most 1 Plasma gun, has 2$/),
    )
  })
})
