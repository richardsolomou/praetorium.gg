import { describe, expect, it } from 'vitest'
import { battleChoices } from '../core/battleChoices'
import { combatRuleAppliesTo, combatRuleChoices, combatRuleRecord } from '../core/combatRules'
import { bookOf, bookWithFacts, categories, testVsRoster, vsRecord as record } from './catalogue.fixtures'
import type { LoadedRules } from '../shared/rules'
import { datasheetAbilitiesIn, datasheetIn } from '../shared/catalogue'
import { datasheetCombatant, rosterCombatant, type RosterRecoveryRule } from '../shared/rosterCombatRules'
import { rosterCombatants } from '../shared/rosterCombatants'
import { frozenCombatants, frozenCombatIn } from '../shared/frozenCombat'
import { rosterDatasheetContext } from '../shared/rosterDatasheetContext'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import type { CombatFacts } from '../core/combatReading'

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
  it('offers a marked-enemy bonus to its friendly recipient from another roster unit', () => {
    const loaded = bookOf({
      selectionEntries: [
        { id: 'recipient', name: 'Recipient', type: 'model', categoryLinks: categories('Army') },
        {
          id: 'source',
          name: 'Source',
          type: 'model',
          categoryLinks: categories('Army'),
          profiles: [
            profile(
              'Mark',
              'At the start of the Fight phase, select one enemy unit within Engagement Range of this model. Until the end of the phase, each time a friendly ARMY model makes an attack that targets that unit, you can re-roll a Wound roll of 1.',
            ),
          ],
        },
      ],
    })
    expect(rosterCombatant(loaded, null, input)?.rules.flatMap(combatRuleChoices)).toEqual([
      {
        label: 'Selected target within Engagement Range · Against the selected target',
        effects: [{ role: 'attacker', phases: ['melee'], options: { woundReroll: 'ones' } }],
      },
    ])
  })
  const selectionBook = bookOf({
    selectionEntries: [
      { id: 'construct', name: 'Construct', type: 'model', categoryLinks: categories('Army Construct') },
      { id: 'titanic', name: 'Titanic', type: 'model', categoryLinks: categories('Army Construct', 'Titanic') },
      { id: 'other', name: 'Other', type: 'model', categoryLinks: categories('Infantry') },
      {
        id: 'source',
        name: 'Source',
        type: 'model',
        categoryLinks: categories('Infantry'),
        profiles: [
          profile(
            'Selected support',
            'Once per turn, in your Movement phase, when this model starts or ends a move, select one friendly Army Construct unit within 6" of this model (excluding Titanic units) and one enemy unit visible to this model. Until the start of your next Movement phase, weapons equipped by models in that friendly unit have the [Sustained Hits 1] ability while targeting that enemy unit.',
          ),
        ],
      },
    ],
  })
  it('offers calculated selected support only to the eligible recipient', () => {
    const result = rosterCombatant(selectionBook, null, { ...input, picks: [{ entryId: 'construct' }, { entryId: 'source' }] })
    expect(result?.rules.flatMap(combatRuleChoices)).toEqual([
      {
        label: 'Selected within 6" · Against the selected target',
        effects: [{ role: 'attacker', phases: ['ranged', 'melee'], keyword: 'Sustained Hits 1' }],
      },
    ])
  })
  it.each(['titanic', 'other', 'source'])('omits selected support for the ineligible %s recipient', (entryId) => {
    expect(rosterCombatant(selectionBook, null, { ...input, picks: [{ entryId }, { entryId: 'source' }] })?.rules).toEqual([])
  })
  it('hides an unsupported candidate through the shared simulator visibility predicate', () => {
    const loaded = bookOf({
      selectionEntries: [
        {
          id: 'recipient',
          name: 'Recipient',
          type: 'model',
          profiles: [
            profile('Ceremonial marksmen', 'Weapons equipped by this unit have the [PRECISION] ability. These warriors are legends.'),
          ],
        },
      ],
    })
    const rule = rosterCombatant(loaded, null, { ...input, picks: [{ entryId: 'recipient' }] })?.rules[0]
    expect(rule).toMatchObject({ name: 'Ceremonial marksmen' })
    expect(rule && combatRuleAppliesTo(rule, 'attacker')).toBe(false)
  })
  it('offers the aura from another active unit with the recipient keywords', () => {
    const rule = rosterCombatant(book, null, input)?.rules.find((candidate) => candidate.name === 'Support')
    expect(rule && combatRuleChoices(rule)[0]?.label).toBe('Within 6"')
  })
  it('excludes support from a destroyed, embarked, or reserve source', () =>
    expect(rosterCombatant(book, null, { ...input, inactivePicks: [1] })?.rules).toEqual([]))
  it('does not grant a source-only defence to a nearby recipient', () =>
    expect(rosterCombatant(book, null, input)?.rules.some((rule) => rule.name === 'Protection')).toBe(false))
  it('excludes explicitly forbidden recipients', () =>
    expect(rosterCombatant(book, null, { ...input, picks: [{ entryId: 'monster' }, { entryId: 'source' }] })?.rules).toEqual([]))
  it('does not assume an invalid pick index selects the first model', () =>
    expect(rosterCombatant(book, null, { ...input, pickIndex: 3 })).toBeNull())
  it('reads the same selected abilities without projecting source weapons', () => {
    const context = rosterDatasheetContext(book, { ...input, pickIndex: 1 })!
    expect(datasheetAbilitiesIn(book, 'cat', 'source', context)?.abilities).toEqual(datasheetIn(book, 'cat', 'source', context)?.abilities)
  })
  it('keeps recipient keywords in the support projection', () => {
    const context = rosterDatasheetContext(book, { ...input, pickIndex: 1 })!
    expect(datasheetAbilitiesIn(book, 'cat', 'source', context)?.keywords).toContain('Cult')
  })
})

