import { describe, expect, it } from 'vitest'
import { importNamesOf } from '../shared/importNames'
import { calculateRosterPrice } from '../shared/pricing'
import { SAVED_DATASHEET_UNAVAILABLE } from '../shared/retiredDatasheet'
import { importRosterFile } from '../shared/rosterFiles'
import type { LoadedRules } from '../shared/rules'
import { legacyImportIds } from './legacyNames'
import {
  gladiusList,
  gladiusTaskForce,
  intercessorSquad,
  pricedUnit,
  spaceMarines,
  VS_ONLY_RULES_VERSION,
  vsOnlyCatalogue,
  vsOnlyLoaded,
} from './vsOnly.fixtures'
import { record } from '../core/vsRecord.fixtures'

const loaded = vsOnlyCatalogue()
/** The names lists are read by, as production reads them from the frozen maps, with no release's rules beside them. */
const rules = {
  importNames: importNamesOf(undefined, {}, legacyImportIds, VS_ONLY_RULES_VERSION),
  detachmentReferences: new Map(),
  detachmentDetails: new Map(),
  dispositions: new Map(),
} as unknown as LoadedRules
const footer = 'Exported with App Version: v2.8.1 (149), Data Version: v995'

/** A Gladius Task Force list of one Intercessor Squad as the official app exports it. */
const file = `Gladius (85 Points)

Space Marines
Gladius Task Force (3 Detachment Points)
Strike Force (2,000 Points)

BATTLELINE

Intercessor Squad (85 Points)
  • 1x Intercessor Sergeant
     ◦ 1x Bolt Pistol
     ◦ 1x Bolt Rifle
     ◦ 1x Knives and Fists
  • 4x Intercessor
     ◦ 4x Bolt Pistol
     ◦ 4x Bolt Rifle
     ◦ 4x Knives and Fists

${footer}`

