import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const mechanicus = '77b9-2f66-3f9b-5cf3'
const cohortCybernetica = 'f67d-6f59-21b8-e1f9'
const cawl = { entryId: 'cb05-4e43-6776-3c51', warlord: 'c097-c2fe-be86-de31' }
const thulia = { entryId: '69bd-aee7-d0fc-e9ec', warlord: 'fbc0-2e23-5b31-1991', vs: 'adeptus-mechanicus.thulia-ghuld.thulia-ghuld' }

// Both are SUPREME COMMANDERs, who must be the Warlord only while no SUPREME COMMANDER is.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('two SUPREME COMMANDERs', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  const pricedBeside = (warlord: RosterPick) =>
    calculateRosterPrice(
      {
        catalogueId: mechanicus,
        detachmentIds: [cohortCybernetica],
        disposition: null,
        limit: 2000,
        units: [warlord, { entryId: cawl.entryId, models: 1, toggles: { [cawl.warlord]: 0 } }],
      },
      loaded,
      rules,
    )!
  const cawlMustLead = (warlord: RosterPick) =>
    pricedBeside(warlord).units[1]!.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.required)
  const vsThulia = { entryId: thulia.entryId, models: 1, vs: { models: { [thulia.vs]: 1 }, options: {}, warlord: thulia.vs } }

  it('leave the other free of the Warlord once one holds it', () => {
    expect(cawlMustLead({ entryId: thulia.entryId, models: 1, toggles: { [thulia.warlord]: 1 } })).toBe(false)
  })

  it('leave the other free of the Warlord once a VS pick of one holds it', () => {
    expect(cawlMustLead(vsThulia)).toBe(false)
  })

  it('leave one bound to be the Warlord while a Warlord who is no SUPREME COMMANDER holds it', () => {
    const dominus = 'adeptus-mechanicus.tech-priest-dominus.tech-priest-dominus'
    const entryId = [...loaded.index.datasheets.get(mechanicus)!].find(
      (id) => loaded.index.definitions.get(id)?.name === 'Tech-Priest Dominus',
    )!
    expect(cawlMustLead({ entryId, models: 1, vs: { models: { [dominus]: 1 }, options: {}, warlord: dominus } })).toBe(true)
  })

  it('count a VS pick of one as the Warlord the list needs', () => {
    expect(pricedBeside(vsThulia).errors.filter((error) => error.entryName === 'Warlord')).toEqual([])
  })
})