const commandRules = {
  factionKeys: new Map(),
  byDetachment: new Map(),
  detachmentDetails: new Map(),
  core: [{ key: 'core.command-re-roll', name: 'Command Re-roll', cp: 1, limit: 'phase', phases: ['command'] }],
  coreDetails: [],
} as Partial<LoadedRules> as LoadedRules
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

it('fights a core Stratagem in the phases its VS Data record reaches, whatever phase its card is used in', () => {
  const vsRoster = testVsRoster({ definitions: {} })
  const loaded = { ...book, vsRoster: { ...vsRoster, facts: { 'ability:core.command-re-roll': shooting } } } as typeof book
  const rule = rosterCombatant(loaded, commandRules, input)?.rules.find((candidate) => candidate.id === 'stratagem:core.command-re-roll')
  expect([rule?.phases, rule?.vsDataId]).toEqual([['ranged'], 'core.command-re-roll'])
})

describe("the rules a list's army, its bought Detachment and their Stratagems bring by their VS Data records", () => {
  const hostBook = bookOf({
    sharedSelectionEntries: [
      {
        id: 'detachment',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'cartel', name: 'Cartel', type: 'upgrade' }] },
        ],
      },
    ],
    selectionEntries: [{ id: 'warrior', name: 'Warrior', type: 'model', categoryLinks: categories('Faction: Host', 'Infantry') }],
  })
  const vsRoster = testVsRoster(
    {
      definitions: {
        faction: { host: record('Host', { armyRules: ['host.creed', 'host.oath'] }) },
        detachment: {
          'host.cartel': record('Cartel', {
            faction: 'host',
            rules: ['host.cartel.agenda', 'host.cartel.muster'],
            stratagems: ['host.cartel.volley', 'host.cartel.feint', 'host.cartel.withdraw', 'host.cartel.ambush'],
          }),
        },
      },
    },
    { books: { cat: 'host' }, detachments: { cartel: 'host.cartel' } },
  )
  // Oath, Muster and Withdraw act wholly outside a fight, Feint's record holds no facts yet, and Ambush's holds its combat
  // block back. Of the core Stratagems, Rapid Ingress's record writes no combat and Fire Overwatch has none.
  const outside = textFactsOfVsData({ combat: null })
  const loaded = {
    ...hostBook,
    vsRoster: {
      ...vsRoster,
      facts: {
        'ability:host.creed': shooting,
        'ability:host.oath': outside,
        'ability:host.cartel.agenda': shooting,
        'ability:host.cartel.muster': outside,
        'ability:host.cartel.volley': shooting,
        'ability:host.cartel.withdraw': outside,
        'ability:host.cartel.ambush': textFactsOfVsData({ combat: { unresolved: 'Not read yet.' } }),
        'ability:core.command-re-roll': shooting,
        'ability:core.rapid-ingress': textFactsOfVsData({}),
      },
      abilities: {
        records: { byId: {}, bySheet: {} },
        names: {
          'host.creed': 'Creed',
          'host.oath': 'Oath',
          'host.cartel.agenda': 'Agenda',
          'host.cartel.muster': 'Muster',
          'host.cartel.feint': 'Feint',
          'host.cartel.withdraw': 'Withdraw',
          'host.cartel.ambush': 'Ambush',
        },
      },
    },
  } as typeof hostBook
  // The rules version types Volley alone, at 1 CP; VS Data names the Detachment's other Stratagems.
  const rules = {
    ...commandRules,
    byDetachment: new Map([['host', new Map([['cartel', [{ key: 'host.cartel.volley', name: 'Volley', cp: 1, limit: 'phase' }]]])]]),
    core: [
      ...commandRules.core,
      { key: 'core.rapid-ingress', name: 'Rapid Ingress', cp: 1, limit: 'phase', phases: ['movement'] },
      { key: 'core.fire-overwatch', name: 'Fire Overwatch', cp: 1, limit: 'turn', phases: ['movement', 'charge'] },
    ],
  } as Partial<LoadedRules> as LoadedRules
  // Read in each test, so a mutation run attributes what it reaches to that test.
  const fought = () =>
    rosterCombatant(loaded, rules, { catalogueId: 'cat', detachmentIds: ['cartel'], picks: [{ entryId: 'warrior' }], pickIndex: 0 })!.rules

  it("fields the army rule and the Detachment's rule under their cards, without words, leaving out those outside a fight", () =>
    expect(
      fought()
        .filter((rule) => rule.scope === 'detachment')
        .map(({ id, name, source, description, appliedAs, vsDataId }) => ({ id, name, source, description, appliedAs, vsDataId })),
    ).toEqual([
      { id: 'army:host.creed', name: 'Creed', source: 'Army rule', description: '', appliedAs: undefined, vsDataId: 'host.creed' },
      {
        id: 'detachment:cartel:Agenda',
        name: 'Agenda',
        source: 'Cartel',
        description: '',
        appliedAs: ['Cartel'],
        vsDataId: 'host.cartel.agenda',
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

// The records VS Data gives a Scout of its own: Vigil's writes no combat block and Watch has none yet, both gaps in the
// data; Ambush's holds its combat block back and March's says it takes no part in a fight, so neither is.
describe("a unit's own VS Data records without a reading", () => {
  const names = { 'host.vigil': 'Vigil', 'host.watch': 'Watch', 'host.ambush': 'Ambush', 'host.march': 'March' }
  const scoutBook = bookOf({
    selectionEntries: [{ id: 'scout', name: 'Scout', type: 'model', categoryLinks: categories('Faction: Host') }],
  })
  const vsRoster = testVsRoster(
    { definitions: { faction: { host: record('Host', {}) }, unit: { 'host.scout': record('Scout', { faction: 'host', sizes: [1] }) } } },
    { books: { cat: 'host' }, units: { scout: 'host.scout' } },
    () => 'Scout',
  )
  const loaded = {
    ...scoutBook,
    vsRoster: {
      ...vsRoster,
      facts: {
        'ability:host.vigil': textFactsOfVsData({}),
        'ability:host.ambush': textFactsOfVsData({ combat: { unresolved: 'Not read yet.' } }),
        'ability:host.march': textFactsOfVsData({ combat: null }),
      },
      abilities: { records: { byId: {}, bySheet: {} }, names, unitRules: { 'host.scout': Object.keys(names) } },
    },
  } as typeof scoutBook

  it('lists each gap as not calculated and unrecorded, as the army rule of that record is', () =>
    expect(
      rosterCombatant(loaded, null, { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'scout' }], pickIndex: 0 })!
        .rules.filter((rule) => combatRuleRecord([[rule]], {}).unsupported.length)
        .map(({ name, unrecorded }) => [name, Boolean(unrecorded)]),
    ).toEqual([
      ['Vigil', true],
      ['Watch', true],
      ['Ambush', false],
    ]))
})

// T'au Drones: no datasheet prints it, as each drone a unit fits prints its own rule, and its record reads only roles.
describe('an army rule no datasheet prints, whose record reads nothing but roles', () => {
  const hostBook = bookOf({
    selectionEntries: [{ id: 'warrior', name: 'Warrior', type: 'model', categoryLinks: categories('Faction: Host', 'Infantry') }],
  })
  const rolesOnly = {
    combat: {
      judging: { target: null },
      readings: {},
      leaves: [{ compiled: null, legacy: [], legacyDefault: 0, roles: ['attacker', 'defender'] }],
    } as unknown as CombatFacts,
  }
  const armyRuleIds = (printing: readonly string[]) => {
    const vsRoster = testVsRoster(
      {
        definitions: {
          faction: { host: record('Host', { armyRules: ['host.creed', 'host.drones'] }) },
          unit: { 'host.scout': record('Scout', { faction: 'host', keywords: [], sizes: [1], armyRules: printing }) },
        },
      },
      { books: { cat: 'host' } },
    )
    const loaded = {
      ...hostBook,
      vsRoster: {
        ...vsRoster,
        facts: { 'ability:host.creed': shooting, 'ability:host.drones': rolesOnly },
        abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.creed': 'Creed', 'host.drones': 'Drones' } },
      },
    } as typeof hostBook
    return rosterCombatant(loaded, commandRules, { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'warrior' }], pickIndex: 0 })!
      .rules.filter((rule) => rule.id.startsWith('army:'))
      .map((rule) => rule.id)
  }

  it('is left to what the datasheets print', () => expect(armyRuleIds(['host.creed'])).toEqual(['army:host.creed']))

  it('stays listed where the release records no datasheet printing any army rule', () =>
    expect(armyRuleIds([])).toEqual(['army:host.creed', 'army:host.drones']))
})

