import { describe, expect, it } from 'vitest'
import { combatRuleAppliesTo, combatRuleChoices } from '../core/combatRules'
import { bookOf, bookWithFacts, categories } from './catalogue.fixtures'
import type { LoadedRules } from '../shared/rules'
import { datasheetAbilitiesIn, datasheetIn } from '../shared/catalogue'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { rosterDatasheetContext } from '../shared/rosterDatasheetContext'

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
  it('omits selected support from an inactive source', () => {
    expect(
      rosterCombatant(selectionBook, null, { ...input, picks: [{ entryId: 'construct' }, { entryId: 'source' }], inactivePicks: [1] })
        ?.rules,
    ).toEqual([])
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
  abilityDescriptions: new Map(),
  factionKeys: new Map(),
  byDetachment: new Map(),
  factionRules: new Map(),
  detachmentDetails: new Map(),
  core: [{ key: 'resurgent', name: 'Resurgent', cp: 1, limit: 'phase', phases: ['command'] }],
  coreDetails: [
    {
      id: 'resurgent',
      type: null,
      description:
        '**Target:** One **INFANTRY** unit from your army.\n\n**Effect:** Until the start of your next Command phase, each time a model in your unit makes an attack, you can re-roll the Hit roll.',
    },
  ],
} as Partial<LoadedRules> as LoadedRules

it('offers a Command-phase stratagem in both combat phases', () => {
  const rule = rosterCombatant(book, commandRules, input)?.rules.find((candidate) => candidate.id === 'stratagem:resurgent')
  expect(rule?.phases).toEqual(['ranged', 'melee'])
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
