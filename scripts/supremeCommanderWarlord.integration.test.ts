import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// Both are SUPREME COMMANDERs, who must be the Warlord only while no SUPREME COMMANDER is.
describe.skipIf(!holdsVsData(directory))('two SUPREME COMMANDERs', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  let list: { catalogueId: string; detachmentIds: string[] }
  /** The named unit as the builder adds it, the Warlord when `warlord`, else not. */
  const pick = (name: string, warlord: boolean) => {
    const first = firstPick(loaded, list, unitNamed(loaded, list.catalogueId, name))
    const { warlord: _warlord, ...vs } = first.vs!
    const model = Object.keys(vs.models)[0]!
    return { entryId: first.entryId, vs: warlord ? { ...vs, warlord: model } : vs } satisfies RosterPick
  }

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
    const catalogueId = bookNamed(loaded, 'Imperium - Adeptus Mechanicus')
    const cybernetica = loaded.detachments.get(catalogueId)!.options.find((option) => option.name === 'Cohort Cybernetica')!.id
    list = { catalogueId, detachmentIds: [cybernetica] }
  })

  const pricedBeside = (warlord: RosterPick) =>
    calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [warlord, pick('Belisarius Cawl', false)] }, loaded, rules)!
  const cawlMustLead = (warlord: RosterPick) =>
    pricedBeside(warlord).units[1]!.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.required)

  it('leave the other free of the Warlord once one holds it', () => {
    expect(cawlMustLead(pick('Thulia Ghuld', true))).toBe(false)
    expect(pricedBeside(pick('Thulia Ghuld', true)).errors.map((error) => error.message)).not.toContain(
      'Belisarius Cawl must be the warlord',
    )
  })

  it('leave one bound to be the Warlord while a Warlord who is no SUPREME COMMANDER holds it', () => {
    expect(cawlMustLead(pick('Tech-Priest Dominus', true))).toBe(true)
    expect(pricedBeside(pick('Tech-Priest Dominus', true)).errors.map((error) => [error.entryName, error.message])).toContainEqual([
      'Belisarius Cawl',
      'Belisarius Cawl must be the warlord',
    ])
  })

  it('count one as the Warlord the list needs', () => {
    expect(pricedBeside(pick('Thulia Ghuld', true)).errors.filter((error) => error.entryName === 'Warlord')).toEqual([])
  })
})