describe('an enhancement from a shared list', () => {
  const linked = bookOf({
    sharedSelectionEntryGroups: [
      {
        id: 'enhancements',
        name: 'Enhancements',
        constraints: [{ id: 'enhancement-max', type: 'max' as const, value: 1, field: 'selections', scope: 'parent' }],
        selectionEntries: [
          {
            id: 'keen-eye',
            name: 'Keen Eye',
            type: 'upgrade',
            profiles: [profile('Keen Eye', 'Each time a model in this unit makes an attack, add 1 to the Hit roll.')],
          },
        ],
      },
    ],
    selectionEntries: [
      {
        id: 'bearer',
        name: 'Bearer',
        type: 'model',
        entryLinks: [{ id: 'bearer-enhancements', name: 'Enhancements', targetId: 'enhancements', type: 'selectionEntryGroup' }],
      },
    ],
  })
  it("fields the enhancement's ability on the model that takes it", () =>
    expect(
      rosterCombatant(linked, null, {
        ...input,
        picks: [{ entryId: 'bearer', choices: { 'bearer-enhancements': 'keen-eye' } }],
      })?.rules.map((rule) => rule.name),
    ).toEqual(['Keen Eye']))
})

describe("a unit's own Feel No Pain", () => {
  const text = 'Each time a model in this unit would lose a wound, roll one D6.'
  const combat = {
    readings: [{ choices: [{ effects: [{ role: 'defender', attacks: ['ranged', 'melee'], feelNoPain: 5 }] }], default: 0 }],
    trees: [[{ reading: 0 }]],
    contexts: { 'own.many.known': 0, 'own.one.known': 0 },
  }
  const ruleNamed = (name: string) =>
    rosterCombatant(
      bookWithFacts(
        {
          sharedRules: [{ id: 'fnp', name: 'Feel No Pain', description: text }],
          selectionEntries: [
            {
              id: 'brute',
              name: 'Brute',
              type: 'model',
              infoGroups: [{ id: 'core', name: 'Core', infoLinks: [{ id: 'fnp-link', targetId: 'fnp', type: 'rule', name }] }],
            },
          ],
        },
        { [text]: { combat } },
      ),
      null,
      { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'brute' }], pickIndex: 0 },
    )?.rules.find((rule) => rule.name === name)

  // The simulator applies it however the book cases or brackets its name, so it offers no switch for it as well.
  it('counts it as projected whatever case or brackets its name prints', () =>
    expect([ruleNamed('Feel No Pain 5+')?.included, ruleNamed('[FEEL NO PAIN 5+]')?.included]).toEqual([true, true]))

  // VS Data keeps no record of core Feel No Pain, so a row whose rule prints no words reads as the words did: the
  // defender's, nothing calculated, with the roll applied by its name.
  it.each(['Feel No Pain 5+', '[FEEL NO PAIN 5+]'])('lists %s by its name where its rule prints no words', (name) => {
    const rule = rosterCombatant(
      bookWithFacts(
        {
          sharedRules: [{ id: 'fnp', name: 'Feel No Pain' }],
          selectionEntries: [
            {
              id: 'brute',
              name: 'Brute',
              type: 'model',
              infoGroups: [{ id: 'core', name: 'Core', infoLinks: [{ id: 'fnp-link', targetId: 'fnp', type: 'rule', name }] }],
            },
          ],
        },
        {},
      ),
      null,
      { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'brute' }], pickIndex: 0 },
    )?.rules.find((candidate) => candidate.name === name)
    expect([rule?.included, rule?.reading?.roles, rule?.reading?.compiled]).toEqual([true, ['defender'], null])
  })
})