describe('a list imported with no BSData definitions', () => {
  it('reads its faction, Detachment and units from VS Data alone', () => {
    const imported = importRosterFile({ file }, loaded, undefined, rules)
    expect({
      catalogueId: imported.catalogueId,
      detachmentIds: imported.detachmentIds,
      units: imported.units.map((unit) => ({ entryId: unit.entryId, models: unit.vs?.models })),
      unknown: imported.unknown,
      unplaced: imported.unplaced,
    }).toEqual({
      catalogueId: spaceMarines.catalogueId,
      detachmentIds: [gladiusTaskForce.detachmentId],
      units: [{ entryId: intercessorSquad.entryId, models: { [intercessorSquad.sergeant]: 1, [intercessorSquad.intercessor]: 4 } }],
      unknown: [],
      unplaced: [],
    })
  })

  it('brings in a datasheet VS Data cannot build as a pick its list reads as unavailable, by its frozen name', () => {
    // Retired by MFM 1.7, which no release since defines; and one the book offers that the release doesn't build.
    const tactical = '453-8d3-1fbd-293e'
    const walls = '52a0-2f07-647b-30d0'
    const list = file.replace(
      footer,
      `OTHER DATASHEETS

Tactical Squad (140 Points)
  • 1x Tactical Sergeant
  • 9x Tactical Marine

Imperial Fortress Walls (160 Points)
  • 1x Imperial Fortress Walls

${footer}`,
    )
    const imported = importRosterFile({ file: list }, loaded, undefined, rules)
    expect(imported.units.map((unit) => [unit.entryId, Boolean(unit.vs)])).toEqual([
      [intercessorSquad.entryId, true],
      [tactical, false],
      [walls, false],
    ])
    expect(imported.unknown).toEqual([])
    const priced = calculateRosterPrice(
      { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null, units: imported.units },
      loaded,
      rules,
    )!
    expect(priced.errors.filter((error) => error.message === SAVED_DATASHEET_UNAVAILABLE).map((error) => error.entryName)).toEqual([
      'Tactical Squad',
      'Imperial Fortress Walls [Legends]',
    ])
  })

  it('keeps a datasheet the book offered that VS Data cannot build, unbuilt, for the list to report by its frozen name', () => {
    // The seed release defines no Hellblaster Squad, as VS Data retires some datasheets a book offered.
    const hellblasters = '4c8-e877-566b-a1ee'
    const withHellblasters = file.replace(footer, `OTHER DATASHEETS\n\nHellblaster Squad (110 Points)\n  • 5x Hellblaster\n\n${footer}`)
    const imported = importRosterFile({ file: withHellblasters }, loaded, undefined, rules)
    const priced = calculateRosterPrice(
      { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null, units: imported.units },
      loaded,
      rules,
    )
    const reason = 'this datasheet is no longer available; choose a current unit'
    expect({
      units: imported.units.map((unit) => [unit.entryId, Boolean(unit.vs)]),
      unknown: imported.unknown,
      unplaced: imported.unplaced,
      errors: priced?.errors,
    }).toEqual({
      units: [
        [intercessorSquad.entryId, true],
        [hellblasters, false],
      ],
      unknown: [],
      unplaced: [{ unit: 'Hellblaster Squad', choices: [{ name: 'Hellblaster Squad', reason }] }],
      errors: [{ entryId: hellblasters, entryName: 'Hellblaster Squad', message: SAVED_DATASHEET_UNAVAILABLE, picks: [1] }],
    })
  })

  it('leaves out a book datasheet VS Data defines but leaves unpriced, as it did before', () => {
    // A VS read would build it at no points, so it stays the unknown name it was before the unbuilt pool.
    const squad = 'space-marines.hellblaster-squad'
    const unpriced = vsOnlyCatalogue(
      vsOnlyLoaded({
        definitions: {
          unit: {
            [squad]: record('Hellblaster Squad', { faction: 'space-marines', keywords: ['INFANTRY', 'HELLBLASTER SQUAD'], sizes: [5] }),
          },
          model: { [`${squad}.hellblaster`]: record('Hellblaster', { unit: squad, min: 5, max: 5, wargear: {} }) },
        },
      }),
    )
    const withHellblasters = file.replace(footer, `OTHER DATASHEETS\n\nHellblaster Squad (110 Points)\n  • 5x Hellblaster\n\n${footer}`)
    const imported = importRosterFile({ file: withHellblasters }, unpriced, undefined, rules)
    expect({ units: imported.units.map((unit) => unit.entryId), unknown: imported.unknown }).toEqual({
      units: [intercessorSquad.entryId],
      unknown: [{ name: 'Hellblaster Squad', reason: 'no Space Marines datasheet is called that' }],
    })
  })

  describe('a Soul Grinder whose list names no god', () => {
    // The release's Soul Grinder: one datasheet for the four gods, each god taking its own weapon.
    const grinder = 'chaos-daemons.soul-grinder'
    const own = (name: string) => `${grinder}.${name}`
    const god = (name: string) => `chaos-daemons.daemonic-allegiance.${name}`
    const weapons: Record<string, string> = {
      'harvester-cannon': 'Harvester cannon',
      'iron-claw': 'Iron claw',
      warpsword: 'Warpsword',
      'torrent-of-burning-blood': 'Torrent of burning blood',
      'phlegm-bombardment': 'Phlegm bombardment',
      'warp-gaze': 'Warp gaze',
      'scream-of-despair': 'Scream of despair',
    }
    const daemons = vsOnlyCatalogue(
      vsOnlyLoaded({
        definitions: {
          faction: { 'chaos-daemons': record('Chaos Daemons') },
          detachment: { 'chaos-daemons.daemonic-incursion': record('Daemonic Incursion', { faction: 'chaos-daemons' }) },
          allegiance: Object.fromEntries(
            ['khorne', 'nurgle', 'slaanesh', 'tzeentch'].map((name) => [god(name), record(name[0]!.toUpperCase() + name.slice(1))]),
          ),
          unit: {
            [grinder]: record('Soul Grinder', {
              faction: 'chaos-daemons',
              keywords: ['VEHICLE', 'WALKER', 'CHAOS', 'SOUL GRINDER', 'DAEMON'],
              sizes: [1],
              allegiances: [
                {
                  choices: [god('khorne'), god('tzeentch'), god('nurgle'), god('slaanesh')],
                  required: true,
                  requires: {
                    [god('khorne')]: own('torrent-of-burning-blood'),
                    [god('nurgle')]: own('phlegm-bombardment'),
                    [god('slaanesh')]: own('scream-of-despair'),
                    [god('tzeentch')]: own('warp-gaze'),
                  },
                },
              ],
            }),
          },
          model: {
            [own('soul-grinder')]: record('Soul Grinder', {
              unit: grinder,
              min: 1,
              max: 1,
              wargear: { [own('harvester-cannon')]: 1, [own('iron-claw')]: 1, [own('warpsword')]: 1 },
            }),
          },
          'roster-option': {
            [own('soul-grinder-wargear')]: record('Soul Grinder wargear', {
              unit: grinder,
              carrier: own('soul-grinder'),
              per: 'carrier',
              choose: { min: 1, max: 1 },
              choices: [own('torrent-of-burning-blood'), own('phlegm-bombardment'), own('warp-gaze'), own('scream-of-despair')],
            }),
          },
          wargear: Object.fromEntries(Object.entries(weapons).map(([id, name]) => [own(id), record(name)])),
        },
        factions: [
          {
            id: 'chaos-daemons',
            detachments: [{ id: 'chaos-daemons.daemonic-incursion', dp: 2, enhancements: [] }],
            units: [pricedUnit(grinder, 'Soul Grinder', 1, 190)],
          },
        ],
      }),
    )
    /** A list of one Soul Grinder that names no god, carrying `printed`, as the official app exports it. */
    const imported = (printed: readonly string[]) =>
      importRosterFile(
        {
          file: `Grinder (190 Points)

Chaos Daemons
Daemonic Incursion (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Soul Grinder (190 Points)
  • 1x Soul Grinder
${printed.map((name) => `     ◦ 1x ${name}`).join('\n')}

${footer}`,
        },
        daemons,
        undefined,
        rules,
      )

    it('comes in as the one god its printed wargear reads as, and says so', () => {
      const { units, unplaced } = imported(['Harvester cannon', 'Iron claw', 'Warpsword', 'Phlegm bombardment'])
      expect(units.map((unit) => [unit.entryId, unit.vs?.allegiance, unit.vs?.options])).toEqual([
        ['6dd1-5717-67ef-5c43', god('nurgle'), { [own('soul-grinder-wargear')]: { [own('phlegm-bombardment')]: 1 } }],
      ])
      expect(unplaced).toEqual([
        { unit: 'Soul Grinder', choices: [{ name: 'Allegiance', reason: 'the list names no god; its wargear reads as Nurgle' }] },
      ])
    })

    it('comes in as Khorne where its printed wargear reads as Khorne alone, with the weapon Khorne takes', () => {
      const { units, unplaced } = imported(['Harvester cannon', 'Iron claw', 'Warpsword', 'Torrent of burning blood'])
      expect(units.map((unit) => [unit.entryId, unit.vs?.allegiance, unit.vs?.options])).toEqual([
        ['98bd-6217-a3ac-b86a', god('khorne'), { [own('soul-grinder-wargear')]: { [own('torrent-of-burning-blood')]: 1 } }],
      ])
      expect(unplaced).toEqual([
        { unit: 'Soul Grinder', choices: [{ name: 'Allegiance', reason: 'the list names no god; its wargear reads as Khorne' }] },
      ])
    })

    it('comes in as the first god’s, unbuilt, where its print names no wargear to read it by, and says so', () => {
      const { units, unplaced } = imported([])
      expect(units.map((unit) => [unit.entryId, unit.vs])).toEqual([['98bd-6217-a3ac-b86a', undefined]])
      expect(unplaced).toEqual([
        {
          unit: 'Soul Grinder',
          choices: [
            { name: 'Allegiance', reason: 'the list names no god, so it came in as Khorne Soul Grinder' },
            { name: 'Soul Grinder', reason: 'its loadout could not be read, so add it again' },
          ],
        },
      ])
    })
  })

  describe('a number typed before a unit', () => {
    const typed = (...units: string[]) =>
      importRosterFile(
        { file: ['Space Marines', 'Gladius Task Force', 'Strike Force - 2000 Points', '', ...units].join('\n') },
        loaded,
        undefined,
        rules,
      )
    const sizes = (imported: ReturnType<typeof typed>) =>
      imported.units.map((unit) => Object.values(unit.vs?.models ?? {}).reduce((sum, models) => sum + models, 0))

    it('is its models where the datasheet fields that many, else that many units', () => {
      const imported = typed(
        '10 Intercessor Squad (170 points)',
        '2 Intercessor Squad (170 points)',
        '3 Intercessor Squad (10) (510 points)',
      )
      expect(sizes(imported)).toEqual([10, 5, 5, 10, 10, 10])
      expect(imported).toMatchObject({ sourceUnitCount: 6, unknown: [], unplaced: [] })
    })

    it('is its models under a section heading too', () => {
      expect(sizes(typed('BATTLELINE', '- 10x Intercessor Squad – 170 pts'))).toEqual([10])
    })

    it('reports a squad over its largest size instead of adding a squad a model', () => {
      const imported = typed('Intercessor Squad (85 points)', '20 Intercessor Squad (340 points)')
      expect(imported.units).toHaveLength(2)
      expect(imported.unplaced).toHaveLength(1)
    })

    it('reports more models than a squad of one fixed size, instead of importing its own size', () => {
      const unit = { [intercessorSquad.unit]: record('Intercessor Squad', { faction: spaceMarines.faction, keywords: [], sizes: [5] }) }
      const imported = importRosterFile(
        { file: 'Space Marines\nStrike Force - 2000 Points\nBATTLELINE\n5 Intercessor Squad\n10 Intercessor Squad' },
        vsOnlyCatalogue(vsOnlyLoaded({ definitions: { unit } })),
        undefined,
        rules,
      )
      expect(sizes(imported)).toEqual([5])
      expect(imported.unknown).toMatchObject([{ name: '10 Intercessor Squad' }])
    })

    it('shares the wargear between the units', () => {
      const imported = typed('2 Intercessor Squad (170 points)', '10x Bolt Rifle', 'Intercessor Squad (85 points)')
      expect(sizes(imported)).toEqual([5, 5, 5])
      expect(imported.unplaced).toEqual([])
    })

    it.each(['Warlord', '1x Warlord', 'Enhancement: Artificer Armour'])('gives a line taken once to the first of the units: %s', (line) => {
      // Neither is one this squad can take, so each unit given the line is reported.
      const imported = typed('2 Intercessor Squad (170 points)', line, 'Intercessor Squad (85 points)')
      expect(imported.unplaced.map(({ unit }) => unit)).toEqual(['Intercessor Squad (entry 1)'])
    })

    it('cannot take the list past the entries an import holds', () => {
      expect(() => typed('Intercessor Squad (85 points)', '99999999999 Intercessor Squad (10) (170 points)')).toThrow('at most 100 entries')
    })
  })
})

