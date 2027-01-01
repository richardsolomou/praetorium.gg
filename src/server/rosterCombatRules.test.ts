import { describe, expect, it } from 'vitest'
import { combatRuleChoices, combatRuleDefault, combatRuleNotCalculated } from '../core/combatRules'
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
  squadRecordWith,
  squadProfileRecords,
  vsOnlyCatalogue,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'
import { vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsProfilesIndex } from '../shared/vsDataProfiles'
import { record } from '../core/vsRecord.fixtures'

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

it('treats a weapon label as an ability requirement only in catalogue releases before v1.15.0', () => {
  const rifle = `${intercessorSquad.unit}.bolt-rifle`
  const mode = `${rifle}-rapid`
  const released = vsOnlyLoaded(
    joinedRecords(squadProfileRecords, {
      definitions: {
        wargear: { [intercessorSquad.grenadeLauncher]: record('Grenade Launcher', { rules: ['precision-drill'] }) },
        'weapon-profile': {
          [mode]: record('Bolt Rifle (Precision Drill)', squadProfileRecords.definitions!['weapon-profile']![rifle]!.data),
        },
      },
    }),
  )
  const vsRoster = released.vsRoster!
  const { entryId } = intercessorSquad
  const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] }
  const modesIn = (release: string) => {
    const catalogue = vsOnlyProfiled({ ...released, vsRoster: { ...vsRoster, construction: { ...vsRoster.construction, release } } })
    const vs = vsFirstPickOf(catalogue, list, entryId)!
    const combatant = rosterCombatant(catalogue, null, { ...list, pickIndex: 0, picks: [{ entryId, vs }] })!
    return combatant.selected.profiles.map(({ id }) => id)
  }
  expect(modesIn('0.1.19')).not.toContain(mode)
  expect(modesIn('1.14.9')).not.toContain(mode)
  expect(modesIn('1.15.0')).toContain(mode)
  expect(modesIn('1.100.0')).toContain(mode)
  expect(modesIn('2.0.0')).toContain(mode)
})

it('keeps the existing simulator rule key for Super-heavy Walker linked by a datasheet', () => {
  const walker = 'shared.super-heavy-walker'
  const released = vsOnlyLoaded(
    joinedRecords(squadProfileRecords, {
      definitions: { unit: { [intercessorSquad.unit]: squadRecordWith({ armyRules: [walker] }) } },
    }),
  )
  const loaded = vsOnlyProfiled({
    ...released,
    vsRoster: {
      ...released.vsRoster!,
      facts: { [`ability:${walker}`]: textFactsOfVsData({ combat: { unresolved: 'Movement outside attacks.' } }) },
      abilities: { records: { byId: {}, bySheet: {} }, names: { [walker]: 'Super-heavy Walker' } },
    },
  })
  const rules = { core: [] } as unknown as LoadedRules
  const entryId = intercessorSquad.entryId
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] }
  const vs = vsFirstPickOf(loaded, list, entryId)!
  const combatant = rosterCombatant(loaded, rules, { ...list, picks: [{ entryId, vs }], pickIndex: 0 })
  expect(combatant?.rules.filter(({ vsDataId }) => vsDataId === walker).map(({ id }) => id)).toEqual([`army:${walker}`])
})

