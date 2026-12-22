import { describe, expect, it } from 'vitest'
import { pickerConstruction, pickerUnitsFor } from '../shared/pickerUnits'
import { unitsIn } from '../shared/cataloguePicker'
import { ability, bookOf, points, shelfOf } from './catalogue.fixtures'

describe('the picker', () => {
  it('lists every unit when a request reads a list the background build has started', () => {
    const book = () =>
      bookOf({
        selectionEntries: [
          { id: 'warriors', name: 'Necron Warriors', type: 'unit', costs: points(100) },
          { id: 'immortals', name: 'Immortals', type: 'unit', costs: points(70) },
        ],
      })
    const started = book()
    const construction = pickerConstruction(started, 'cat')
    construction.next()
    construction.next()
    expect(pickerUnitsFor(started, null, 'cat', '')).toEqual(pickerUnitsFor(book(), null, 'cat', ''))
  })

  it('indexes no ability prose, hidden field or conditional shared group', () => {
    const book = bookOf({
      categoryEntries: [{ id: 'marker', name: 'Secret marker', hidden: true }],
      sharedInfoGroups: [{ id: 'conditional', name: 'Conditional', profiles: [ability('null-aegis', 'Null Aegis')] }],
      selectionEntries: [
        {
          id: 'technomancer',
          name: 'Technomancer',
          type: 'model',
          costs: points(85),
          categoryLinks: [{ id: 'marker-link', targetId: 'marker', name: 'Secret marker' }],
          infoLinks: [{ id: 'conditional-link', targetId: 'conditional', name: 'Conditional', type: 'infoGroup' }],
          profiles: [
            {
              id: 'hidden-gun',
              name: 'Hidden gun',
              typeName: 'Ranged Weapons',
              hidden: true,
            },
            {
              id: 'reanimation',
              name: 'Rites of Reanimation',
              typeName: 'Abilities',
              characteristics: [{ name: 'Description', $text: 'Restore one destroyed model.' }],
            },
          ],
        },
      ],
    })

    expect(unitsIn(book, 'cat', 'secret')).toEqual([])
    expect(unitsIn(book, 'cat', 'hidden gun')).toEqual([])
    expect(unitsIn(book, 'cat', 'null aegis')).toEqual([])
    expect(unitsIn(book, 'cat', 'destroyed')).toEqual([])
  })

  it('indexes no ability its datasheet hides, through a hidden link or a group the unit only has when taken', () => {
    const book = bookOf({
      sharedProfiles: [ability('shared-deceit', 'Shared Deceit')],
      selectionEntries: [
        {
          id: 'deceiver',
          name: "C'tan Shard of the Deceiver",
          type: 'model',
          infoLinks: [{ id: 'hidden-link', targetId: 'shared-deceit', name: 'Shared Deceit', type: 'profile', hidden: true }],
          selectionEntryGroups: [
            {
              id: 'hidden-group',
              name: 'Hidden group',
              hidden: true,
              profiles: [ability('deceit', 'Lord of Deceit')],
            },
          ],
        },
      ],
    })

    expect([unitsIn(book, 'cat', 'lord of deceit'), unitsIn(book, 'cat', 'shared deceit')]).toEqual([[], []])
  })

  it('reuses the unconditional cache for unknown detachment IDs', () => {
    const book = bookOf({ selectionEntries: [{ id: 'warriors', name: 'Necron Warriors', type: 'unit', costs: points(100) }] })
    const baseline = unitsIn(book, 'cat', '')
    expect(unitsIn(book, 'cat', '', { detachmentIds: ['unknown'] })[0]).toBe(baseline[0])
  })

  it('does not offer a library as a faction', () => {
    const shelf = shelfOf(
      { entryLinks: [{ id: 'ours', targetId: 'squad', name: 'Squad', type: 'selectionEntry' }] },
      { library: true, sharedSelectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit', costs: points(70) }] },
    )
    expect(shelf.factions.map((faction) => faction.id)).toEqual(['cat'])
  })
})
