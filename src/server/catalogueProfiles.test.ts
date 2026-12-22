import { describe, expect, it } from 'vitest'
import { contextualAbilityNamesIn } from '../shared/catalogue'
import { bookOf } from './catalogue.fixtures'

describe('the profile modifiers on a datasheet', () => {
  it('does not infer an inverse attachment grant with another unmet condition', () => {
    const book = bookOf({
      categoryEntries: [{ id: 'character', name: 'Character' }],
      selectionEntries: [
        {
          id: 'leader',
          name: 'Canoness',
          type: 'model',
          categoryLinks: [{ id: 'leader-character', targetId: 'character', name: 'Character' }],
        },
        {
          id: 'bodyguard',
          name: 'Dominion Squad',
          type: 'unit',
          profiles: [
            {
              id: 'holy-vanguard',
              name: 'Holy Vanguard',
              typeName: 'Abilities',
              characteristics: [
                {
                  name: 'Description',
                  $text:
                    'If this unit has a Leader unit attached to it during the Declare Battle Formations step and this unit starts the battle embarked within a Transport, that Leader unit gains the Scouts 6" ability.',
                },
              ],
            },
          ],
        },
      ],
    })
    const selections = [{ id: 'leader' }, { id: 'bodyguard' }]

    expect(contextualAbilityNamesIn(book, 'cat', 'leader', { selections, unitSelectionIndex: 0, companions: [1] })).not.toContain(
      'Scouts 6"',
    )
  })
})
