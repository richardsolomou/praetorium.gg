import { describe, expect, it } from 'vitest'
import type { RosterPick } from '../core/roster'
import type { RemovedCoreAbility } from '../core/textFacts'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { calculateRosterPrice } from '../shared/pricing'
import { rosterLoadoutDatasheets, savedPickRead } from '../shared/rosterReads'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import {
  gladiusList,
  gladiusTaskForce,
  intercessorSquad,
  joinedRecords,
  spaceMarines,
  squadProfileRecords,
  squadRecordWith,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'
import { record } from '../core/vsRecord.fixtures'

// What a list's price lets an Intercessor Squad deploy by, and the chips its builder sheet shows, once a piece it carries
// takes abilities away or its Detachment's rule holds under another Army Faction. The rule and piece names are invented.
const squad = intercessorSquad.unit
const [heavyPack, shroudField, dropAssault] = [`${squad}.heavy-pack`, `${squad}.shroud-field`, `${gladiusTaskForce.id}.drop-assault`]
const rule = (id: string, name: string, fields: Record<string, unknown>) => ({
  kind: 'ability',
  id,
  aliases: [],
  name,
  summary: 'A rule.',
  data: { facts: { format: 'vs-data-facts', version: '1', fields } },
})
type Removal = { ability: string; to: 'unit' | 'leader'; core?: RemovedCoreAbility }

/**
 * The squad has Infiltrators, its Gladius Task Force's one rule gives it Deep Strike, and the Bolt Pistol every model
 * carries gives it Stealth; the Grenade Launcher brings a rule that takes `removed` away.
 */
function catalogueWith({
  removed = [],
  armyFaction,
  typedStealth = false,
  conditionalStealth = false,
}: {
  removed?: Removal[]
  armyFaction?: string
  typedStealth?: boolean
  conditionalStealth?: boolean
} = {}): LoadedCatalogue {
  const grant = (ability: string, more = {}) => ({ grants: { abilities: [{ ability, to: 'unit', named: true, ...more }] } })
  const records = {
    definitions: {
      detachment: { [gladiusTaskForce.id]: record('Gladius Task Force', { faction: spaceMarines.faction, rules: [dropAssault] }) },
      unit: { [squad]: squadRecordWith({ coreAbilities: [{ ability: 'infiltrators' }] }) },
      wargear: {
        [`${squad}.bolt-pistol`]: record('Bolt Pistol', { rules: [shroudField] }),
        [intercessorSquad.grenadeLauncher]: record('Grenade Launcher', { rules: [heavyPack] }),
      },
    },
    rules: [
      // VS Data states the Army Faction a rule holds under in its `detail`.
      rule(dropAssault, 'Drop Assault', {
        ...(armyFaction ? { detail: { armyFaction } } : {}),
        ...grant('Deep Strike', { core: { ability: 'deep-strike' } }),
      }),
      rule(
        shroudField,
        'Shroud Field',
        grant('Stealth', {
          ...(typedStealth ? { core: { ability: 'stealth' } } : {}),
          ...(conditionalStealth ? { against: ['psychic-attacks'] } : {}),
        }),
      ),
      rule(heavyPack, 'Heavy Pack', removed.length ? { removes: { abilities: removed } } : {}),
    ],
  }
  return vsOnlyProfiled(vsOnlyLoaded(joinedRecords(squadProfileRecords, records)))
}

const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [...gladiusList.detachmentIds] }
/** The squad as the builder first adds it, or with one Intercessor's Grenade Launcher. */
const squadPick = (loaded: LoadedCatalogue, launcher: boolean): RosterPick => {
  const first = vsFirstPickOf(loaded, list, intercessorSquad.entryId)!
  return {
    entryId: intercessorSquad.entryId,
    vs: launcher ? { ...first, options: { [intercessorSquad.wargearOption]: { [intercessorSquad.grenadeLauncher]: 1 } } } : first,
  }
}
const deploymentOf = (loaded: LoadedCatalogue, launcher: boolean) => {
  const priced = calculateRosterPrice({ ...gladiusList, ...list, disposition: null, units: [squadPick(loaded, launcher)] }, loaded, null)!
    .units[0]!
  return { formationOptions: priced.formationOptions, prebattleRules: priced.prebattleRules }
}
const chipsOf = (loaded: LoadedCatalogue, launcher: boolean) =>
  rosterLoadoutDatasheets(loaded, savedPickRead({ ...list, picks: [squadPick(loaded, launcher)] }, 0)!, null).selected?.abilities.map(
    ({ name }) => name,
  ) ?? []

describe('a VS pick carrying a piece that takes abilities away', () => {
  const removing = (to: Removal['to']) =>
    catalogueWith({ removed: ['Infiltrators', 'Deep Strike', 'Stealth'].map((ability) => ({ ability, to })) })

  it('deploys by neither its own Infiltrators nor the Deep Strike its Detachment gives, only while it carries the piece', () => {
    const loaded = removing('unit')
    expect([deploymentOf(loaded, false), deploymentOf(loaded, true)]).toEqual([
      { formationOptions: ['deep-strike'], prebattleRules: ['infiltrators'] },
      { formationOptions: [], prebattleRules: [] },
    ])
  })

  it('shows no chip for the Stealth its other wargear gives, only while it carries the piece', () => {
    const loaded = removing('unit')
    expect([chipsOf(loaded, false).includes('Stealth'), chipsOf(loaded, true).includes('Stealth')]).toEqual([true, false])
  })

  it('removes the matching typed chip and keeps an untyped namesake', () => {
    const removed = [{ ability: 'Stealth', core: { ability: 'stealth' }, to: 'unit' }] satisfies Removal[]
    const typed = catalogueWith({ removed, typedStealth: true })
    const namesake = catalogueWith({ removed })
    expect(chipsOf(typed, false)).toContain('Stealth')
    expect(chipsOf(typed, true)).not.toContain('Stealth')
    expect(chipsOf(namesake, true)).toContain('Stealth')
  })

  it('takes away a conditional grant by its typed ability', () => {
    const removed = [{ ability: 'Shrouded', core: { ability: 'stealth' }, to: 'unit' }] satisfies Removal[]
    const loaded = catalogueWith({ removed, typedStealth: true, conditionalStealth: true })
    expect(chipsOf(loaded, false)).toContain('Stealth*')
    expect(chipsOf(loaded, true)).not.toContain('Stealth*')
  })

  it('keeps every ability where the piece takes them from the leader of the unit it joins', () => {
    const loaded = removing('leader')
    expect(deploymentOf(loaded, true)).toEqual({ formationOptions: ['deep-strike'], prebattleRules: ['infiltrators'] })
    expect(chipsOf(loaded, true)).toContain('Stealth')
  })
})

describe('a Detachment rule held under one Army Faction', () => {
  it.each([
    ['the list’s own', 'ADEPTUS ASTARTES', ['deep-strike']],
    ['another', 'ADEPTUS CUSTODES', []],
  ])('gives the squad its Deep Strike under %s Army Faction', (_, armyFaction, formationOptions) =>
    expect(deploymentOf(catalogueWith({ armyFaction }), false).formationOptions).toEqual(formationOptions),
  )
})
