import { describe, expect, it } from 'vitest'
import { fromPlainListText } from './plainList'

// Lists typed by hand under the official app's section headings, as players share them in a message.
describe('plain list text import', () => {
  it('reads a French list with dashed units under accented and unaccented headings', () => {
    const parsed = fromPlainListText(`DÉTACHEMENT
Pantheon of Woe
Force de frappe – Take and Hold

PERSONNAGES
- Seigneur Lokhust (Seigneur de guerre) – 80 pts
  - Amélioration : Demanding Leader – 10 pts
  - Accompagné de ses 2 gardes

LIGNE
- Immortels (10) – 140 pts

AUTRES UNITES
- Lames sépulcrales (5) – 125 pts
  - 4 multi-rayonneurs, 1 Ailettes de bouclier`)

    expect(parsed).toEqual({
      name: 'Imported list',
      faction: '',
      detachment: 'Pantheon of Woe',
      disposition: 'Take and Hold',
      limit: 2000,
      sizeName: 'Strike Force',
      units: [
        {
          name: 'Seigneur Lokhust',
          selections: [{ name: 'Enhancements: Demanding Leader', count: 1 }],
          leading: null,
          warlord: true,
          points: 80,
          unread: ['Accompagné de ses 2 gardes'],
        },
        { name: 'Immortels', selections: [], leading: null, warlord: false, models: 10, points: 140 },
        {
          name: 'Lames sépulcrales',
          selections: [
            { name: 'multi-rayonneurs', count: 4 },
            { name: 'Ailettes de bouclier', count: 1 },
          ],
          leading: null,
          warlord: false,
          models: 5,
          points: 125,
        },
      ],
    })
  })

  it('reads the faction and detachment from one heading, and wargear after a unit without cutting a hyphenated name', () => {
    const parsed = fromPlainListText(`ADEPTA SORORITAS – ARMY OF FAITH
Strike Force – 2000 Points

EPIC HEROES
Saint Celestine (Warlord)

BATTLELINE
• Battle Sisters Squad (10) – 4x Multi-meltas, Simulacrum Imperialis

OTHER DATASHEETS
• Arco-Flagellants (10) – 150 pts`)

    expect(parsed).toMatchObject({
      name: 'ADEPTA SORORITAS roster',
      faction: 'ADEPTA SORORITAS',
      detachment: 'ARMY OF FAITH',
      disposition: null,
      limit: 2000,
      sizeName: 'Strike Force',
      units: [
        { name: 'Saint Celestine', warlord: true, selections: [] },
        {
          name: 'Battle Sisters Squad',
          models: 10,
          selections: [
            { name: 'Multi-meltas', count: 4 },
            { name: 'Simulacrum Imperialis', count: 1 },
          ],
        },
        { name: 'Arco-Flagellants', models: 10, points: 150, selections: [] },
      ],
    })
  })

  it('reads a faction and detachment a line each over the battle size, and reports a header line it cannot place', () => {
    expect(
      fromPlainListText(`Necrons
Pantheon of Woe
Incursion – 1 000 pts
Painted and based

CHARACTERS
Lokhust Lord

BATTLELINE
Immortals (5)`),
    ).toMatchObject({
      faction: 'Necrons',
      detachment: 'Pantheon of Woe',
      limit: 1000,
      sizeName: 'Incursion',
      unread: ['Painted and based'],
    })
  })

  it('keeps a hyphenated faction whole over a detachment on its own line', () => {
    const parsed = fromPlainListText(`Xenos - Necrons
Pantheon of Woe
Strike Force – 2000 Points

CHARACTERS
Lokhust Lord`)

    expect(parsed).toMatchObject({ faction: 'Xenos - Necrons', detachment: 'Pantheon of Woe' })
    expect(parsed).not.toHaveProperty('unread')
  })

  it('reads one section under a faction and detachment, and wargear joined by "and"', () => {
    expect(
      fromPlainListText(`NECRONS – PANTHEON OF WOE

PERSONNAGES
- Tomb Blades (5) – 4x Particle beamer and 1x Twin gauss blaster`),
    ).toMatchObject({
      faction: 'NECRONS',
      detachment: 'PANTHEON OF WOE',
      units: [
        {
          name: 'Tomb Blades',
          selections: [
            { name: 'Particle beamer', count: 4 },
            { name: 'Twin gauss blaster', count: 1 },
          ],
        },
      ],
    })
  })

  it('reports notes and labelled lines that lost their indent instead of reading them as units', () => {
    const parsed = fromPlainListText(`CHARACTERS
Notes: bring dice
- Lokhust Lord – 80 pts
Amélioration : Demanding Leader – 10 pts
Proxy: spare model

BATTLELINE
- Immortals (10) – 140 pts
Still painting these`)

    expect(parsed).toMatchObject({
      unread: ['Notes: bring dice'],
      units: [
        {
          name: 'Lokhust Lord',
          selections: [{ name: 'Enhancements: Demanding Leader', count: 1 }],
          unread: ['Proxy: spare model'],
        },
        { name: 'Immortals', unread: ['Still painting these'] },
      ],
    })
    expect(parsed?.units).toHaveLength(2)
  })

  it('splits a hyphenated faction from its detachment at the longer dash, and reads a price before wargear joined by "et"', () => {
    expect(
      fromPlainListText(`Xenos - Necrons – Pantheon of Woe

AUTRES UNITÉS
- Tomb Blades (5) – 125 pts – 4 multi-rayonneurs et 1 Ailettes de bouclier`),
    ).toMatchObject({
      faction: 'Xenos - Necrons',
      detachment: 'Pantheon of Woe',
      units: [
        {
          name: 'Tomb Blades',
          models: 5,
          points: 125,
          selections: [
            { name: 'multi-rayonneurs', count: 4 },
            { name: 'Ailettes de bouclier', count: 1 },
          ],
        },
      ],
    })
  })

  it.each([
    ['a single heading with no setup', 'Notes for Saturday\nCHARACTERS\nLokhust Lord – 80 pts'],
    ['a single heading under two lines of prose', 'Notes for Saturday\nBring dice\nCHARACTERS\nLokhust Lord – 80 pts'],
    ['headings over no units', 'CHARACTERS\n\nBATTLELINE\n'],
  ])('reads nothing from %s', (_, text) => {
    expect(fromPlainListText(text)).toBeNull()
  })
})
