import { describe, expect, it } from 'vitest'
import { buildIndex } from '../core/catalogue'
import { importNamesOf } from '../shared/importNames'
import type { ImportVsMaps } from '../shared/importedVsPicks'
import { calculateRosterPrice, SAVED_DATASHEET_UNAVAILABLE } from '../shared/pricing'
import { importRosterFile } from '../shared/rosterFiles'
import type { LoadedRules } from '../shared/rules'
import { vsCurrentOf } from '../shared/vsCurrent'
import { legacyImportIds } from './legacyNames'
import {
  gladiusList,
  gladiusTaskForce,
  intercessorSquad,
  spaceMarines,
  VS_ONLY_RULES_VERSION,
  vsOnlyCatalogue,
  vsOnlyLoaded,
} from './vsOnly.fixtures'

const loaded = vsOnlyCatalogue()
/** The names lists are read by, as production reads them from the frozen maps, with no release's rules beside them. */
const rules = {
  importNames: importNamesOf(undefined, {}, legacyImportIds, VS_ONLY_RULES_VERSION),
  detachmentReferences: new Map(),
  detachmentDetails: new Map(),
  dispositions: new Map(),
} as unknown as LoadedRules
const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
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
            units: [{ id: grinder, name: 'Soul Grinder', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 190 }] }] }],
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

  // A list prints the Knight's carapace weapon in the plural, "Icarus autocannons", where VS Data names one Twin Icarus
  // autocannon, as it spells many a weapon in another number than the lists do.
  it('reads a weapon the list prints in another number, as a Knight Preceptor’s Icarus autocannons', () => {
    const preceptor = 'imperial-knights.knight-preceptor'
    const own = (name: string) => `${preceptor}.${name}`
    const knight = own('knight-preceptor')
    const weapons: Record<string, string> = {
      'las-impulsor': 'Las-impulsor',
      'questoris-multi-laser': 'Questoris multi-laser',
      'reaper-chainsword': 'Reaper chainsword',
      meltagun: 'Meltagun',
      'questoris-heavy-stubber': 'Questoris heavy stubber',
      'thunderstrike-gauntlet': 'Thunderstrike gauntlet',
      'ironstorm-missile-pod': 'Ironstorm missile pod',
      'stormspear-rocket-pod': 'Stormspear rocket pod',
      'twin-icarus-autocannon': 'Twin Icarus autocannon',
    }
    const option = (name: string, choices: string[], replaces?: string) =>
      record(name, {
        unit: preceptor,
        carrier: knight,
        per: 'carrier',
        choose: { min: 0, max: 1 },
        choices: choices.map(own),
        ...(replaces ? { replaces: { [own(replaces)]: 1 } } : {}),
      })
    const knights = vsOnlyCatalogue(
      vsOnlyLoaded({
        definitions: {
          faction: { 'imperial-knights': record('Imperial Knights') },
          detachment: { 'imperial-knights.valourstrike-lance': record('Valourstrike Lance', { faction: 'imperial-knights' }) },
          unit: {
            [preceptor]: record('Knight Preceptor', {
              faction: 'imperial-knights',
              keywords: ['VEHICLE', 'WALKER', 'TITANIC', 'CHARACTER', 'KNIGHT PRECEPTOR'],
              sizes: [1],
            }),
          },
          model: {
            [knight]: record('Knight Preceptor', {
              unit: preceptor,
              min: 1,
              max: 1,
              wargear: { [own('las-impulsor')]: 1, [own('questoris-multi-laser')]: 1, [own('reaper-chainsword')]: 1 },
            }),
          },
          'roster-option': {
            [own('knight-preceptor-questoris-multi-laser')]: option(
              'Knight Preceptor Questoris multi-laser',
              ['meltagun', 'questoris-heavy-stubber'],
              'questoris-multi-laser',
            ),
            [own('knight-preceptor-reaper-chainsword')]: option(
              'Knight Preceptor Reaper chainsword',
              ['thunderstrike-gauntlet'],
              'reaper-chainsword',
            ),
            [own('knight-preceptor-wargear')]: option('Knight Preceptor wargear', [
              'ironstorm-missile-pod',
              'stormspear-rocket-pod',
              'twin-icarus-autocannon',
            ]),
          },
          wargear: Object.fromEntries(Object.entries(weapons).map(([id, name]) => [own(id), record(name)])),
        },
        factions: [
          {
            id: 'imperial-knights',
            detachments: [{ id: 'imperial-knights.valourstrike-lance', dp: 3, enhancements: [] }],
            units: [{ id: preceptor, name: 'Knight Preceptor', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 365 }] }] }],
          },
        ],
      }),
    )
    const list = `Preceptor (365 Points)

Imperial Knights
Valourstrike Lance (3 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Knight Preceptor (365 Points)
  • 1x Icarus autocannons
  • 1x Las-impulsor
  • 1x Meltagun
  • 1x Thunderstrike gauntlet

${footer}`
    const { units, unplaced } = importRosterFile({ file: list }, knights, undefined, rules)
    expect({ carapace: units[0]?.vs?.options[own('knight-preceptor-wargear')], unplaced }).toEqual({
      carapace: { [own('twin-icarus-autocannon')]: 1 },
      unplaced: [],
    })
  })
})

