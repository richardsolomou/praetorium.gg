import { describe, expect, it } from 'vitest'
import { bookOf, categories } from './catalogue.fixtures'
import { rosterCombatant } from '../shared/rosterCombatRules'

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
