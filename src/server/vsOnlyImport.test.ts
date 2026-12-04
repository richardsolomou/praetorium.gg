import { describe, expect, it } from 'vitest'
import { buildIndex } from '../core/catalogue'
import { importNamesOf } from '../shared/importNames'
import { importRosterFile } from '../shared/rosterFiles'
import type { LoadedRules } from '../shared/rules'
import { legacyImportIds } from './legacyNames'
import { gladiusTaskForce, intercessorSquad, spaceMarines, VS_ONLY_RULES_VERSION, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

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

  it('brings in a Soul Grinder that names no god as the first god’s, and says so', () => {
    const grinder = 'chaos-daemons.soul-grinder'
    const daemons = vsOnlyCatalogue(
      vsOnlyLoaded({
        definitions: {
          faction: { 'chaos-daemons': record('Chaos Daemons') },
          detachment: { 'chaos-daemons.daemonic-incursion': record('Daemonic Incursion', { faction: 'chaos-daemons' }) },
          unit: { [grinder]: record('Soul Grinder', { faction: 'chaos-daemons', keywords: ['VEHICLE', 'CHAOS', 'DAEMON'], sizes: [1] }) },
          model: { [`${grinder}.soul-grinder`]: record('Soul Grinder', { unit: grinder, min: 1, max: 1, wargear: {} }) },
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
    const list = `Grinder (190 Points)

Chaos Daemons
Daemonic Incursion (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Soul Grinder (190 Points)
  • 1x Soul Grinder

${footer}`
    const imported = importRosterFile({ file: list }, daemons, undefined, rules)
    expect(imported.units.map((unit) => unit.entryId)).toEqual(['98bd-6217-a3ac-b86a'])
    expect(imported.unplaced[0]?.choices).toContainEqual({
      name: 'Allegiance',
      reason: 'the list names no god, so it came in as Khorne Soul Grinder',
    })
  })
})

describe('a list imported with BSData definitions', () => {
  it('matches no unit only VS Data defines, as before VS Data could stand in for the catalogue', () => {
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
    const list = `Reivers (80 Points)

Space Marines
Gladius Task Force (3 Detachment Points)
Strike Force (2,000 Points)

INFANTRY

Test Reivers (80 Points)
  • 5x Reiver

${footer}`
    // Read with no frozen names, as an older offline download is, so a datasheet is named by what defines it.
    const imported = importRosterFile({ file: list }, { ...vsOnly, index })
    expect(imported.units.map((unit) => unit.entryId)).toEqual([])
    expect(imported.unknown.map((unknown) => unknown.name)).toContain('Test Reivers')
  })
})
