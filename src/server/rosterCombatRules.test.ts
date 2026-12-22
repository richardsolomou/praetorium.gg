import { describe, expect, it } from 'vitest'
import { combatRuleRecord } from '../core/combatRules'
import type { CombatFacts } from '../core/combatReading'
import { bookOf, categories } from './catalogue.fixtures'
import type { LoadedRules } from '../shared/rules'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import {
  gladiusList,
  gladiusTaskForce,
  intercessorSquad,
  joinedRecords,
  spaceMarines,
  squadProfileRecords,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'

const aura =
  'While a friendly **ARMY** unit (excluding **MONSTER** and **TITANIC** units) is within 6" of this model, each time a model in that unit makes an attack, if that model has the **CULT** keyword or that enemy unit is the closest eligible target, that attack has the [SUSTAINED HITS 1] ability.'
const profile = (id: string, description: string) => ({
  id,
  name: id,
  typeName: 'Abilities',
  characteristics: [{ name: 'Description', $text: description }],
})
const book = bookOf({
  selectionEntries: [
    { id: 'recipient', name: 'Recipient', type: 'model', categoryLinks: categories('Faction: Army', 'Infantry', 'Cult') },
    { id: 'monster', name: 'Monster', type: 'model', categoryLinks: categories('Faction: Army', 'Monster') },
    {
      id: 'source',
      name: 'Source',
      type: 'model',
      categoryLinks: categories('Faction: Army', 'Infantry', 'Cult'),
      profiles: [
        profile('Support', aura),
        profile(
          'Protection',
          'While this model is within 3" of one or more other friendly CULT units, this model has the Lone Operative ability.',
        ),
      ],
    },
  ],
})
const input = { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'recipient' }, { entryId: 'source' }], pickIndex: 0 }

describe('roster support rules', () => {
  it('does not assume an invalid pick index selects the first model', () =>
    expect(rosterCombatant(book, null, { ...input, pickIndex: 3 })).toBeNull())
})