describe("the rules a list's army, its bought Detachment and their Stratagems bring by their VS Data records", () => {
  const army = spaceMarines.faction
  const ruleOf = (name: string) => `${gladiusTaskForce.id}.${name}`
  const released = vsOnlyLoaded(
    joinedRecords(squadProfileRecords, {
      definitions: {
        faction: { [army]: record('Adeptus Astartes', { armyRules: [`${army}.creed`, `${army}.oath`] }) },
        detachment: {
          [gladiusTaskForce.id]: record('Gladius Task Force', {
            faction: army,
            rules: [ruleOf('agenda'), ruleOf('muster'), ruleOf('brood')],
            stratagems: ['volley', 'feint', 'withdraw', 'ambush', 'snare', 'defiance', 'vow', 'dash'].map(ruleOf),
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
  // block back. Of the core Stratagems, Rapid Ingress's record writes no combat, and nor does Fire Overwatch's, which shoots
  // all the same. Brood fights,
  // but only under another Army Faction than this list's. Snare only slows an enemy unit. Defiance lets this squad's
  // destroyed models fight, though its record says it changes no attack, and Vow only a unit this squad is not, as Dash
  // moves only such a unit.
  const outside = textFactsOfVsData({ combat: null })
  const slowed = { units: 'selected', withinInches: 12, after: 'stratagem-used', lasts: 'phase', changes: { move: -2 } }
  const stays = (keywords: string[]) =>
    textFactsOfVsData({
      combat: null,
      extraAttacks: [{ kind: 'after-destroyed', attack: 'fight', to: 'unit', when: 'with-unit', lasts: 'phase', roll: { min: 4 } }],
      stratagemTarget: { count: 1, keywords },
    })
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
        [`ability:${ruleOf('brood')}`]: { ...shooting, armyFaction: 'GENESTEALER CULTS' },
        [`ability:${ruleOf('volley')}`]: shooting,
        [`ability:${ruleOf('withdraw')}`]: outside,
        [`ability:${ruleOf('ambush')}`]: textFactsOfVsData({ combat: { unresolved: 'Not read yet.' } }),
        [`ability:${ruleOf('snare')}`]: textFactsOfVsData({ enemyChanges: [slowed], stratagemTarget: { keywords: ['INFANTRY'] } }),
        [`ability:${ruleOf('defiance')}`]: stays(['INFANTRY']),
        [`ability:${ruleOf('vow')}`]: stays(['TERMINATOR']),
        [`ability:${ruleOf('dash')}`]: textFactsOfVsData({
          movement: [{ kind: 'extra-move', to: 'unit', move: 'normal', distance: 6, when: 'stratagem-used' }],
          stratagemTarget: { keywords: ['TERMINATOR'] },
        }),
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
          [ruleOf('brood')]: 'Brood',
          [ruleOf('feint')]: 'Feint',
          [ruleOf('withdraw')]: 'Withdraw',
          [ruleOf('ambush')]: 'Ambush',
          [ruleOf('snare')]: 'Snare',
          [ruleOf('defiance')]: 'Defiance',
          [ruleOf('vow')]: 'Vow',
          [ruleOf('dash')]: 'Dash',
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
  const fought = (catalogue = loaded) =>
    rosterCombatant(catalogue, rules, { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], picks: [squad], pickIndex: 0 })!
      .rules

  it("fields the army rule and the Detachment's rule under their cards, without words, leaving out those outside a fight or its Army Faction", () =>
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
      ['Snare', 'Stratagem'],
      ['Defiance', 'Stratagem'],
      ['Command Re-roll', '1 CP'],
      ['Fire Overwatch', '1 CP'],
    ]))

  it('fights a core Stratagem in the phases its VS Data record reaches, whatever phase its card is used in', () => {
    const rule = fought().find((candidate) => candidate.id === 'stratagem:core.command-re-roll')
    expect([rule?.phases, rule?.vsDataId]).toEqual([['ranged'], 'core.command-re-roll'])
  })

  it('uses the recorded Overwatch target and the referenced shooting profile', () => {
    const overwatch = (excluded: string[]) =>
      fought({
        ...loaded,
        vsRoster: {
          ...loaded.vsRoster!,
          facts: {
            ...loaded.vsRoster!.facts,
            'ability:core.fire-overwatch': {
              stratagemTarget: { allowed: [], excluded },
              snapShootingRule: 'core-rule:snap-shooting',
            },
            'core-rule:snap-shooting': { snapShootingProfile: { hitsOn: 5, range: 18 } },
          },
        },
      }).find((rule) => rule.vsDataId === 'core.fire-overwatch')
    expect(overwatch(['infantry'])).toBeUndefined()
    expect(combatRuleChoices(overwatch(['test keyword'])!)[0]?.effects[0]?.options).toEqual({ snapShooting: 5, snapShootingRange: 18 })
  })

  it('lists a Stratagem its record reads nothing for in both phases, as not calculated', () => {
    const read = fought()
    const feint = read.find((rule) => rule.name === 'Feint')
    expect([feint?.phases, combatRuleNotCalculated(feint!, ['attacker', 'defender'])]).toEqual([['ranged', 'melee'], true])
  })

  it('offers a Stratagem that lets destroyed models fight, off until the player uses it, and lists one that only slows an enemy', () => {
    const read = fought()
    const defiance = read.find((rule) => rule.name === 'Defiance')!
    expect([combatRuleDefault(defiance), combatRuleChoices(defiance).map(({ label }) => label), defiance.phases]).toEqual([
      0,
      ['Destroyed models fight on 4+, as their unit does'],
      ['melee'],
    ])
    expect(read.filter((rule) => rule.name === 'Snare').map((rule) => combatRuleNotCalculated(rule, ['attacker', 'defender']))).toEqual([
      true,
    ])
  })

  it('marks Feint, whose record holds no facts, as unrecorded, but not Ambush, whose record holds its combat back', () =>
    expect(
      fought()
        .filter((rule) => rule.unrecorded)
        .map((rule) => rule.name),
    ).toEqual(['Feint']))
})

describe("a unit's own VS Data records without a reading", () => {
  const scout = 'space-marines.test-scout'
  // Vigil's record writes no combat block, Watch has no record, Ambush's combat block is held back, March's is null and
  // Shroud's record states only the unit's detection range.
  const names = {
    [`${scout}.vigil`]: 'Vigil',
    [`${scout}.watch`]: 'Watch',
    [`${scout}.ambush`]: 'Ambush',
    [`${scout}.march`]: 'March',
    [`${scout}.shroud`]: 'Shroud',
  }
  const released = vsOnlyLoaded({
    definitions: {
      unit: {
        [scout]: record('Test Scout', {
          faction: spaceMarines.faction,
          coreAbilities: [],
          factionKeywords: ['ADEPTUS ASTARTES'],
          keywords: ['INFANTRY', 'ADEPTUS ASTARTES'],
          sizes: [1],
          abilities: Object.keys(names),
        }),
      },
      model: { [`${scout}.scout`]: record('Test Scout', { unit: scout, min: 1, max: 1, wargear: {} }) },
      // A unit VS Data prints no stat line for fields no sheet, so the simulator projects nothing for it.
      'unit-profile': {
        [`${scout}.line`]: record('Test Scout', {
          unit: scout,
          movement: 6,
          toughness: 4,
          save: 3,
          wounds: 2,
          leadership: 6,
          objectiveControl: 1,
        }),
      },
    },
    factions: [
      {
        id: spaceMarines.faction,
        detachments: [],
        units: [{ id: scout, name: 'Test Scout', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 60 }] }] }],
      },
    ],
  })
  const vsRoster = released.vsRoster!
  const catalogue = vsOnlyCatalogue({
    ...released,
    vsRoster: {
      ...vsRoster,
      facts: {
        ...vsRoster.facts,
        [`ability:${scout}.vigil`]: textFactsOfVsData({}),
        [`ability:${scout}.ambush`]: textFactsOfVsData({ combat: { unresolved: 'Not read yet.' } }),
        [`ability:${scout}.march`]: textFactsOfVsData({ combat: null }),
        [`ability:${scout}.shroud`]: textFactsOfVsData({ targeting: [{ to: 'unit', detectionRange: -3 }] }),
      },
      abilities: {
        ...(vsRoster.abilities ?? { records: { byId: {}, bySheet: {} } }),
        names: { ...vsRoster.abilities?.names, ...names },
      },
    },
  })
  // VS Data's stat lines by its own unit IDs, as the release loader indexes every unit it prices.
  const loaded = {
    ...catalogue,
    vsProfiles: vsProfilesIndex(vsRosterDefinitions(catalogue.vsRoster!), {}, null, [], () => undefined),
  }
  const entryId = `vs:${scout}`
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [...gladiusList.detachmentIds] }

  it('lists each gap as not calculated and unrecorded, as the army rule of that record is', () =>
    expect(
      rosterCombatant(loaded, null, { ...list, picks: [{ entryId, vs: vsFirstPickOf(loaded, list, entryId)! }], pickIndex: 0 })!
        .rules.filter((rule) => combatRuleNotCalculated(rule, ['attacker', 'defender']))
        .map(({ name, unrecorded }) => [name, Boolean(unrecorded)]),
    ).toEqual([
      ['Vigil', true],
      ['Watch', true],
      ['Ambush', false],
      ['Shroud', false],
    ]))
})
