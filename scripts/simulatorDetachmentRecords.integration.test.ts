import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// The simulator reads a book's army rules, and its bought Detachments' rules and Stratagems, from VS Data's records.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the rules a simulated list fights with', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  const book = (name: string) => [...loaded.index.catalogues.values()].find((catalogue) => catalogue.name === name)!.id
  const option = (catalogueId: string, name: string) => loaded.detachments.get(catalogueId)!.options.find((each) => each.name === name)!.id
  /** The rules the first unit the book's picker offers fights with under these Detachments. */
  const rulesOf = (catalogueId: string, detachmentIds: string[], unit?: string) => {
    const units = pickerUnitsFor(loaded, rules, catalogueId, '')
    const entryId = (unit ? units.find((candidate) => candidate.name === unit) : units[0])!.id
    const vs = vsFirstPickOf(loaded, { catalogueId, detachmentIds }, entryId)
    const picks = [{ entryId, ...(vs ? { vs } : {}) }]
    return rosterCombatants(loaded, rules, { catalogueId, detachmentIds, picks, pickIndices: [0], inactivePicks: [] })[0]?.rules ?? []
  }

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  // VS Data records each of these auras apart from the Detachment rule that grants it, with its own combat reading.
  it.each([
    { faction: 'Chaos - Thousand Sons', detachment: 'Changehost of Deceit', aura: 'Daemonic Illusions (Aura)' },
    { faction: 'Xenos - Necrons', detachment: 'Pantheon of Woe', aura: 'Distortion Fields (Aura)' },
  ])('calculates $aura, which $detachment’s record names', { timeout: 60_000 }, ({ faction, detachment, aura }) => {
    const catalogueId = book(faction)
    const read = rulesOf(catalogueId, [option(catalogueId, detachment)]).find((rule) => rule.name === aura)
    expect([read?.scope, Boolean(read?.reading?.compiled)]).toEqual(['detachment', true])
  })

  // A Titan army takes no Detachment, so one it still holds, as Blood Legion from its catalogue's options, brings nothing.
  it('brings no rules or Stratagems of a Detachment the list holds but does not buy', { timeout: 60_000 }, () => {
    const titans = book('Chaos - Titanicus Traitoris')
    const names = (detachmentIds: string[]) => rulesOf(titans, detachmentIds, 'Reaver Titan').map((rule) => [rule.scope, rule.name])
    expect(names([option(titans, 'Blood Legion')])).toEqual(names([]))
  })
})
