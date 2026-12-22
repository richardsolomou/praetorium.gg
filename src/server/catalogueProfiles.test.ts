import { describe, expect, it } from 'vitest'
import { contextualAbilityNamesIn } from '../shared/catalogue'
import { bookOf } from './catalogue.fixtures'
import { rosterLoadoutDatasheets } from '../shared/rosterReads'
import { primaryUnitProfile } from '../client/datasheet'

describe('the profile modifiers on a datasheet', () => {
  it.each([
    ['Deep Strike', 'This unit can be set up in Reserves.', 'Deep Strike'],
    ['Deep Strike', 'Models in this unit have the Deep Strike ability.', 'Deep Strike'],
    ['Deep Strike', 'If every model in this unit has the Deep Strike ability, it can be set up in Reserves.', 'Deep Strike'],
  ])('includes an optional deployment ability only when its upgrade is selected: %s', (profileName, description, ability) => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'unit',
          name: 'Unit',
          type: 'unit',
          selectionEntries: [
            {
              id: 'teleporter',
              name: 'Teleporter',
              type: 'upgrade',
              profiles: [
                {
                  id: 'deep-strike',
                  name: profileName,
                  typeName: 'Abilities',
                  characteristics: [{ name: 'Description', $text: description }],
                },
              ],
            },
          ],
        },
      ],
    })
    const unselected = [{ id: 'unit' }]
    const selected = [{ id: 'unit', selections: [{ id: 'teleporter' }] }]

    expect(contextualAbilityNamesIn(book, 'cat', 'unit', { selections: unselected, unitSelectionIndex: 0 })).not.toContain(ability)
    expect(contextualAbilityNamesIn(book, 'cat', 'unit', { selections: selected, unitSelectionIndex: 0 })).toContain(ability)
  })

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

describe('the summary line of a unit in its loadout', () => {
  const model = (id: string, name: string, count: number, wounds: string) => ({
    id,
    name,
    type: 'model' as const,
    constraints: [{ id: `${id}-min`, type: 'min' as const, value: count, field: 'selections', scope: 'parent' }],
    profiles: [{ id: `${id}-line`, name, typeName: 'Unit', characteristics: [{ name: 'W', typeId: 'w', $text: wounds }] }],
  })
  const book = bookOf({
    selectionEntries: [
      {
        id: 'unit',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [model('bearer', 'Trooper w/ Shield', 1, '4'), model('trooper', 'Trooper', 4, '3')],
      },
    ],
  })

  it('is the line most of the unit’s models hold, read with the carriers the loadout reads', () => {
    const sheets = rosterLoadoutDatasheets(
      book,
      { catalogueId: 'cat', entryId: 'unit', detachmentIds: [], picks: [{ entryId: 'unit' }], pickIndex: 0 },
      null,
    )
    expect(primaryUnitProfile(sheets.selected!, sheets.carriers)?.name).toBe('Trooper')
  })
})