describe("the rules a list's army, its bought Detachment and their Stratagems bring by their VS Data records", () => {
  const army = spaceMarines.faction
  const ruleOf = (name: string) => `${gladiusTaskForce.id}.${name}`
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const released = vsOnlyLoaded(
    joinedRecords(squadProfileRecords, {
      definitions: {
        faction: { [army]: record('Adeptus Astartes', { armyRules: [`${army}.creed`, `${army}.oath`] }) },
        detachment: {
          [gladiusTaskForce.id]: record('Gladius Task Force', {
            faction: army,
            rules: [ruleOf('agenda'), ruleOf('muster')],
            stratagems: [ruleOf('volley'), ruleOf('feint'), ruleOf('withdraw'), ruleOf('ambush')],
          }),
        },
      },
    }),
  )
  const shooting = {
    combat: {
      judging: { target: null },
      readings: {},
      leaves: [
        {
          compiled: { choices: [{ label: 'Active', effects: [{ role: 'attacker', phases: ['ranged'] }] }], defaultChoice: 1 },
          legacy: [],
          legacyDefault: 0,
          roles: ['attacker'],
        },
      ],
    } as unknown as CombatFacts,
  }
  // Oath, Muster and Withdraw act wholly outside a fight, Feint's record holds no facts yet, and Ambush's holds its combat
  // block back. Of the core Stratagems, Rapid Ingress's record writes no combat and Fire Overwatch has none.
  const outside = textFactsOfVsData({ combat: null })
  const vsRoster = released.vsRoster!
  const loaded = vsOnlyProfiled({
    ...released,
    vsRoster: {
      ...vsRoster,
      facts: {
        [`ability:${army}.creed`]: shooting,
        [`ability:${army}.oath`]: outside,
        [`ability:${ruleOf('agenda')}`]: shooting,
        [`ability:${ruleOf('muster')}`]: outside,
        [`ability:${ruleOf('volley')}`]: shooting,
        [`ability:${ruleOf('withdraw')}`]: outside,
        [`ability:${ruleOf('ambush')}`]: textFactsOfVsData({ combat: { unresolved: 'Not read yet.' } }),
        'ability:core.command-re-roll': shooting,
        'ability:core.rapid-ingress': textFactsOfVsData({}),
      },
      abilities: {
        records: { byId: {}, bySheet: {} },
        names: {
          [`${army}.creed`]: 'Creed',
          [`${army}.oath`]: 'Oath',
          [ruleOf('agenda')]: 'Agenda',
          [ruleOf('muster')]: 'Muster',
          [ruleOf('feint')]: 'Feint',
          [ruleOf('withdraw')]: 'Withdraw',
          [ruleOf('ambush')]: 'Ambush',
        },
      },
    },
  })
  // The rules version types Volley alone, at 1 CP; VS Data names the Detachment's other Stratagems.
  const rules = {
    factionKeys: new Map(),
    byDetachment: new Map([[army, new Map([['gladius', [{ key: ruleOf('volley'), name: 'Volley', cp: 1, limit: 'phase' }]]])]]),
    detachmentDetails: new Map(),
    core: [
      { key: 'core.command-re-roll', name: 'Command Re-roll', cp: 1, limit: 'phase', phases: ['command'] },
      { key: 'core.rapid-ingress', name: 'Rapid Ingress', cp: 1, limit: 'phase', phases: ['movement'] },
      { key: 'core.fire-overwatch', name: 'Fire Overwatch', cp: 1, limit: 'turn', phases: ['movement', 'charge'] },
    ],
    coreDetails: [],
  } as Partial<LoadedRules> as LoadedRules
  const squad = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, gladiusList, intercessorSquad.entryId)! }
  // Read in each test, so a mutation run attributes what it reaches to that test.
  const fought = () =>
    rosterCombatant(loaded, rules, { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], picks: [squad], pickIndex: 0 })!.rules

  it("fields the army rule and the Detachment's rule under their cards, without words, leaving out those outside a fight", () =>
    expect(
      fought()
        .filter((rule) => rule.scope === 'detachment')
        .map(({ id, name, source, description, appliedAs, vsDataId }) => ({ id, name, source, description, appliedAs, vsDataId })),
    ).toEqual([
      { id: `army:${army}.creed`, name: 'Creed', source: 'Army rule', description: '', appliedAs: undefined, vsDataId: `${army}.creed` },
      {
        id: `detachment:${gladiusTaskForce.detachmentId}:Agenda`,
        name: 'Agenda',
        source: 'Gladius Task Force',
        description: '',
        appliedAs: ['Gladius Task Force'],
        vsDataId: ruleOf('agenda'),
      },
    ]))

  it('names each Stratagem by its cost, or as a Stratagem where the rules version types none, leaving out those no fight reads', () =>
    expect(
      fought()
        .filter((rule) => rule.scope === 'stratagem')
        .map(({ name, source }) => [name, source]),
    ).toEqual([
      ['Volley', '1 CP'],
      ['Feint', 'Stratagem'],
      ['Ambush', 'Stratagem'],
      ['Command Re-roll', '1 CP'],
    ]))

  it('fights a core Stratagem in the phases its VS Data record reaches, whatever phase its card is used in', () => {
    const rule = fought().find((candidate) => candidate.id === 'stratagem:core.command-re-roll')
    expect([rule?.phases, rule?.vsDataId]).toEqual([['ranged'], 'core.command-re-roll'])
  })

  it('lists a Stratagem its record reads nothing for in both phases, as not calculated', () => {
    const read = fought()
    const feint = read.find((rule) => rule.name === 'Feint')
    expect([feint?.phases, combatRuleRecord([read], {}).unsupported.includes('Feint')]).toEqual([['ranged', 'melee'], true])
  })

  it('marks Feint, whose record holds no facts, as unrecorded, but not Ambush, whose record holds its combat back', () =>
    expect(
      fought()
        .filter((rule) => rule.unrecorded)
        .map((rule) => rule.name),
    ).toEqual(['Feint']))
})
