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
    expect([
      price.points,
      price.units[0]?.enhancements,
      unavailablePriceSelections(list, loaded),
      stamped.points,
      stamped.units[0]?.enhancements,
      // It says which Detachment the Enhancement needs, by the records' names, rather than to reselect it.
      price.errors.filter((error) => error.entryId === reaver).map((error) => error.message),
    ]).toEqual([
      without.points,
      [],
      [{ pickIndex: 0, entryId: reaver, kind: 'vs', vs }],
      without.points,
      [],
      ['Brazenmaw needs the Blood Legion Detachment'],
    ])
  })

  // The Ultramarines' Gladius Task Force, another chapter's copy of it, which the frozen maps read as the same VS Data
  // Detachment, and a Chaos Daemons Detachment, none of them the book's to offer but the first.
  const gladius = 'd2dc-693e-b491-b16d'
  const otherChaptersGladius = 'profile-detachment-option-14f0-2e5f-1ef8-7d6a-f367-3240-47c1-7e1a'
  const bloodLegion = '21b4-7a36-fec6-b7ea'
  const captainWith = (detachmentIds: string[], enhancement?: string) => {
    const ultramarines = book('Imperium - Adeptus Astartes - Ultramarines')
    const captain = pickerUnitsFor(loaded, rules, ultramarines, '', 2000, [], [gladius]).find(
      (unit) => unit.name === 'Captain in Gravis Armour',
    )!.id
    const vs = vsFirstPickOf(loaded, { catalogueId: ultramarines, detachmentIds: [gladius] }, captain)!
    const list = {
      catalogueId: ultramarines,
      detachmentIds,
      disposition: null,
      limit: 2000,
      units: [{ entryId: captain, vs: { ...vs, enhancement } }],
    }
    return calculateRosterPrice(list, loaded, rules)!
  }

  it('keeps an Enhancement of a Detachment the list buys, beside another copy of it the book does not offer', { timeout: 60_000 }, () => {
    const standard = 'space-marines.gladius-task-force.standard-of-the-emperor-ascendant'
    expect(captainWith([gladius, otherChaptersGladius], standard).units[0]?.enhancements).toEqual(['Standard of the Emperor Ascendant'])
  })

  it('neither charges for nor builds the Enhancement of another book’s Detachment a list holds', { timeout: 60_000 }, () => {
    const foreign = captainWith([gladius, bloodLegion], 'chaos-daemons.blood-legion.brazenmaw')
    expect([foreign.points, foreign.units[0]?.enhancements]).toEqual([captainWith([gladius]).points, []])
  })
})