// The Twin Lance links Sustained Hits so its sheet explains what Exemplars of Mont'ka gives; the unit itself has no such rule.
it("shows a weapon ability's definition a sheet links without fielding it as the unit's rule", () => {
  const text = 'Each time a critical hit is scored with a weapon with this ability, that attack scores 1 additional hit.'
  // Any reading the rule's words have, which a rule of the unit's own would field.
  const combat = {
    readings: [{ choices: [{ effects: [{ role: 'defender', attacks: ['ranged', 'melee'], feelNoPain: 5 }] }], default: 0 }],
    trees: [[{ reading: 0 }]],
    contexts: { 'own.many.known': 0, 'own.one.known': 0 },
  }
  const combatant = rosterCombatant(
    bookWithFacts(
      {
        sharedRules: [{ id: 'sustained', name: 'Sustained Hits', description: text, alias: ['SUSTAINED HITS'] }],
        selectionEntries: [
          {
            id: 'lance',
            name: 'Lance',
            type: 'model',
            infoGroups: [{ id: 'core', name: 'Core', infoLinks: [{ id: 'sustained-link', targetId: 'sustained', type: 'rule' }] }],
          },
        ],
      },
      { [text]: { combat } },
    ),
    null,
    { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'lance' }], pickIndex: 0 },
  )
  expect({
    shown: combatant?.selected.abilities.map((ability) => ability.name),
    fielded: combatant?.rules.map((rule) => rule.name),
  }).toEqual({ shown: ['Sustained Hits'], fielded: [] })
})

describe('a Feel No Pain a rule gives models only under one of its options', () => {
  const text = 'Pick Shield Wall: **^^Officer^^** models in this unit have the Feel No Pain 4+ ability'
  const combat = {
    readings: [
      {
        choices: [
          {
            option: 'Shield Wall',
            conditions: [{ kind: 'option' }],
            effects: [{ role: 'defender', attacks: ['ranged', 'melee'], feelNoPain: 4 }],
          },
        ],
        default: 0,
      },
    ],
    trees: [[{ reading: 0 }]],
    contexts: { 'own.many.known': 0, 'own.one.known': 0 },
  }
  const stances = (grant: Record<string, unknown>) =>
    rosterCombatant(
      bookWithFacts(
        {
          selectionEntries: [
            {
              id: 'protector',
              name: 'Protector',
              type: 'model',
              profiles: [
                { id: 'stances', name: 'Stances', typeName: 'Abilities', characteristics: [{ name: 'Description', $text: text }] },
              ],
            },
          ],
        },
        { [text]: { grants: { abilities: [grant] }, combat } },
      ),
      null,
      { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'protector' }], pickIndex: 0 },
    )?.rules.find((rule) => rule.name === 'Stances')
  const grant = { ability: 'Feel No Pain 4+', to: 'models', models: 'OFFICER', conditional: true }

  it('leaves the rule’s options to pick rather than counting the grant as projected', () =>
    expect(stances({ ...grant, option: 'Shield Wall' })?.included).toBe(false))

  it('still counts a conditional grant with no option as projected', () => expect(stances(grant)?.included).toBe(true))
})

// A granted chip prints no words, so the simulator reads the core rule it names by that name, as core.stealth gives the
// Benefit of Cover; one a rule grants only while an option is chosen holds only then, which the rule's own reading of
// that option applies, so the core rule's record read by the chip's name would apply it always. One a rule grants while
// it applies reads it, as the catalogue types it.
describe('a core ability a rule grants its unit only while one of its options is chosen', () => {
  // core.stealth as VS Data records it: the unit has the Benefit of Cover against ranged attacks.
  const cover = textFactsOfVsData({
    combat: {
      readings: [
        { choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged'], rolls: { cover: true } }] }], default: 1 },
      ],
      trees: [[{ reading: 0 }]],
      contexts: { 'own.many.known': 0, 'own.one.known': 0 },
    },
  })
  const fielded = (text: string, grant: Record<string, unknown>) => {
    const priestBook = bookWithFacts(
      {
        selectionEntries: [
          {
            id: 'priest',
            name: 'Priest',
            type: 'model',
            profiles: [{ id: 'psalms', name: 'Psalms', typeName: 'Abilities', characteristics: [{ name: 'Description', $text: text }] }],
          },
        ],
      },
      { [text]: { grants: { abilities: [grant] } } },
    )
    const vsRoster = testVsRoster({ definitions: {} })
    const loaded = { ...priestBook, vsRoster: { ...vsRoster, facts: { 'ability:core.stealth': cover } } } as typeof priestBook
    return rosterCombatant(loaded, null, { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'priest' }], pickIndex: 0 })
      ?.rules.map((rule) => rule.name)
      .filter((name) => name.startsWith('Stealth'))
  }

  it('fields the core rule under a chip the rule grants always', () =>
    expect(fielded('This unit has the Stealth ability.', { ability: 'Stealth', to: 'unit', named: true })).toEqual(['Stealth']))

  // The catalogue types such a chip's core where VS Data types its grant, which the simulator then applies whole.
  it('fields the core rule under a chip the rule grants while it applies', () =>
    expect(
      fielded('While this model is on the battlefield, this unit has the Stealth ability.', {
        ability: 'Stealth',
        to: 'unit',
        named: true,
        conditional: true,
      }),
    ).toEqual(['Stealth']))

  it('fields no core rule under a chip only a chosen option gives', () =>
    expect(
      fielded('Pick a psalm: while Shroudpsalm is chosen, this unit has the Stealth ability.', {
        ability: 'Stealth',
        to: 'unit',
        named: true,
        option: 'Shroudpsalm',
        conditional: true,
      }),
    ).toEqual([]))
})

