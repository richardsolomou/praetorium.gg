import { describe, expect, it } from 'vitest'
import { combatRuleRecord } from '../core/combatRules'
import { bookOf, categories } from './catalogue.fixtures'
import { gladiusList, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { vsProfilesIndex } from '../shared/vsDataProfiles'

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

describe("a unit's own VS Data records without a reading", () => {
  const scout = 'space-marines.test-scout'
  const definition = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  // Vigil's record writes no combat block, Watch has no record, Ambush's combat block is held back and March's is null.
  const names = { [`${scout}.vigil`]: 'Vigil', [`${scout}.watch`]: 'Watch', [`${scout}.ambush`]: 'Ambush', [`${scout}.march`]: 'March' }
  const released = vsOnlyLoaded({
    definitions: {
      unit: {
        [scout]: definition('Test Scout', {
          faction: spaceMarines.faction,
          coreAbilities: [],
          factionKeywords: ['ADEPTUS ASTARTES'],
          keywords: ['INFANTRY', 'ADEPTUS ASTARTES'],
          sizes: [1],
          abilities: Object.keys(names),
        }),
      },
      model: { [`${scout}.scout`]: definition('Test Scout', { unit: scout, min: 1, max: 1, wargear: {} }) },
      // A unit VS Data prints no stat line for fields no sheet, so the simulator projects nothing for it.
      'unit-profile': {
        [`${scout}.line`]: definition('Test Scout', {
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
        .rules.filter((rule) => combatRuleRecord([[rule]], {}).unsupported.length)
        .map(({ name, unrecorded }) => [name, Boolean(unrecorded)]),
    ).toEqual([
      ['Vigil', true],
      ['Watch', true],
      ['Ambush', false],
    ]))
})
