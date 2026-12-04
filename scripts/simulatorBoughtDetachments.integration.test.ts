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

// The simulator reads a Detachment's rules and Stratagems only from a Detachment the list buys (`boughtDetachmentIds`).
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the Detachments a simulated list fights with', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  const book = (name: string) => [...loaded.index.catalogues.values()].find((catalogue) => catalogue.name === name)!.id

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  // A Titan army takes no Detachment, so one it still holds, as Blood Legion from its catalogue's options, brings nothing.
  it('brings no rules or Stratagems of a Detachment the list holds but does not buy', { timeout: 60_000 }, () => {
    const titans = book('Chaos - Titanicus Traitoris')
    const bloodLegion = loaded.detachments.get(titans)!.options.find((option) => option.name === 'Blood Legion')!.id
    const reaver = pickerUnitsFor(loaded, rules, titans, '').find((unit) => unit.name === 'Reaver Titan')!.id
    const picks = [{ entryId: reaver, vs: vsFirstPickOf(loaded, { catalogueId: titans, detachmentIds: [] }, reaver)! }]
    const ruleNames = (detachmentIds: string[]) =>
      rosterCombatants(loaded, rules, { catalogueId: titans, detachmentIds, picks, pickIndices: [0], inactivePicks: [] })[0]?.rules.map(
        (rule) => [rule.scope, rule.name],
      )
    expect(ruleNames([bloodLegion])).toEqual(ruleNames([]))
  })
})