describe('the options a bought Detachment rule offers by its VS Data record', () => {
  // A unit's own ability lets it take one more Contract, as Warrior Elite lets a unit take one more Order.
  const ambitious = 'This unit can be under one more Contract at once.'
  const cartelBook = bookWithFacts(
    {
      sharedSelectionEntries: [
        {
          id: 'detachment',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'cartel', name: 'Cartel', type: 'upgrade' }] },
          ],
        },
      ],
      selectionEntries: [
        {
          id: 'warrior',
          name: 'Warrior',
          type: 'model',
          categoryLinks: categories('Faction: Host', 'Infantry'),
          profiles: [
            { id: 'ambitious', name: 'Ambitious', typeName: 'Abilities', characteristics: [{ name: 'Description', $text: ambitious }] },
          ],
        },
      ],
    },
    { [ambitious]: { options: { allowances: [{ options: 'Contracts', extra: 1 }] } } },
  )
  const vsRoster = testVsRoster(
    {
      definitions: {
        faction: { host: record('Host', {}) },
        // The book's own datasheets print HOST, its lists' one Army Faction.
        unit: { 'host.sentinel': record('Sentinel', { faction: 'host', factionKeywords: ['HOST'], keywords: [], sizes: [1] }) },
        detachment: { 'host.cartel': record('Cartel', { faction: 'host', rules: ['host.cartel.agenda'] }) },
      },
    },
    { books: { cat: 'host' }, detachments: { cartel: 'host.cartel' } },
  )
  // Each Contract counts only for a unit that charged this turn, as Exquisite Swordsmanship's weapon abilities do.
  const contract = (option: string, weaponAbility: string) => ({
    option,
    conditions: [{ kind: 'option' }, { kind: 'charged' }],
    effects: [{ role: 'attacker', attacks: ['melee'], weaponAbility }],
  })
  const agenda = (armyFaction?: string) =>
    textFactsOfVsData({
      options: { offered: ['Contracts'] },
      ...(armyFaction ? { armyFaction } : {}),
      combat: {
        applies: { reachesAttached: true },
        readings: [{ choices: [contract('Strength', 'LETHAL HITS'), contract('Terror', 'PRECISION')], default: 0 }],
        trees: [[{ reading: 0 }]],
        contexts: { 'army.one.known': 0, 'army.one.unknown': 0, 'army.many.known': 0, 'army.many.unknown': 0 },
      },
    })
  const rules = { ...commandRules, core: [] }
  // The Detachment's rule, which holds no words of its own: its card shows VS Data's summary.
  // `onSheet` is the record the profile is on the Warrior's own datasheet, where its id names another elsewhere.
  const cartelOf = (
    armyFaction?: string,
    ambitiousRecord?: ReturnType<typeof textFactsOfVsData>,
    onSheet?: ReturnType<typeof textFactsOfVsData>,
  ) => {
    const loaded = {
      ...cartelBook,
      vsRoster: {
        ...vsRoster,
        facts: {
          'ability:host.cartel.agenda': agenda(armyFaction),
          ...(ambitiousRecord ? { 'ability:host.global.ambitious': ambitiousRecord } : {}),
          ...(onSheet ? { 'ability:host.warrior.ambitious': onSheet } : {}),
        },
        abilities: {
          records: {
            byId: ambitiousRecord ? { ambitious: 'ability:host.global.ambitious' } : {},
            bySheet: onSheet ? { 'warrior/ambitious': 'ability:host.warrior.ambitious' } : {},
          },
          names: { 'host.cartel.agenda': 'Agenda' },
        },
      },
    } as typeof cartelBook
    return datasheetCombatant(loaded, rules, {
      catalogueId: 'cat',
      detachmentIds: ['cartel'],
      picks: [{ entryId: 'warrior' }],
      pickIndex: 0,
    })!
  }

  it('lets an allowance for its options widen its choice, which keeps the condition each option holds under', () => {
    const combatant = cartelOf()
    expect(combatant.battleChoiceAllowances).toEqual([{ options: 'Contracts', extra: 1, rules: ['Agenda'] }])
    const choice = battleChoices(combatant.rules, combatant.battleChoiceAllowances).find(({ rule }) => rule.name === 'Agenda')
    expect([choice?.rule.id, choice?.limit, choice?.options.map(({ label }) => label)]).toEqual([
      'detachment:cartel:Agenda',
      2,
      ['Strength', 'Terror'],
    ])
    expect(combatRuleChoices(choice!.rule).every(({ label }) => label.includes('Charged this turn'))).toBe(true)
  })

  it('offers nothing from a rule held under another Army Faction', () =>
    expect(cartelOf('Other Host').battleChoiceAllowances).toEqual([{ options: 'Contracts', extra: 1, rules: [] }]))

  it("reads a unit ability's allowance from its own VS Data record over its words", () =>
    expect(
      cartelOf(undefined, textFactsOfVsData({ options: { allowances: [{ options: 'Contracts', extra: 2 }] } })).battleChoiceAllowances,
    ).toEqual([{ options: 'Contracts', extra: 2, rules: ['Agenda'] }]))

  it('reads the record the ability is on its own datasheet over the one its id names', () => {
    const allowing = (extra: number) => textFactsOfVsData({ options: { allowances: [{ options: 'Contracts', extra }] } })
    expect(cartelOf(undefined, allowing(2), allowing(3)).battleChoiceAllowances).toEqual([
      { options: 'Contracts', extra: 3, rules: ['Agenda'] },
    ])
  })
})