describe('a list imported with BSData definitions', () => {
  // A book holding one BSData datasheet, and a squad only VS Data defines, as an older download meets a newer unit.
  const added = 'space-marines.test-reivers'
  const vsOnly = vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        unit: {
          [added]: record('Test Reivers', { faction: spaceMarines.faction, keywords: ['INFANTRY', 'ADEPTUS ASTARTES'], sizes: [5] }),
        },
        model: { [`${added}.reiver`]: record('Reiver', { unit: added, min: 5, max: 5, wargear: {} }) },
      },
      factions: [
        {
          id: spaceMarines.faction,
          detachments: [],
          units: [{ id: added, name: 'Test Reivers', tiers: [{ copies: { from: 1 }, costs: [{ models: 5, points: 80 }] }] }],
        },
      ],
    }),
  )
  const index = buildIndex(
    [
      { gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: 'pts', name: 'pts' }] } },
      {
        catalogue: {
          id: spaceMarines.catalogueId,
          name: 'Imperium - Adeptus Astartes - Space Marines',
          selectionEntries: [{ id: intercessorSquad.entryId, name: 'Intercessor Squad', type: 'unit' }],
        },
      },
    ],
    'test',
  )
  const reivers = `Test Reivers (80 Points)
  • 5x Reiver`

  it('matches no unit only VS Data defines, as before VS Data could stand in for the catalogue', () => {
    const list = `Reivers (80 Points)

Space Marines
Gladius Task Force (3 Detachment Points)
Strike Force (2,000 Points)

INFANTRY

${reivers}

${footer}`
    // Read with no frozen names, as an older offline download is, so a datasheet is named by what defines it.
    const imported = importRosterFile({ file: list }, { ...vsOnly, index })
    expect(imported.units.map((unit) => unit.entryId)).toEqual([])
    expect(imported.unknown.map((unknown) => unknown.name)).toContain('Test Reivers')
  })

  it('reads the unit the picker offers by its `vs:` entry beside a catalogue datasheet, on the current server', () => {
    // The current rules version as the server reads it, with the frozen maps a device never holds.
    const current = { ...vsOnly, index, vs: vsCurrentOf(vsOnly.vsRoster!, VS_ONLY_RULES_VERSION) }
    const maps: ImportVsMaps = { options: {}, allegiances: {}, models: new Set() }
    const list = file.replace('Gladius (85 Points)', 'Gladius (165 Points)').replace(footer, `INFANTRY\n\n${reivers}\n\n${footer}`)
    const imported = importRosterFile({ file: list }, current, undefined, rules, undefined, undefined, maps)
    expect({
      units: imported.units.map((unit) => [unit.entryId, unit.vs]),
      currentPoints: imported.currentPoints,
      unknown: imported.unknown,
      unplaced: imported.unplaced,
    }).toEqual({
      units: [
        [intercessorSquad.entryId, { models: { [intercessorSquad.sergeant]: 1, [intercessorSquad.intercessor]: 4 }, options: {} }],
        [`vs:${added}`, { models: { [`${added}.reiver`]: 5 }, options: {} }],
      ],
      currentPoints: 165,
      unknown: [],
      unplaced: [],
    })
  })
})
