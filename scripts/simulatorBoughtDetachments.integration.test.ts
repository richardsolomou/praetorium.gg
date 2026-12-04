import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { detachmentId } from '../src/server/combatTools'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// A simulated unit fights under the Detachments its list buys, never one the list only holds.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the Detachments a simulated list fights under', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  const book = (name: string) => [...loaded.index.catalogues.values()].find((catalogue) => catalogue.name === name)!.id
  const option = (catalogueId: string, name: string) => loaded.detachments.get(catalogueId)!.options.find((each) => each.name === name)!.id
  /** The named unit as the simulator projects it in a list holding these Detachments. */
  const combatantOf = (catalogueId: string, detachmentIds: string[], unit: string) => {
    const entryId = pickerUnitsFor(loaded, rules, catalogueId, '').find((candidate) => candidate.name === unit)!.id
    const vs = vsFirstPickOf(loaded, { catalogueId, detachmentIds }, entryId)
    const picks = [{ entryId, ...(vs ? { vs } : {}) }]
    return rosterCombatants(loaded, rules, { catalogueId, detachmentIds, picks, pickIndices: [0], inactivePicks: [] })[0]
  }

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  // A Titan army takes no Detachment, so one it still holds, as Blood Legion from its catalogue's options, brings nothing.
  it('brings no rules, saves or characteristics of a Detachment the list holds but does not buy', { timeout: 60_000 }, () => {
    const titans = book('Chaos - Titanicus Traitoris')
    const projected = (detachmentIds: string[]) => {
      const combatant = combatantOf(titans, detachmentIds, 'Reaver Titan')
      return {
        rules: combatant?.rules.map((rule) => [rule.scope, rule.name]),
        profiles: combatant?.selected.profiles.map((profile) => [profile.name, profile.values]),
      }
    }
    expect(projected([option(titans, 'Blood Legion')])).toEqual(projected([]))
  })

  // A simulation that names a Detachment the list can't take is refused, never run without it.
  it('refuses a named Detachment the list can’t take', { timeout: 60_000 }, () => {
    const titans = book('Chaos - Titanicus Traitoris')
    expect(() => detachmentId(loaded, titans, 'Blood Legion')).toThrow("This faction's lists can't take the Blood Legion detachment.")
  })

  // Darkflight Pursuit, a Dark Angels Detachment, makes Outrider Squads BATTLELINE; a Blood Angels list holding it buys nothing.
  it('gives no keyword of a Detachment the list holds but does not buy', { timeout: 60_000 }, () => {
    const angels = book('Imperium - Adeptus Astartes - Blood Angels')
    const darkAngels = book('Imperium - Adeptus Astartes - Dark Angels')
    const keywords = (detachmentIds: string[]) => combatantOf(angels, detachmentIds, 'Outrider Squad')?.selected.keywords
    expect(keywords([option(darkAngels, 'Darkflight Pursuit')])).toEqual(keywords([]))
  })
})