describe('a switch from a profile VS Data no longer holds for the unit', () => {
  // As Lion El'Jonson's The Watchers, which the catalogue still prints after VS Data's unit stopped holding it.
  const watch = 'Each time this model would lose a wound from a Psychic Attack or a mortal wound, roll one D6: on a 4+, it is not lost.'
  const ward = 'Each time this model would lose a wound from a Psychic Attack or a mortal wound, roll one D6: on a 5+, it is not lost.'
  const combat = (roll: number) => ({
    readings: [
      {
        choices: [
          {
            conditions: [{ kind: 'stated', label: 'Watched' }],
            effects: [{ role: 'defender', attacks: ['ranged', 'melee'], psychicFeelNoPain: roll, mortalFeelNoPain: roll }],
          },
        ],
        default: 0,
      },
    ],
    trees: [[{ reading: 0 }]],
    contexts: { 'own.many.known': 0, 'own.one.known': 0 },
  })
  const wardenBook = bookWithFacts(
    {
      selectionEntries: [
        {
          id: 'warden',
          name: 'Warden',
          type: 'model',
          categoryLinks: categories('Faction: Host', 'Infantry'),
          profiles: [profile('Watch', watch), profile('Ward', ward)],
        },
      ],
    },
    { [watch]: { combat: combat(4) }, [ward]: { combat: combat(5) } },
  )
  const vsRoster = testVsRoster(
    {
      definitions: {
        faction: { host: record('Host', {}) },
        unit: { 'host.warden': record('Warden', { faction: 'host', keywords: ['INFANTRY', 'HOST'], sizes: [1] }) },
        model: { 'host.warden.warden': record('Warden', { unit: 'host.warden', min: 1, max: 1, wargear: {} }) },
      },
    },
    { books: { cat: 'host' }, units: { warden: 'host.warden' } },
    () => 'Warden',
  )
  // Ward is the record VS Data holds for the Warden; Watch is no record at all.
  const recorded = {
    ...wardenBook,
    vsRoster: { ...vsRoster, abilities: { records: { byId: {}, bySheet: { 'warden/Ward': 'ability:host.warden.ward' } }, names: {} } },
  } as typeof wardenBook
  const switches = (loaded: typeof wardenBook) =>
    rosterCombatant(loaded, null, { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'warden' }], pickIndex: 0 })
      ?.rules.filter((rule) => combatRuleAppliesTo(rule, 'defender') && combatRuleChoices(rule).length)
      .map((rule) => rule.name)

  it('offers none for a unit VS Data defines', () => expect(switches(recorded)).toEqual(['Ward']))

  it('keeps every switch of a unit VS Data does not define', () => expect(switches(wardenBook)).toEqual(['Watch', 'Ward']))
})

