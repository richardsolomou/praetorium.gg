import { describe, expect, it } from 'vitest'
import { importRosterFormat } from './rosterFiles'

// Earlier readers claim loose layouts, so each new one is checked to reach its own reader.
it("reads Mini Headquarters' layouts with their own readers", () => {
  const miniHeadquarters = `Factions utilisées : Blood Angels
Points d'armée : 2000
Détachements : 
Blood Angels - Groupe d'Assaut Liberator
+++++++++++++++++++++++++++++++++++++++++++++++
Véhicules 1 : Repulsor [170pts] Bordée défensive Repulsor`
  const sectioned = `Adeptus Custodes : Liste
### Détachements : 
* Adeptus Custodes - Lions de l'Empereur
Custodiens Allarus (3) : 165 pts`
  expect([importRosterFormat(miniHeadquarters), importRosterFormat(sectioned)]).toEqual(['miniheadquarters', 'sectioned-list'])
})

it('reads no text with a line longer than any list has', () => {
  const list = (line: string) => `Adeptus Custodes : Liste\n### Détachements :\n${line}\nCustodiens Allarus (3) : 165 pts`
  expect([importRosterFormat(list('x'.repeat(2_000))), importRosterFormat(list('x'.repeat(2_001)))]).toEqual([
    'sectioned-list',
    'unrecognized',
  ])
})

// Lists typed by hand under the official app's section headings, as a player shares them in a message.
describe('a hand-typed sectioned list', () => {
  const frenchUnits = `PERSONNAGES
- Lokhust Lord (Seigneur de guerre) – 80 pts
  - Amélioration : Demanding Leader – 10 pts

BATTLELINE
- Immortals (10) – 140 pts

AUTRES UNITÉS
- Tomb Blades (5) – 125 pts
  - 4 Particle beamers
  - Proxy : Canoptek Scarabs`
  const frenchSetup = `DÉTACHEMENT
Pantheon of Woe
Force de frappe – Take and Hold`

  it('reads a French list with dashed units as a plain list', () => {
    expect<string>(importRosterFormat(`${frenchSetup}\n\n${frenchUnits}`)).toBe('plain-list')
  })

  it('reads a French list under its faction and detachment heading as a plain list', () => {
    expect<string[]>([
      importRosterFormat(`NECRONS – PANTHEON OF WOE\n\n${frenchSetup}\n\n${frenchUnits}`),
      importRosterFormat(`NECRONS – PANTHEON OF WOE\nListe de travail – 2 000 points\n${frenchSetup}\n\n${frenchUnits}`),
    ]).toEqual(['plain-list', 'plain-list'])
  })

  it('reads an English list that prints no points on its units as a plain list', () => {
    const english = `Necrons
Pantheon of Woe
Strike Force – 2000 Points

CHARACTERS
Lokhust Lord (Warlord)

BATTLELINE
Immortals (10)

OTHER DATASHEETS
Tomb Blades (5) – 4 Particle beamers`
    expect<string>(importRosterFormat(english)).toBe('plain-list')
  })

  it('reads no prose without army-list sections', () => {
    const prose = `Hi, here is what I want to bring on Saturday.
I still have to paint the Lokhust Lord – maybe 80 pts?
Let me know if the table is free.`
    expect(importRosterFormat(prose)).toBe('unrecognized')
  })
})
