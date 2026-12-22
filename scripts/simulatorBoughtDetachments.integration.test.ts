import { beforeAll, describe, expect, it } from 'vitest'
import { detachmentId } from '../src/server/combatTools'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// A simulated unit fights under the Detachments its list buys, never one the list only holds.
describe.skipIf(!holdsVsData(directory))('the Detachments a simulated list fights under', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  const book = (name: string) => bookNamed(loaded, name)
  const option = (catalogueId: string, name: string) => loaded.detachments.get(catalogueId)!.options.find((each) => each.name === name)!.id
  /** The named unit as the simulator projects it in a list holding these Detachments. */
  const combatantOf = (catalogueId: string, detachmentIds: string[], unit: string) => {
    const picks = [firstPick(loaded, { catalogueId, detachmentIds }, unitNamed(loaded, catalogueId, unit))]
    return rosterCombatants(loaded, rules, { catalogueId, detachmentIds, picks, pickIndices: [0], inactivePicks: [] })[0]
  }

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  // A Titan army takes no Detachment, so one a list of it still holds, as the Chaos Daemons' Blood Legion, brings nothing.
  it('brings no rules, saves or characteristics of a Detachment the list holds but does not buy', { timeout: 60_000 }, () => {
    const titans = book('Chaos - Titanicus Traitoris')
    const projected = (detachmentIds: string[]) => {
      const combatant = combatantOf(titans, detachmentIds, 'Chaos Reaver Titan')
      return {
        rules: combatant?.rules.map((rule) => [rule.scope, rule.name]),
        profiles: combatant?.selected.profiles.map((profile) => [profile.name, profile.values]),
      }
    }
    expect(projected([])).toEqual({ rules: expect.any(Array), profiles: expect.any(Array) })
    expect(projected([option(book('Chaos - Chaos Daemons'), 'Blood Legion')])).toEqual(projected([]))
  })

  // A simulation that names a Detachment the list can't take is refused, never run without it.
  it('refuses a named Detachment the list can’t take', { timeout: 60_000 }, () => {
    const titans = book('Chaos - Titanicus Traitoris')
    expect(() => detachmentId(loaded, titans, 'Blood Legion')).toThrow(
      'This faction has no detachment named Blood Legion. Its detachments are: none.',
    )
  })

  // Darkflight Pursuit, a Dark Angels Detachment, makes Outrider Squads BATTLELINE; a Blood Angels list holding it buys nothing.
  it('gives no keyword of a Detachment the list holds but does not buy', { timeout: 60_000 }, () => {
    const angels = book('Imperium - Adeptus Astartes - Blood Angels')
    const darkAngels = book('Imperium - Adeptus Astartes - Dark Angels')
    const keywords = (detachmentIds: string[]) => combatantOf(angels, detachmentIds, 'Outrider Squad')?.selected.keywords
    expect(keywords([option(darkAngels, 'Darkflight Pursuit')])).toEqual(keywords([]))
  })
})