describe('the recovery a unit fields between turns', () => {
  const protocols =
    "At the end of your Command phase, each friendly unit with this ability that is on the battlefield activates its Reanimation Protocols: - When a unit's Reanimation Protocols activate, that unit heals D3 wounds."
  const repair =
    'At the end of your Movement phase, select one friendly CULT model within 6" of this model. That model regains up to D3 lost wounds.'
  const orb =
    "(Once per battle) At the end of any phase, you can use this ability. If you do, this unit resurrects: - When a unit resurrects, that unit's Reanimation Protocols activate, but that unit heals D6 wounds (instead of D3 wounds). You cannot resurrect more than one unit per turn."
  const beam =
    'While a friendly CULT unit is within 3" of this model, each time that unit\'s Reanimation Protocols activate, that unit heals an additional D3 wounds.'
  const legion = "Each time this unit's Reanimation Protocols activate, it heals one additional wound."
  const named = (id: string, name: string, description: string) => ({ ...profile(id, description), name })
  const leads = (id: string) => named(`${id}-leader`, 'Leader', 'This model can be attached to the following units:\n■ Warriors')
  const recoveryBook = bookOf({
    selectionEntries: [
      {
        id: 'warriors',
        name: 'Warriors',
        type: 'model',
        categoryLinks: categories('Infantry', 'Cult'),
        profiles: [
          named('warriors-protocols', 'Reanimation Protocols', protocols),
          named('warriors-legion', 'Their Number is Legion', legion),
        ],
      },
      {
        id: 'engineer',
        name: 'Engineer',
        type: 'model',
        categoryLinks: categories('Character', 'Cult'),
        profiles: [
          leads('engineer'),
          named('engineer-protocols', 'Reanimation Protocols', protocols),
          named('engineer-repair', 'Repair', repair),
          named('engineer-orb', 'Orb', orb),
          named('engineer-legion', 'Engineer Legion', legion),
        ],
      },
      {
        id: 'lord',
        name: 'Lord',
        type: 'model',
        categoryLinks: categories('Character', 'Cult'),
        profiles: [leads('lord'), named('lord-orb', 'Orb', orb), named('lord-beam', 'Beam', beam)],
      },
      {
        id: 'reanimator',
        name: 'Reanimator',
        type: 'model',
        categoryLinks: categories('Vehicle', 'Cult'),
        profiles: [
          named('reanimator-beam', 'Beam', beam),
          named('reanimator-protocols', 'Reanimation Protocols', protocols),
          named('reanimator-repair', 'Field Repair', repair),
          named('reanimator-legion', 'Reanimator Legion', legion),
        ],
      },
      { id: 'outsider', name: 'Outsider', type: 'model', categoryLinks: categories('Infantry') },
    ],
  })
  const d3 = { dice: 1, sides: 3, bonus: 0 }
  /** The member each heal of a rule lasts only while it stands. */
  const standsWith = (rule: RosterRecoveryRule) =>
    rule.recovery.flatMap((effect) => ('heals' in effect && effect.source ? [effect.source] : []))
  const recoveryOf = (
    picks: { entryId: string; attachedTo?: number }[],
    options: { inactivePicks?: number[]; sourcePicks?: boolean } = {},
  ) =>
    rosterCombatant(
      recoveryBook,
      null,
      { catalogueId: 'cat', detachmentIds: [], picks, pickIndex: 0, inactivePicks: options.inactivePicks },
      undefined,
      { sourcePicks: options.sourcePicks },
    )?.recovery
  const led = [{ entryId: 'warriors' }, { entryId: 'engineer', attachedTo: 0 }, { entryId: 'reanimator' }]

  it("offers the unit's own heals, its leader's, and a nearby unit's aura off, but no nearby unit's own heal", () =>
    expect(recoveryOf(led)).toEqual({
      rules: [
        {
          name: 'Reanimation Protocols',
          source: 'Warriors',
          scope: 'unit',
          active: true,
          recovery: [
            {
              heals: 'unit',
              wounds: d3,
              moment: { at: 'phase-end', phase: 'command', turn: 'own' },
              reach: { to: 'own' },
              activates: 'Reanimation Protocols',
            },
          ],
        },
        {
          name: 'Repair',
          source: 'Engineer',
          scope: 'attached',
          active: true,
          recovery: [
            {
              heals: 'model',
              wounds: d3,
              moment: { at: 'phase-end', phase: 'movement', turn: 'own' },
              reach: expect.objectContaining({ to: 'selected', withinInches: 6 }),
              source: 'Engineer',
            },
          ],
        },
        {
          name: 'Orb',
          source: 'Engineer',
          scope: 'attached',
          active: true,
          recovery: [
            {
              heals: 'unit',
              wounds: { dice: 1, sides: 6, bonus: 0 },
              moment: { at: 'phase-end', phase: 'any', turn: 'any' },
              reach: { to: 'own' },
              activates: 'Reanimation Protocols',
              oncePerBattle: true,
              source: 'Engineer',
            },
          ],
        },
        {
          name: 'Beam',
          source: 'Reanimator',
          scope: 'nearby',
          active: false,
          recovery: [{ extra: 'Reanimation Protocols', wounds: d3, reach: expect.objectContaining({ to: 'aura', withinInches: 3 }) }],
        },
      ],
      unread: [
        { name: 'Their Number is Legion', source: 'Warriors' },
        { name: 'Engineer Legion', source: 'Engineer' },
      ],
    }))

  it('reads only its own rules once its leader and neighbours are gone', () =>
    expect(recoveryOf(led, { inactivePicks: [1, 2] })?.rules.map((rule) => ({ name: rule.name, standsWith: standsWith(rule) }))).toEqual([
      { name: 'Reanimation Protocols', standsWith: [] },
    ]))

  // A rule VS Data records as returning destroyed models restores in a way no recovery reads, which the simulator names.
  it('names a rule VS Data records as returning models as one it leaves out', () => {
    const returns = 'At the end of your Command phase, one destroyed model of this unit returns.'
    const restores = { entries: [{ kind: 'return', when: { phase: 'command', turn: 'own' }, to: 'unit', models: 1 }] }
    const returning = bookWithFacts(
      {
        selectionEntries: [
          {
            id: 'squad',
            name: 'Squad',
            type: 'model',
            categoryLinks: categories('Infantry'),
            profiles: [named('squad-return', 'Reinforce', returns)],
          },
        ],
      },
      { [returns]: { restores } },
    )
    expect(
      rosterCombatant(returning, null, { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'squad' }], pickIndex: 0 })?.recovery,
    ).toEqual({ rules: [], unread: [{ name: 'Reinforce', source: 'Squad' }] })
  })

  it("offers no aura to a unit without the aura's keywords", () =>
    expect(recoveryOf([{ entryId: 'outsider' }, { entryId: 'reanimator' }])).toEqual({ rules: [], unread: [] }))

  it('counts a once-per-battle heal once for each member that brings it', () =>
    expect(
      recoveryOf([{ entryId: 'warriors' }, { entryId: 'engineer', attachedTo: 0 }, { entryId: 'lord', attachedTo: 0 }])
        ?.rules.filter((rule) => rule.name === 'Orb')
        .flatMap(standsWith),
    ).toEqual(['Engineer', 'Lord']))

  it("keeps a leader's copy of an aura, which is on, over a nearby unit's listed before it", () =>
    expect(
      recoveryOf([{ entryId: 'warriors' }, { entryId: 'reanimator' }, { entryId: 'lord', attachedTo: 0 }])
        ?.rules.filter((rule) => rule.name === 'Beam')
        .map(({ source, scope, active }) => ({ source, scope, active })),
    ).toEqual([{ source: 'Lord', scope: 'attached', active: true }]))

  it('applies an aura several units bring once, and a freeze keeps each copy marked with its unit and one key', () => {
    const picks = [{ entryId: 'warriors' }, { entryId: 'reanimator' }, { entryId: 'reanimator' }]
    expect(recoveryOf(picks)?.rules.map((rule) => rule.name)).toEqual(['Reanimation Protocols', 'Beam'])
    const frozen = recoveryOf(picks, { sourcePicks: true })!.rules
    expect(frozen.map(({ name, sourcePicks }) => ({ name, sourcePicks }))).toEqual([
      { name: 'Reanimation Protocols', sourcePicks: undefined },
      { name: 'Beam', sourcePicks: [1] },
      { name: 'Beam', sourcePicks: [2] },
    ])
    expect(frozen[1]!.dedupeKey).toBe(frozen[2]!.dedupeKey)
    expect(frozen[0]!.dedupeKey).not.toBe(frozen[1]!.dedupeKey)
  })
})

