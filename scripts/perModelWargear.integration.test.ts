import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick, VsPick } from '../src/core/roster'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import { importRosterFile } from '../src/shared/rosterFiles'
import { exportRosterFile } from '../src/shared/rosterExport'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, pickSheet, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsVsData(directory))('wargear chosen for several models', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  /** The named unit as the builder first adds it, holding `options` on top. */
  const unitOf = (book: string, name: string, options: VsPick['options'] = {}) => {
    const catalogueId = bookNamed(loaded, book)
    const pick = firstPick(loaded, { catalogueId, detachmentIds: [] }, unitNamed(loaded, catalogueId, name))
    return { catalogueId, pick: { ...pick, vs: { ...pick.vs!, options: { ...pick.vs!.options, ...options } } } }
  }
  const priced = (catalogueId: string, pick: RosterPick) =>
    calculateRosterPrice({ catalogueId, detachmentIds: [], disposition: null, limit: 2000, units: [pick] }, loaded, rules)!

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('charges a storm shield once for every Deathwatch Terminator holding one', () => {
    const squad = 'deathwatch.deathwatch-terminator-squad'
    const { catalogueId, pick } = unitOf('Imperium - Adeptus Astartes - Deathwatch', 'Deathwatch Terminator Squad', {
      [`${squad}.deathwatch-terminator-power-fist-and-storm-bolter`]: { [`${squad}.storm-shield-and-thunder-hammer`]: 4 },
    })
    expect(priced(catalogueId, pick).points).toBe(230)
  })

  // VS Data fields the two Tomb Crawlers as one kind of model, each with his own twin gauss reaper, so one line counts both.
  it('prints the twin gauss reaper of each Tomb Crawler', () => {
    const { catalogueId, pick } = unitOf('Xenos - Necrons', 'Canoptek Tomb Crawlers')
    const sheet = pickSheet(loaded, rules, { catalogueId, detachmentIds: [], picks: [pick], pickIndex: 0 })
    expect(sheet?.profiles.flatMap((profile) => (/^twin gauss reaper$/i.test(profile.name) ? [profile.count] : []))).toEqual([2])
  })

  describe('a Terminator Squad with a cyclone missile launcher', () => {
    const cyclone = () =>
      unitOf('Imperium - Adeptus Astartes - Space Marines', 'Terminator Squad', {
        'space-marines.terminator-squad.terminator-wargear': { 'space-marines.terminator-squad.cyclone-missile-launcher': 1 },
      })

    it('pays for the cyclone beside the squad’s models', () => {
      const { catalogueId, pick } = cyclone()
      expect(priced(catalogueId, pick).points).toBe(200)
    })

    it('keeps the cyclone through its own text export', () => {
      const { catalogueId, pick } = cyclone()
      const roster = { catalogueId, detachmentIds: [], disposition: null, limit: 2000, name: 'Cyclone check', units: [pick] }
      const price = priced(catalogueId, pick)
      const { text } = exportRosterFile(roster, loaded, { ...price, disposition: price.disposition ?? null }, [])
      expect(importRosterFile({ file: text }, loaded, undefined, rules).currentPoints).toBe(200)
    })

    it('keeps the cyclone from a New Recruit list', () => {
      const file = `Cyclone check (200 Points)

Space Marines
Gladius Task Force (1 Detachment Points)
Take and Hold
Strike Force (2,000 Points)

OTHER DATASHEETS

Terminator Squad (200 Points)
  • 1x Terminator Sergeant
     ◦ 1x Power weapon
     ◦ 1x Storm bolter
  • 4x Terminator
     ◦ 1x Cyclone missile launcher
     ◦ 3x Power fist
     ◦ 1x Power fist
     ◦ 4x Storm bolter

Exported with New Recruit v36.49, Data Version: v2`
      expect(importRosterFile({ file }, loaded, undefined, rules).currentPoints).toBe(200)
    })
  })
})
