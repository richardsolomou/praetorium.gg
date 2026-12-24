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

  it('reports a labelled note above the first unit instead of reading it as a unit', () => {
    const parsed = fromPlainListText(`CHARACTERS
Notes: bring dice
- Lokhust Lord – 80 pts

BATTLELINE
- Immortals (10) – 140 pts`)

    expect(parsed).toMatchObject({ unread: ['Notes: bring dice'], units: [{ name: 'Lokhust Lord' }, { name: 'Immortals' }] })
    expect(parsed?.units).toHaveLength(2)
  })

  it('gives a flush-left enhancement to the character above it', () => {
    expect(
      fromPlainListText(`CHARACTERS
- Lokhust Lord – 80 pts
- Amélioration : Demanding Leader – 10 pts

BATTLELINE
- Immortals (10) – 140 pts`)?.units,
    ).toMatchObject([{ name: 'Lokhust Lord', selections: [{ name: 'Enhancements: Demanding Leader', count: 1 }] }, { name: 'Immortals' }])
  })

  it('reports a flush-left proxy label under its unit instead of adding a unit', () => {
    const units = fromPlainListText(`CHARACTERS
- Lokhust Lord – 80 pts
Proxy: spare model

BATTLELINE
- Immortals (10) – 140 pts`)?.units

    expect(units).toMatchObject([{ name: 'Lokhust Lord', unread: ['Proxy: spare model'] }, { name: 'Immortals' }])
    expect(units).toHaveLength(2)
  })

  it('reads units with and without a bullet in one section', () => {
    expect(
      fromPlainListText(`NECRONS – PANTHEON OF WOE

CHARACTERS
- Lokhust Lord – 80 pts
Chronomancer (Warlord) – 65 pts
Overlord (85 pts)`)?.units,
    ).toMatchObject([
      { name: 'Lokhust Lord', points: 80 },
      { name: 'Chronomancer', warlord: true, points: 65 },
      { name: 'Overlord', points: 85 },
    ])
  })

  it("reads an enhancement after a unit's price", () => {
    expect(
      fromPlainListText(`NECRONS – PANTHEON OF WOE

CHARACTERS
- Lokhust Lord – 80 pts – Enhancement: Demanding Leader`)?.units,
    ).toMatchObject([{ name: 'Lokhust Lord', points: 80, selections: [{ name: 'Enhancements: Demanding Leader', count: 1 }] }])
  })

  it("reads a unit's price before its priced enhancement", () => {
    expect(
      fromPlainListText(`NECRONS – PANTHEON OF WOE

CHARACTERS
- Lokhust Lord – 80 pts – Enhancement: Demanding Leader – 10 pts`)?.units,
    ).toMatchObject([{ name: 'Lokhust Lord', points: 80, selections: [{ name: 'Enhancements: Demanding Leader', count: 1 }] }])
  })

  it('splits a hyphenated faction from its detachment at the longer dash', () => {
    expect(
      fromPlainListText(`Xenos - Necrons – Pantheon of Woe

CHARACTERS
Lokhust Lord`),
    ).toMatchObject({ faction: 'Xenos - Necrons', detachment: 'Pantheon of Woe' })
  })

  it("reads a price before wargear on a unit's line", () => {
    expect(
      fromPlainListText(`NECRONS – PANTHEON OF WOE

OTHER DATASHEETS
- Tomb Blades (5) – 125 pts – 4 Particle beamers`)?.units,
    ).toMatchObject([{ name: 'Tomb Blades', models: 5, points: 125, selections: [{ name: 'Particle beamers', count: 4 }] }])
  })

  it('splits French counted wargear joined by "et"', () => {
    expect(
      fromPlainListText(`NECRONS – PANTHEON OF WOE

AUTRES UNITÉS
- Lames sépulcrales (5) – 4 multi-rayonneurs et 1 Ailettes de bouclier`)?.units,
    ).toMatchObject([
      {
        name: 'Lames sépulcrales',
        selections: [
          { name: 'multi-rayonneurs', count: 4 },
          { name: 'Ailettes de bouclier', count: 1 },
        ],
      },
    ])
  })

  it.each([
    ['a single heading with no setup', 'Notes for Saturday\nCHARACTERS\nLokhust Lord – 80 pts'],
    ['a single heading under two lines of prose', 'Notes for Saturday\nBring dice\nCHARACTERS\nLokhust Lord – 80 pts'],
    ['headings over no units', 'CHARACTERS\n\nBATTLELINE\n'],
  ])('reads nothing from %s', (_, text) => {
    expect(fromPlainListText(text)).toBeNull()
  })

  it('reads bracket-priced units straight under a battle size, with no section heading', () => {
    const parsed = fromPlainListText(`Tyranids
Invasion Fleet
Strike Force - 2000 Points

Hive Tyrant (195 points)
Warlord
Painted green
20 Termagants (120 points)
2x Exocrine (280 points)`)

    expect(parsed).toMatchObject({
      faction: 'Tyranids',
      detachment: 'Invasion Fleet',
      limit: 2000,
      units: [
        { name: 'Hive Tyrant', points: 195, warlord: true },
        { name: 'Termagants', points: 120, count: 20 },
        { name: 'Exocrine', points: 280, count: 2 },
      ],
      unread: ['Painted green'],
    })
    expect(parsed!.units[0]).not.toHaveProperty('unread')
  })

  it('reads a battle size whose points are in brackets', () => {
    expect(fromPlainListText('Necrons\nStrike Force (2000 Points)\nOverlord (85 pts)\nLokhust Lord (80 pts)')).toMatchObject({
      faction: 'Necrons',
      limit: 2000,
      units: [{ name: 'Overlord' }, { name: 'Lokhust Lord' }],
    })
  })

  it('keeps the detachment under a faction line that prints its total in brackets', () => {
    expect(
      fromPlainListText('Necrons (1995 pts)\nPantheon of Woe\nStrike Force – 2000 Points\n\nCHARACTERS\n- Overlord – 85 pts'),
    ).toMatchObject({ detachment: 'Pantheon of Woe', limit: 2000 })
  })

  it('reads no headingless text with one priced line, or with no battle size', () => {
    expect(fromPlainListText('We play Strike Force - 2000 Points\nHive Tyrant (195 points)\nExocrine (140 points)')).toBeNull()
    expect(fromPlainListText('Strike Force - 2000 Points\nHive Tyrant (195 points)')).toBeNull()
    expect(fromPlainListText('Tyranids\nHive Tyrant (195 points)\nExocrine (140 points)')).toBeNull()
  })
})
