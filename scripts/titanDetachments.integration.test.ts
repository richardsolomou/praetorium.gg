import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice, unavailablePriceSelections } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a Titan army holding a Detachment', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  const book = (name: string) => [...loaded.index.catalogues.values()].find((catalogue) => catalogue.name === name)!.id

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  // A Titan army takes no Detachment, so it buys none it holds, and a VS Data pick names its Enhancement itself, even one a
  // copy or conversion stamped with the rules version it came from.
  it('pays for no Enhancement of it on a VS Data pick, stamped or not, which resets without it', { timeout: 60_000 }, () => {
    const titans = book('Chaos - Titanicus Traitoris')
    const bloodLegion = loaded.detachments.get(titans)!.options.find((option) => option.name === 'Blood Legion')!.id
    const reaver = pickerUnitsFor(loaded, rules, titans, '').find((unit) => unit.name === 'Reaver Titan')!.id
    const vs = vsFirstPickOf(loaded, { catalogueId: titans, detachmentIds: [] }, reaver)!
    const held = { ...vs, enhancement: 'chaos-daemons.blood-legion.brazenmaw' }
    const list = {
      catalogueId: titans,
      detachmentIds: [bloodLegion],
      disposition: null,
      limit: 3000,
      units: [{ entryId: reaver, vs: held }],
    }
    const without = calculateRosterPrice({ ...list, detachmentIds: [], units: [{ entryId: reaver, vs }] }, loaded, rules)!
    const price = calculateRosterPrice(list, loaded, rules)!
    const stamped = calculateRosterPrice(
      { ...list, units: [{ entryId: reaver, rulesVersion: 'current-rosters', vs: held }] },
      loaded,
      rules,
    )!
    expect([price.points, price.units[0]?.enhancements, unavailablePriceSelections(list, loaded), stamped.points]).toEqual([
      without.points,
      [],
      [{ pickIndex: 0, entryId: reaver, kind: 'vs', vs }],
      without.points,
    ])
  })
})