// A Captain leading Warriors, who prints the army's rules on its own datasheet, as an officer prints Orders.
describe("a leader's own copies of the army's rules, and what it allows the unit it leads", () => {
  const hostBook = bookOf({
    selectionEntries: [
      { id: 'warrior', name: 'Warrior', type: 'model', categoryLinks: categories('Faction: Host', 'Infantry') },
      {
        id: 'captain',
        name: 'Captain',
        type: 'model',
        categoryLinks: categories('Faction: Host', 'Character', 'Infantry'),
        profiles: [
          profile('Leader', 'This model can be attached to the following units:\n■ Warrior'),
          profile('Creed', 'Each time a model in this unit makes a ranged attack, it fights by the Creed.'),
          profile('Voice', 'In your Command phase, this model can issue one Order.'),
          profile('Inspiring', 'While this model is leading a unit, that unit can be under one more Contract at once.'),
          profile('Acumen', 'In your Command phase, this unit can pick its own Combat Doctrine.'),
        ],
      },
    ],
  })
  const vsRoster = testVsRoster(
    {
      definitions: { faction: { host: record('Host', { armyRules: ['host.creed', 'host.voice'] }) } },
    },
    { books: { cat: 'host' } },
  )
  // Each record reads its shooting bonus for the unit's own copy and for the army's; the Voice's is an Order.
  const placements = ['unit', 'detachment'].flatMap((scope) => ['1:1', '1:0', '0:1', '0:0'].map((key) => [`${scope}:${key}`, [0]]))
  const read = (judging: Record<string, unknown>) => ({
    combat: { ...shooting.combat, judging, readings: Object.fromEntries(placements) } as unknown as CombatFacts,
  })
  const loaded = {
    ...hostBook,
    vsRoster: {
      ...vsRoster,
      facts: {
        'ability:host.creed': read({ target: null }),
        'ability:host.voice': read({ target: null, orders: { target: null } }),
        'ability:host.inspiring': textFactsOfVsData({ options: { allowances: [{ options: 'Contracts', extra: 1, whileLeading: true }] } }),
        // Strategic Acumen as VS Data records it: the Captain's unit picks its own Combat Doctrine beside the army's.
        'ability:host.acumen': textFactsOfVsData({ options: { picks: [{ rule: 'Combat Doctrines', to: 'unit' }] } }),
      },
      abilities: {
        records: {
          byId: { Inspiring: 'ability:host.inspiring', Acumen: 'ability:host.acumen' },
          bySheet: { 'captain/Creed': 'ability:host.creed', 'captain/Voice': 'ability:host.voice' },
        },
        names: { 'host.creed': 'Creed', 'host.voice': 'Voice' },
      },
    },
  } as typeof hostBook
  const fielded = (picks: { entryId: string; attachedTo?: number }[]) =>
    datasheetCombatant(loaded, commandRules, { catalogueId: 'cat', detachmentIds: [], picks, pickIndex: 0 })!
  const armyRules = (picks: { entryId: string; attachedTo?: number }[]) =>
    fielded(picks)
      .rules.filter((rule) => rule.id.startsWith('army:'))
      .map(({ id, scope }) => [id, scope])

  // The Captain's copy reaches the whole unit it leads, so the army's copy would count the Creed twice.
  it('leaves an army rule to the copy of the leader that leads the unit, and not to a leader that stands apart', () =>
    expect([
      armyRules([{ entryId: 'warrior' }, { entryId: 'captain', attachedTo: 0 }]),
      armyRules([{ entryId: 'warrior' }, { entryId: 'captain' }]),
    ]).toEqual([
      [['army:host.voice', 'unit']],
      [
        ['army:host.creed', 'detachment'],
        ['army:host.voice', 'unit'],
      ],
    ]))

  // The Captain's own copies of both read by their records; only the Creed's stands in for the army's.
  it("fields Orders as the army's own beside an officer's copy, which any other army rule's copy stands in for", () =>
    expect(armyRules([{ entryId: 'captain' }])).toEqual([['army:host.voice', 'unit']]))

  it('allows the unit one more Contract only while the Captain leads it', () =>
    expect([
      fielded([{ entryId: 'warrior' }, { entryId: 'captain', attachedTo: 0 }]).battleChoiceAllowances,
      fielded([{ entryId: 'captain' }]).battleChoiceAllowances,
    ]).toEqual([[{ options: 'Contracts', extra: 1, rules: [] }], []]))

  const led = [{ entryId: 'warrior' }, { entryId: 'captain', attachedTo: 0 }]
  const acumen = [{ rule: 'Combat Doctrines', to: 'unit', source: 'Acumen' }]
  const picksAt = (picks: { entryId: string; attachedTo?: number }[], pickIndex: number) =>
    datasheetCombatant(loaded, commandRules, { catalogueId: 'cat', detachmentIds: [], picks, pickIndex })!.battleChoicePicks

  // The unit he leads reads none, or a battle would count the attached unit's one pick twice.
  it("gives the Captain's own pick on his datasheet, alone or leading, and none on the unit he leads", () =>
    expect([picksAt([{ entryId: 'captain' }], 0), picksAt(led, 1), picksAt(led, 0)]).toEqual([acumen, acumen, undefined]))

  // A battle reads its army from the catalogue offline and until its freeze is in, so both reads must carry the pick.
  it('carries the pick through the catalogue read of a list and through a freeze', () => {
    const fielding = { catalogueId: 'cat', detachmentIds: [], picks: led }
    expect([
      rosterCombatants(loaded, commandRules, { ...fielding, pickIndices: [0, 1], inactivePicks: [] }).map(
        (unit) => unit?.battleChoicePicks,
      ),
      frozenCombatants(frozenCombatIn(loaded, commandRules, fielding), led, [0, 1], [])!.map((unit) => unit?.battleChoicePicks),
    ]).toEqual([
      [undefined, acumen],
      [undefined, acumen],
    ])
  })
})
