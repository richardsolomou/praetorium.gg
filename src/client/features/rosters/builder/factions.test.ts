import { describe, expect, it } from 'vitest'
import { factionSelectGroups, shortName } from './factions'

describe('faction names', () => {
  it('removes catalogue lineage and implementation suffixes', () => {
    expect(shortName('Imperium - Imperial Knights - Library')).toBe('Imperial Knights')
  })

  it('lists Space Marines apart from the rest of the Imperium, the Space Marines book before its chapters', () => {
    const names = [
      'Imperium - Adeptus Astartes - Ultramarines',
      'Imperium - Adeptus Custodes',
      'Imperium - Adeptus Astartes - Space Marines',
      'Imperium - Adepta Sororitas',
      'Imperium - Adeptus Astartes - Blood Angels',
    ]
    const groups = factionSelectGroups(
      names.map((name) => ({ id: name, name })),
      new Set(),
    )
    expect(groups.map((group) => [group.label, group.items.map((item) => item.label)])).toEqual([
      ['Imperium', ['Adepta Sororitas', 'Adeptus Custodes']],
      ['Space Marines', ['Space Marines', 'Blood Angels', 'Ultramarines']],
    ])
  })
})
