import { describe, expect, it } from 'vitest'
import { rosterCombatant } from '../shared/rosterCombatRules'
import type { LoadedRules } from '../shared/rules'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import {
  intercessorSquad,
  joinedRecords,
  spaceMarines,
  squadProfileRecords,
  squadRecordWith,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'

describe('an army rule that fights only by the abilities and keywords it grants', () => {
  const rules = {
    factionKeys: new Map(),
    byDetachment: new Map(),
    detachmentDetails: new Map(),
    core: [],
    coreDetails: [],
  } as Partial<LoadedRules> as LoadedRules
  const army = spaceMarines.faction
  const fightsFirst = { ability: 'Fights First', to: 'unit', named: true }
  const stealth = { ability: 'Stealth', to: 'unit', named: true }
  const grants = (blocks: Record<string, unknown>) => textFactsOfVsData({ combat: null, ...blocks })
  // The squad's datasheet holds Fights First and MARKERLIGHT, spelt in another case than VS Data's grants of them.
  const facts = {
    [`${army}.ward`]: grants({ grants: { abilities: [{ ...fightsFirst, ability: 'fights first' }] } }),
    [`${army}.mark`]: grants({ grants: { keywords: [{ keyword: 'MARKERLIGHT', to: 'unit' }] } }),
    [`${army}.veil`]: grants({ grants: { abilities: [stealth] } }),
    [`${army}.flight`]: grants({ grants: { keywords: [{ keyword: 'FLY', to: 'unit' }] } }),
    [`${army}.pair`]: grants({ grants: { abilities: [fightsFirst, stealth] } }),
    [`${army}.aegis`]: grants({ grants: { abilities: [fightsFirst] }, invulnerableSave: { roll: 4 } }),
    [`${army}.murk`]: grants({ grants: { abilities: [fightsFirst] }, unread: ['murk'] }),
    [`${army}.chosen`]: grants({ grants: { abilities: [fightsFirst, { ...stealth, picked: { count: 1 } }] } }),
  }
  const ids = Object.keys(facts)
  const first = `${intercessorSquad.unit}.fights-first`
  const released = vsOnlyLoaded(
    joinedRecords(squadProfileRecords, {
      definitions: {
        faction: { [army]: { name: 'Adeptus Astartes', data: { formatVersion: 2, armyRules: ids } } },
        unit: {
          [intercessorSquad.unit]: squadRecordWith({
            keywords: ['BATTLELINE', 'IMPERIUM', 'INFANTRY', 'ADEPTUS ASTARTES', 'INTERCESSOR SQUAD', 'MARKERLIGHT'],
            abilities: [first],
          }),
        },
      },
    }),
  )
  const loaded = vsOnlyProfiled({
    ...released,
    vsRoster: {
      ...released.vsRoster!,
      facts: Object.fromEntries(Object.entries(facts).map(([id, read]) => [`ability:${id}`, read])),
      abilities: {
        records: { byId: {}, bySheet: {} },
        names: { ...Object.fromEntries(ids.map((id) => [id, id])), [first]: 'Fights First' },
      },
    },
  })
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] as string[] }

  it('is left to the sheet only where it holds every grant, in any case, and the rule states nothing else that could fight', () =>
    expect(
      rosterCombatant(loaded, rules, {
        ...list,
        picks: [{ entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, list, intercessorSquad.entryId)! }],
        pickIndex: 0,
      })!
        .rules.filter((rule) => rule.id.startsWith('army:'))
        .map((rule) => rule.vsDataId),
    ).toEqual(['veil', 'flight', 'pair', 'aegis', 'murk', 'chosen'].map((rule) => `${army}.${rule}`)))
})