it('reads where each unit starts from Praetorium’s own text, and leaves a unit that joined another where that one starts', () => {
  const squad = (...facts: string[]) => ['Intercessor Squad (85 Points)', ...facts, '5 models'].join('\n  • ')
  const setup = 'Adeptus Astartes\nGladius Task Force (3 Detachment Points)\nStrike Force (2,000 Points)'
  const starts = (...units: string[]) => {
    const text = ['Gladius (255 Points)', setup, 'BATTLELINE', ...units, 'Exported with Praetorium.gg v1.0.0\n'].join('\n\n')
    const imported = importRosterFile({ file: text }, loaded, undefined, rules)
    expect([imported.unknown, imported.unplaced]).toEqual([[], []])
    return imported.units.map((unit) => [unit.attachedTo, unit.redeploys ? 'redeploys' : unit.startsIn])
  }
  const joined = squad('Leading: Intercessor Squad (2)', 'Starts in: Deep Strike')
  expect(starts(joined, squad('Starts in: Strategic Reserves'), squad('Starts in: Deep Strike'))).toEqual([
    [1, undefined],
    [undefined, 'strategic-reserves'],
    [undefined, 'deep-strike'],
  ])
  expect(starts(squad('Redeploys to: Strategic Reserves'))).toEqual([[undefined, 'redeploys']])
  expect(starts(joined, squad(), squad())).toEqual([
    [1, undefined],
    [undefined, undefined],
    [undefined, undefined],
  ])
})
