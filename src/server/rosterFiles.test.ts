import type { RosterPick, VsPick } from '../core/roster'
import { removedNamesOf, unmatchedDetachmentReason } from '../shared/importMismatch'
import { describe, expect, it } from 'vitest'
import { importRosterExchange, importRosterFile, importRosterCatalogueId } from '../shared/rosterFiles'
import { exportRosterFile, pricedRosterExport, sealedTextFacts } from '../shared/rosterExport'
import { matchesImportFaction, importReachOf } from '../shared/importFactions'
import { assumeWarlord } from '../shared/importedTextRoster'
import { groupHostCandidates } from '../shared/importedAttachments'
import type { Roster } from '../core/battle'
import { parseRosterSnapshot } from '../core/commands'
import { rosterSnapshot } from '../core/rosterSnapshot'
import { sealedRosterText } from '../core/sealedEventRosterBundle'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { LoadedRules } from '../shared/rules'
import { NO_IMPORT_NAMES } from '../shared/importNames'
import { fromBattleBaseText } from '../core/battlebase'
import { calculateRosterExportPrice, calculateRosterPrice } from '../shared/pricing'

const loaded: LoadedCatalogue = {
  revision: 'test-revision',
  factions: [
    { id: 'necrons', name: 'Xenos - Necrons', references: [] },
    { id: 'marines', name: 'Imperium - Space Marines', references: [] },
  ],
  detachments: new Map([
    [
      'necrons',
      {
        wrapperId: 'detachments',
        groupId: 'detachment-options',
        options: [
          { id: 'pantheon', name: 'Pantheon of Woe', disposition: 'disruption' },
          { id: 'skyshroud', name: 'Skyshroud Spearhead', disposition: 'reconnaissance' },
        ],
      },
    ],
  ]),
}

describe('roster export', () => {
  it('names no rules version, so an import reads the list on the current rules', () => {
    const exported = exportRosterFile(
      { catalogueId: 'codex~necrons', detachmentIds: [], disposition: null, limit: 2000, name: 'Preview army', units: [] },
      {
        ...loaded,
        edition: {
          id: 'codex',
          name: 'Necrons codex',
          status: 'preview',
          default: false,
          catalogueIds: ['necrons'],
          releases: [{ at: 1, status: 'preview' }],
        },
      },
      { points: 0, disposition: null, detachments: [], units: [] },
      [],
    )
    expect(exported.text).toMatch(/\n\nExported with Praetorium\.gg v\S+\n$/)
    expect(importRosterCatalogueId(exported.text)).toBeNull()
  })

  it('includes upgrades and both sides of an attachment', () => {
    const exported = exportRosterFile(
      {
        catalogueId: 'necrons',
        detachmentIds: [],
        disposition: null,
        limit: 2000,
        name: 'Attached force',
        units: [{ entryId: 'lord', attachedTo: 1 }, { entryId: 'immortals' }],
      },
      loaded,
      {
        points: 300,
        disposition: null,
        detachments: [],
        units: [
          {
            key: 0,
            entryId: 'lord',
            size: { models: 1 },
            name: 'Lokhust Lord',
            choices: [],
            points: 100,
            group: 'character',
            attachment: { kind: 'leader', targets: ['Immortals'] },
            enhancements: ['Murdermind'],
            upgrades: [],
            wargear: [],
            toggles: [],
          },
          {
            key: 1,
            entryId: 'immortals',
            size: { models: 5 },
            name: 'Immortals',
            choices: [],
            points: 200,
            group: 'other',
            attachment: null,
            enhancements: [],
            upgrades: ['Deepening Madness'],
            wargear: [],
            toggles: [],
          },
        ],
      },
      ['Purge the Foe', 'Reconnaissance'],
    )

    expect(exported.text).toContain('\nForce Dispositions: Purge the Foe, Reconnaissance\n')
    expect(exported.text).toContain('CHARACTERS\n\nLokhust Lord (100 Points)\n  • Leading: Immortals\n  • Enhancement: Murdermind\n')
    expect(exported.text).toContain(
      'OTHER DATASHEETS\n\nImmortals (200 Points)\n  • Leader: Lokhust Lord\n  • Deepening Madness\n  • 5 models\n',
    )
  })
})

it('says a unit is custom in a text list, and reads that line back as no selection', () => {
  const exported = exportRosterFile(
    {
      catalogueId: 'necrons',
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      name: 'Crusade force',
      units: [{ entryId: 'immortals', custom: { points: 10, abilities: [{ name: 'Second Wind', description: 'Stands back up' }] } }],
    },
    loaded,
    {
      points: 210,
      disposition: null,
      detachments: [],
      units: [
        {
          key: 0,
          entryId: 'immortals',
          size: { models: 5 },
          name: 'Immortals',
          choices: [],
          points: 210,
          group: 'other',
          attachment: null,
          enhancements: [],
          upgrades: [],
          wargear: [],
          toggles: [],
        },
      ],
    },
    [],
  )

  expect(exported.text).toContain('OTHER DATASHEETS\n\nImmortals (210 Points)\n  • Custom: +10 points, Second Wind\n')
  expect(fromBattleBaseText(exported.text)?.units).toMatchObject([{ name: 'Immortals', selections: [] }])
})

it('cuts a list title longer than a roster name allows', () => {
  const title = 'There are 14 Wolves inside you. 7 fight on death. The other 7 also fight on death.'
  const imported = importRosterFile(
    {
      file: `${title} (2000 Points)\n\nNecrons\nPantheon of Woe (2 Detachment Points)\nStrike Force (2,000 Points)\n\nExported with BattleBase, Data Version: v20260812`,
    },
    loaded,
  )

  expect(imported.name).toBe(title.slice(0, 80))
})

describe('BattleBase roster import', () => {
  it('identifies the imported text source', () => {
    const imported = importRosterFile(
      {
        file: `Blades (70 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.source).toBe('battlebase')
  })

  it('resolves each detachment in a combined purchase label', () => {
    const imported = importRosterFile(
      {
        file: `PoWSS 2K (2000 Points)

Necrons
Pantheon of Woe and Skyshroud Spearhead (3 Detachment Points)
Force Dispositions: Disruption, Reconnaissance
Strike Force (2,000 Points)

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.detachmentIds).toEqual(['pantheon', 'skyshroud'])
  })

  it('leaves a choice between exported dispositions to the player', () => {
    const imported = importRosterFile(
      {
        file: `PoWSS 2K (2000 Points)

Necrons
Pantheon of Woe and Skyshroud Spearhead (3 Detachment Points)
Force Dispositions: Disruption, Reconnaissance
Strike Force (2,000 Points)

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect('disposition' in imported ? imported.disposition : undefined).toBeNull()
  })

  it('does not report the dispositions a list offers as unmatched', () => {
    const imported = importRosterFile(
      {
        file: `PoWSS 2K (2000 Points)

Necrons
Pantheon of Woe and Skyshroud Spearhead (3 Detachment Points)
Force Dispositions: Disruption, Reconnaissance
Strike Force (2,000 Points)

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect('unknown' in imported ? imported.unknown : []).toEqual([])
  })

  it('recognises a model line by its datasheet stat-line name', () => {
    const imported = importRosterFile(
      {
        file: `List (100 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Assault Squad (100 Points)
    • 5x Assault Marine

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([])
  })

  it('takes the keyword a detachment grants before what it opens', () => {
    const imported = importRosterFile(
      {
        file: `Tank (435 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Baneblade (435 Points)
    • Pantheon of Woe Keywords: Character
    • Warlord
    • Enhancement: Titan Killer

Exported with App Version: v2.8.1 (149), Data Version: v995`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([])
  })

  it('says nothing about equipment it placed', () => {
    const imported = importRosterFile(
      {
        file: `Blades (70 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)
    • 3x Particle beamer

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([])
  })

  it('names the closest faction to one it cannot find', () => {
    const imported = importRosterFile(
      {
        file: `Blades (70 Points)

Necron
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Doom Blades (70 Points)

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unknown).toEqual([{ name: 'Necron', reason: 'no faction is called that; the closest is "Necrons"' }])
  })

  describe('an official-app export in another language', () => {
    const imported = importRosterFile(
      {
        file: `Cuchillas (70 puntos)

Necrones
Panteón de la Aflicción y Skyshroud Spearhead (3 puntos de destacamento)
Ocupar y mantener
Fuerza de Choque (2000 puntos)

OTRAS HOJAS DE DATOS

Tomb Blades (70 puntos)
  • 3 Tomb Blade

Doom Blades (70 puntos)
  • 3 Doom Blade

Exportada con la versión de la app: v2.4.0 (139), versión de los datos v925`,
      },
      loaded,
      undefined,
      null,
      new Map([
        ['Necrons', ['Nécrons', 'Necrones']],
        ['Pantheon of Woe', ['Panteón de la Aflicción']],
        ['Take and Hold', ['Ocupar y mantener']],
      ]),
    )

    it('reads the translated faction', () => {
      expect(imported.catalogueId).toBe('necrons')
    })

    it('reads each detachment across the translated "and"', () => {
      expect(imported.detachmentIds).toEqual(['pantheon', 'skyshroud'])
    })

    it('reads the translated force disposition', () => {
      expect('disposition' in imported && imported.disposition).toBe('take-and-hold')
    })
  })

  it('says a list was exported from app data older than the data the rules come from', () => {
    const imported = importRosterFile(
      {
        file: `Blades (70 Points)

Necrons
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)
  • 3x Tomb Blade

Exported with App Version: v2.6.0 (3), Data Version: v963`,
      },
      loaded,
      undefined,
      {
        factionNames: new Map(),
        factionKeys: new Map(),
        detachmentReferences: new Map(),
        detachmentDetails: new Map(),
        appDataBuild: 981,
      } as Partial<LoadedRules> as LoadedRules,
    )

    expect('olderData' in imported && imported.olderData).toEqual({ exported: 963, current: 981 })
  })

  it('names the removal for a book of a rules version, which the history records by the book alone', () => {
    const history = [
      {
        recordedAt: Date.UTC(2026, 8, 30),
        changes: {
          factions: [
            {
              catalogueId: 'necrons',
              faction: 'Necrons',
              changes: [{ kind: 'detachment-removed' as const, id: 'doom', name: 'Pantheon of Doom' }],
            },
          ],
          omitted: 0,
        },
      },
    ]
    expect(
      unmatchedDetachmentReason('Pantheon of Doom', 'mfm-1-6~necrons', importReachOf(loaded), NO_IMPORT_NAMES, removedNamesOf(history)),
    ).toBe('removed in the 30 Sept 2026 data update')
  })
})

describe('New Recruit text import', () => {
  const list = (units: string) => `List (500 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

${units}

Exported with New Recruit v36.49, Data Version: v2`

  it('reads the force disposition it writes on its own line', () => {
    const imported = importRosterFile(
      { file: list('CHARACTERS\n\nLokhust Lord (80 Points)').replace('Detachment Points)\n', 'Detachment Points)\nPurge the Foe\n') },
      loaded,
    )

    expect(imported).toMatchObject({ disposition: 'purge-the-foe', detachmentIds: ['pantheon'] })
  })

  it('recognises the carried upgrade after its one-per-army annotation', () => {
    const imported = importRosterFile(
      { file: list('CHARACTERS\n\nLokhust Lord (80 Points)\n• Enhancements: Furious Assault (one per army) (Upgrade)') },
      loaded,
    )

    expect(imported.unplaced).toEqual([])
  })

  it('reads a model named without its loadout', () => {
    const imported = importRosterFile(
      { file: list('OTHER DATASHEETS\n\nRecon Squad (80 Points)\n• 9x Recon Trooper\n◦ 9x Lasgun') },
      loaded,
    )

    expect(imported.unplaced).toEqual([])
  })
})

describe('Praetorium roster import', () => {
  const setup = 'Repeated (999 Points)\n\nNecrons\nNo detachment\nStrike Force (2,000 Points)\n\nOTHER DATASHEETS\n\n'
  const footer = '\nExported with Praetorium.gg vtest\nRuleset: necrons\n'

  it('does not replace a missing explicit target through a different same-named leader', () => {
    const text =
      setup +
      'Lokhust Lord (70 Points)\n\nLokhust Lord (70 Points)\n • Leading: Immortals\n • Attached to entry: 99\n\nImmortals (100 Points)\n • Leader: Lokhust Lord\n • Roster entry: 3\n' +
      footer
    expect(importRosterFile({ file: text }, loaded).units[1]?.attachedTo).toBeUndefined()
  })

  it.each([0, 1, 3])('accounts for all %i source entries including unmatched units', (count) => {
    const text = setup + Array.from({ length: count }, (_, at) => `Unknown ${at} (70 Points)\n`).join('\n') + footer
    const imported = importRosterFile({ file: text }, loaded)
    expect({ total: imported.sourceUnitCount, matched: imported.units.length, missing: imported.unknown.length }).toEqual({
      total: count,
      matched: 0,
      missing: count,
    })
  })

  it('refuses oversized entry sets before building or saving them', () => {
    const text = setup + 'Tomb Blades (70 Points)\n'.repeat(101) + footer
    expect(() => importRosterFile({ file: text }, loaded)).toThrow('at most 100 entries')
  })

  it('refuses oversized text before attempting format recognition', () => {
    expect(() => importRosterFile({ file: 'x'.repeat(200_001) }, loaded)).toThrow('200000')
  })

  it('does not guess a supported battle size for an explicitly unsupported size', () => {
    const text = (setup + footer).replace('Strike Force (2,000 Points)', 'Battle (2,500 Points)')
    expect(importRosterFile({ file: text }, loaded)).toMatchObject({ limit: null, unknown: [{ name: '2500 point battle size' }] })
  })

  it('reads a named battle size at its own points as no custom budget', () => {
    expect(importRosterFile({ file: setup + footer }, loaded)).toMatchObject({ limit: 2000, pointsBudget: null })
  })

  it('reads a named battle size beside other points as that size with a custom points budget', () => {
    const text = (setup + footer).replace('Strike Force (2,000 Points)', 'Strike Force (1,500 Points)')
    expect(importRosterFile({ file: text }, loaded)).toMatchObject({ limit: 2000, pointsBudget: 1500, unknown: [] })
  })

  it('reports a custom points budget below the minimum and keeps the named size', () => {
    const text = (setup + footer).replace('Strike Force (2,000 Points)', 'Strike Force (400 Points)')
    expect(importRosterFile({ file: text }, loaded)).toMatchObject({
      limit: 2000,
      pointsBudget: null,
      unknown: [
        { name: 'Strike Force at 400 points', reason: 'Choose between 500 and 10,000 points. It is imported at the standard 2000 points.' },
      ],
    })
  })

  it('round-trips a custom points budget through the readable export', () => {
    const exported = exportRosterFile(
      { catalogueId: 'necrons', detachmentIds: [], disposition: null, limit: 2000, pointsBudget: 1500, name: 'Budget force', units: [] },
      loaded,
      { points: 0, disposition: null, detachments: [], units: [] },
      [],
    )
    expect(importRosterFile({ file: exported.text }, loaded)).toMatchObject({ limit: 2000, pointsBudget: 1500 })
  })

  it('reads a stated single model as one entry of a larger squad', () => {
    const text = setup + 'Tomb Blades (70 Points)\n • Models: 1\n' + footer
    expect(importRosterFile({ file: text }, loaded).unplaced).toEqual([])
  })
})

describe("Praetorium's copy in the official app's layout", () => {
  const copy = (units: string) =>
    `Twin hulls (600 Points)\n\nNecrons\nNo detachment\nStrike Force (2,000 Points)\n\n${units}\nExported with Praetorium.gg vtest\n`

  it('counts a model once where its line lists a piece named as the model', () => {
    const team = (rail: string) =>
      importRosterFile(
        { file: copy(`OTHER DATASHEETS\n\nPathfinder Team (90 Points)\n  • 8x Pathfinders w/ pulse carbine\n${rail}`) },
        loaded,
      ).units
    const single = '  • 1x Pathfinders w/ rail rifle\n'
    expect(team(`${single}     ◦ 1x Pathfinders w/ rail rifle\n`)).toEqual(team(single))
  })
})

describe('NewRecruit roster import', () => {
  it('reports nothing for the model names an export lists beside its weapons', () => {
    const imported = importRosterFile(
      {
        file: `+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Xenos - Necrons
+ TOTAL ARMY POINTS: 80pts
++++++++++++++++++++++++++++++++++++++++++++++

5x Intercessor Squad (80 pts)
• 1x Intercessor Sergeant: Bolt rifle
• 4x Intercessor: 4 with Bolt rifle
  1 with Astartes grenade launcher

Created with newrecruit.eu v35.51`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([])
  })
})

describe('custom unit names in text', () => {
  const immortals = (key: number) => ({
    key,
    entryId: 'immortals',
    size: { models: 5 },
    name: 'Immortals',
    choices: [],
    points: 200,
    group: 'other' as const,
    attachment: null,
    enhancements: [],
    upgrades: [],
    wargear: [],
    toggles: [],
  })
  const exported = exportRosterFile(
    {
      catalogueId: 'necrons',
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      name: 'Named squads',
      units: [
        { entryId: 'immortals', nickname: 'Alpha', note: 'Private plan' },
        { entryId: 'immortals', nickname: 'Bravo' },
      ],
    },
    loaded,
    { points: 400, disposition: null, detachments: [], units: [immortals(0), immortals(1)] },
    [],
  )

  it('writes each custom name on its own line under its datasheet', () => {
    expect(exported.text).toContain(
      'Immortals (200 Points)\n  • Custom name: Alpha\n  • 5 models\n\nImmortals (200 Points)\n  • Custom name: Bravo\n  • 5 models\n',
    )
  })

  it('leaves unit notes out of readable text', () => {
    expect(exported.text).not.toContain('Private plan')
  })
})

describe('roster exchange import', () => {
  const exchange = {
    name: 'Exchanged army',
    catalogueId: 'necrons',
    detachmentIds: ['pantheon'],
    disposition: 'disruption',
    borrowedDetachmentId: null,
    limit: 2000,
    points: 135,
    waivedRules: [],
    optionalRules: [],
    picks: [
      { entryId: 'lord', attachedTo: 1 },
      { entryId: 'immortals', models: 5 },
      { entryId: 'tomb-blades', models: 3 },
    ],
  }

  it('carries a custom points budget beside the battle size', () => {
    expect(importRosterExchange({ ...exchange, pointsBudget: 1500 }, loaded, null, 'Xenos - Necrons')).toMatchObject({
      limit: exchange.limit,
      pointsBudget: 1500,
    })
  })

  it('keeps nicknames on the entries it imports', () => {
    const named = { ...exchange, picks: exchange.picks.map((pick, at) => ({ ...pick, nickname: `Unit ${at + 1}` })) }
    expect(importRosterExchange(named, loaded, null, 'Xenos - Necrons').units.map((unit) => unit.nickname)).toEqual([
      'Unit 1',
      'Unit 2',
      'Unit 3',
    ])
  })

  it('prices the imported entries under the selected rules', () => {
    expect(importRosterExchange(exchange, loaded, null, 'Xenos - Necrons').currentPoints).toBe(
      calculateRosterPrice({ ...exchange, units: exchange.picks }, loaded, null)?.points,
    )
  })

  it('names a detachment the rules version no longer offers and leaves it out', () => {
    const imported = importRosterExchange({ ...exchange, detachmentIds: ['pantheon', 'retired'] }, loaded, null, 'Xenos - Necrons')
    expect([imported.detachmentIds, imported.unknown]).toEqual([
      ['pantheon'],
      [{ name: 'Detachment retired', reason: 'this rules version no longer offers it' }],
    ])
  })
})

describe('ListForge, Warmind, WTC, and 40k.app roster import', () => {
  it('reads the official layout under a New Recruit WTC header as New Recruit', () => {
    const imported = importRosterFile(
      {
        file: `+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Xenos - Necrons
+ TOTAL ARMY POINTS: 70pts
+++++++++++++++++++++++++++++++++++++++++++++++

OTHER DATASHEETS

Immortals (70 pts)
• 5x Immortal
• 5x Tesla carbine

Created with newrecruit.eu v35.79`,
      },
      loaded,
    )

    expect(imported).toMatchObject({ format: 'newrecruit', source: 'newrecruit', sourceUnitCount: 1 })
  })
})

describe('the tool an imported text names', () => {
  it('reads a New Recruit Markdown export as New Recruit', () => {
    const file = `Xenos - Necrons - Lord - [70 pts]

# ++ Army Roster ++ [70 pts, 1 Detachment Points]
## Configuration
Battle Size: Strike Force (2000 Point limit)
Detachment [1 Detachment Points]: Pantheon of Woe [1 Detachment Points]

## Battleline [70 pts]
Immortals [70 pts]
• 5x Immortal: Tesla carbine`
    expect(importRosterFile({ file }, loaded)).toMatchObject({ format: 'newrecruit', source: 'newrecruit' })
  })

  it('names text no importer reads as unsupported and imports nothing from it', () => {
    expect(importRosterFile({ file: 'Shopping list\nmilk\neggs' }, loaded)).toEqual({
      name: 'Imported list',
      catalogueId: null,
      catalogueName: null,
      detachmentIds: [],
      units: [],
      // The import screen shows its unsupported-export help for an error that includes this reason.
      unknown: [{ name: 'the pasted text', reason: 'it is not a supported army-text export' }],
      unplaced: [],
      source: null,
      format: null,
      reportedPoints: null,
      currentPoints: null,
      sourceUnitCount: 0,
    })
  })
})

describe('readable roster export', () => {
  const data = {
    catalogueId: 'necrons',
    detachmentIds: ['pantheon', 'skyshroud'],
    disposition: 'disruption',
    limit: 2000,
    pointsBudget: 1500,
    name: 'Round trip',
    units: [
      { entryId: 'lord', choices: { enhancements: 'relic' }, attachedTo: 1 },
      { entryId: 'immortals', models: 6 },
      { entryId: 'tempestor', toggles: { 'scion-warlord': 1 } },
      { entryId: 'tomb-blades', models: 4 },
    ],
  }
  const priced = calculateRosterExportPrice(data, loaded, null)!
  const exported = exportRosterFile(data, loaded, { ...priced, disposition: priced.disposition ?? null }, ['Disruption'])
  it('provides only the readable text layout', () => {
    expect(Object.keys(exported).sort()).toEqual(['name', 'omittedSelectionCount', 'omittedUnitCount', 'text'])
  })
  const exportOf = (changed: Partial<Omit<typeof data, 'units'>> & { units?: RosterPick[] }) => {
    const input = { ...data, ...changed }
    const price = calculateRosterExportPrice(input, loaded, null)!
    return exportRosterFile(input, loaded, { ...price, disposition: price.disposition ?? null }, ['Disruption'])
  }
  it('counts a saved detachment the text leaves out', () => {
    expect(exportOf({ detachmentIds: ['pantheon', 'retired-detachment'] }).omittedSelectionCount).toBe(1)
  })
  it('exports under rules a download from an earlier release saved without the official app’s names', () => {
    const rules = { dispositions: new Map() } as Partial<LoadedRules> as LoadedRules
    const earlier = exportRosterFile(data, loaded, { ...priced, disposition: priced.disposition ?? null }, ['Disruption'], rules)
    expect(earlier.text).toBe(exported.text)
  })
})

describe('text import wargear', () => {
  it('says nothing of wargear it holds under another of its names', () => {
    const file =
      "Malys - Necrons - Pantheon of Woe (130 Points)\n\nEpic Hero:\nLady Malys (130 pts)\n• B: Executioner's Demiklaives, Lady's Blade, Razor Fan, Splinter Pistol and 1 Razorflail\n"
    expect(importRosterFile({ file }, loaded).unplaced).toEqual([])
  })

  it('takes an enhancement that a stated upgrade opens', () => {
    const file =
      'Tunnels - Necrons - Pantheon of Woe (155 Points)\n\nMonster:\nTrygon (155 pts)\n  • Trygon Character upgrade\n  • E: Trygon Prime\n'
    expect(importRosterFile({ file }, loaded).unplaced).toEqual([])
  })

  it('takes an upgrade a unit may hold more than once', () => {
    const file = 'Shrine - Necrons - Pantheon of Woe (90 Points)\n\nInfantry:\nIncubi (90 pts)\n  • Incubi Shrine Token\n  • 5x Incubi\n'
    expect(importRosterFile({ file }, loaded).unplaced).toEqual([])
  })

  it('fields every specialist of a squad that never changes size', () => {
    const file =
      'Scouts - Necrons - Pantheon of Woe (85 Points)\n\nInfantry:\nPathfinder Team (85 pts)\n  • 5x Pathfinders w/ pulse carbine\n  • 3x Pathfinders w/ rail rifle\n  • Pathfinders w/ pulse carbine and grenade launcher\n'
    expect(importRosterFile({ file }, loaded).unplaced).toEqual([])
  })
})

describe('import faction names', () => {
  it.each([
    ['Adeptus Astartes', 'Imperium - Space Marines'],
    ['Legiones Daemonica', 'Chaos - Chaos Daemons'],
    ['Heretic Astartes', 'Chaos - Chaos Space Marines'],
    ['Imperial Agents', 'Imperium - Agents of the Imperium'],
  ])('reads the faction keyword %s as %s', (keyword, catalogue) => {
    expect(matchesImportFaction(keyword, { bookNames: [catalogue] })).toBe(true)
  })

  it.each(['Chaos Daemons', 'Chaos - Chaos Daemons', 'Daemons du Chaos'])(
    'reads %s by the names of the VS Data faction the book plays',
    (stated) => {
      const translations = new Map([
        ['Legiones Daemonica', ['Chaos Daemons']],
        ['Chaos Daemons', ['Legiones Daemonica', 'Daemons du Chaos']],
      ])
      expect(
        matchesImportFaction(stated, { bookNames: ['Chaos - Daemons'], vsFaction: { name: 'Legiones Daemonica' } }, translations),
      ).toBe(true)
    },
  )
})

describe('names a list joins or splits differently from the catalogue', () => {
  const books: LoadedCatalogue = {
    ...loaded,
    revision: 'test-revision',
    factions: [
      { id: 'marines', name: 'Imperium - Space Marines', references: [] },
      { id: 'ultramarines', name: 'Imperium - Ultramarines', references: [] },
    ],
    detachments: new Map(),
  }
  const list = (stated: string, units: string) => ({
    file: `Joined (200 Points)

${stated}
Strike Force (2,000 Points)

OTHER DATASHEETS

${units}

Exported with BattleBase`,
  })

  it('reads each piece of a line joining wargear the datasheet knows by name', () => {
    const imported = importRosterFile(list('Ultramarines', 'Inquisitor (50 Points)\n  • 1x Combi-weapon and Mystic stave'), books)
    expect(imported.unplaced).toEqual([])
  })

  it('reads the model name the official app prints for a unit BSData names its model after', () => {
    const imported = importRosterFile(list('Ultramarines', 'Sentinel Guard Sodality (240 Points)\n  • 3x Custodian Guard'), books)
    expect(imported.unplaced).toEqual([])
  })
})

describe('a Warlord a list leaves unnamed', () => {
  const picks = (): { toggles: Record<string, number> }[] => [{ toggles: {} }, { toggles: { crown: 0 } }, { toggles: { crown: 0 } }]

  it('is left to the player when several units could be', () => {
    const units = picks()
    assumeWarlord(units)
    expect(units.map((unit) => unit.toggles)).toEqual([{}, { crown: 0 }, { crown: 0 }])
  })

  it('is the first that could be when every choice leaves the list alike', () => {
    const units = picks()
    assumeWarlord(units, () => 0)
    expect(units.map((unit) => unit.toggles)).toEqual([{}, { crown: 1 }, { crown: 0 }])
  })

  it('is the one leaving the list fewest errors, as a datasheet that must be Warlord', () => {
    const units = picks()
    assumeWarlord(units, () => (units[2]!.toggles['crown'] ? 0 : 1))
    expect(units.map((unit) => unit.toggles)).toEqual([{}, { crown: 0 }, { crown: 1 }])
  })
})

describe('groupHostCandidates', () => {
  const canJoin: Record<string, string[]> = {
    ogryns: ['command'],
    command: ['shocks'],
    servitors: ['techmarine', 'tacticals'],
    techmarine: ['tacticals'],
  }
  const joins = (member: string, host: string) => (canJoin[member] ?? []).includes(host)

  it('joins each unit to the one other unit it can join', () => {
    expect(Object.fromEntries(groupHostCandidates(['command', 'shocks', 'ogryns'], joins))).toEqual({
      ogryns: ['command'],
      command: ['shocks'],
    })
  })

  it('joins a unit that can join several to the one nothing else takes it to', () => {
    expect(groupHostCandidates(['techmarine', 'tacticals', 'servitors'], joins).get('servitors')).toEqual(['tacticals'])
  })

  it("joins a unit that can join none to the group's one bodyguard", () => {
    expect(
      groupHostCandidates(['captain', 'intercessors', 'lieutenant'], (member, host) => member === 'captain' && host === 'intercessors').get(
        'lieutenant',
      ),
    ).toEqual(['intercessors'])
  })

  it('is held on the model a VS pick names', () => {
    const units = [{ toggles: { crown: 0 }, vs: { models: {}, options: {} } }]
    assumeWarlord(units, undefined, () => 'captain')
    expect(units[0]!.vs).toEqual({ models: {}, options: {}, warlord: 'captain' })
  })

  it('crowns a VS pick read without a catalogue tree on the model its Character is', () => {
    const units: { toggles?: Record<string, number>; vs: VsPick }[] = [
      { vs: { models: {}, options: {} } },
      { vs: { models: {}, options: {} } },
    ]
    assumeWarlord(units, undefined, (pick) => (pick === units[1] ? 'captain' : undefined))
    expect(units.map((unit) => unit.vs.warlord)).toEqual([undefined, 'captain'])
  })
})

// Lists a player typed by hand under the official app's section headings, in French or English, as shared in a message.
describe('a hand-typed sectioned list', () => {
  const translations = new Map([
    ['Tempestor Prime', ['Primo-Tempestor']],
    ['Lokhust Lord', ['Seigneur Lokhust']],
    ['Tomb Blades', ['Lames sépulcrales']],
    ['Particle beamer', ['Multi-rayonneur']],
  ])
  const frenchSetup = `DÉTACHEMENT
Pantheon of Woe
Force de frappe – Take and Hold`
  const frenchUnits = `PERSONNAGES
- Primo-Tempestor (Seigneur de guerre) – 100 pts
  - Accompagné de ses 2 gardes
- Seigneur Lokhust – 80 pts
  - Amélioration : Demanding Leader – 10 pts

BATTLELINE
- Intercessor Squad (10) – 160 pts

AUTRES UNITÉS
- Lames sépulcrales (5) – 125 pts
  - 4 multi-rayonneurs
  - Proxy : Berserkers`
  const importFrench = (file: string) => importRosterFile({ file }, loaded, undefined, null, translations)

  describe('in French, with no faction heading', () => {
    const imported = importFrench(`${frenchSetup}\n\n${frenchUnits}`)

    it('reads it as a plain list', () => {
      expect<string | null>(imported.format).toBe('plain-list')
    })
  })

  describe('in English, with no points on its units', () => {
    const imported = importRosterFile(
      {
        file: `Necrons
Pantheon of Woe
Strike Force – 2000 Points

CHARACTERS
Tempestor Prime (Warlord)
Lokhust Lord

BATTLELINE
Intercessor Squad (10)

OTHER DATASHEETS
Tomb Blades (5) – 4 Particle beamers`,
      },
      loaded,
    )

    it('reads the faction, detachment and battle size', () => {
      expect(imported).toMatchObject({ catalogueId: 'necrons', detachmentIds: ['pantheon'], limit: 2000 })
    })
  })
})

describe("Praetorium's list text", () => {
  const native = (units: string, header = 'No detachment') =>
    `Native (200 Points)\n\nNecrons\n${header}\nStrike Force (2,000 Points)\n\nOTHER DATASHEETS\n\n${units}\n\nExported with Praetorium.gg vtest\n`

  it('leaves out a borrowed Force Disposition the battle size does not allow, and says why', () => {
    const imported = importRosterFile(
      {
        file: native(
          'Immortals (100 Points)\n  • 5 models',
          'Pantheon of Woe\nForce Disposition: Reconnaissance\nBorrowed detachment: Skyshroud Spearhead',
        ),
      },
      loaded,
    )
    expect(imported).toMatchObject({ detachmentIds: ['pantheon'], borrowedDetachmentId: undefined, optionalRules: undefined })
    expect(imported.unknown).toContainEqual({
      name: 'Force Disposition borrowed from Skyshroud Spearhead',
      reason: 'Only a King of the Colosseum roster may borrow another detachment’s Force Disposition.',
    })
  })

  it('writes and reads back a borrowed detachment while the list keeps its own Force Disposition', () => {
    const detachment = (name: string) => ({ faction: 'necrons', name, dp: 1, enhancements: [], enhancementIds: {} })
    const kotc: LoadedCatalogue = {
      ...loaded,
      vsPoints: {
        books: {},
        factions: {},
        units: {},
        detachments: { pantheon: detachment('Pantheon of Woe'), skyshroud: detachment('Skyshroud Spearhead') },
      },
    }
    const data = {
      catalogueId: 'necrons',
      detachmentIds: ['pantheon'],
      disposition: 'disruption',
      optionalRules: ['kotc-borrowed-disposition' as const],
      borrowedDetachmentId: 'skyshroud',
      limit: 600,
      name: 'Borrowing',
      units: [{ entryId: 'immortals', models: 5 }],
    }
    const { text } = pricedRosterExport(data, kotc, null)!.file
    expect(text).toContain('\nForce Disposition: disruption\nBorrowed detachment: Skyshroud Spearhead\n')
    expect(importRosterFile({ file: text }, kotc)).toMatchObject({
      disposition: 'disruption',
      borrowedDetachmentId: 'skyshroud',
      optionalRules: ['kotc-borrowed-disposition'],
    })
  })
})

describe('a sealed list copied as readable text', () => {
  type SealedList = {
    catalogueId: string
    detachmentIds: string[]
    disposition: string | null
    optionalRules?: 'kotc-borrowed-disposition'[]
    borrowedDetachmentId?: string
    limit: number
    name: string
    units: RosterPick[]
  }
  /** A list sealed as an event seals one (`frozenRoster`): priced as an export, frozen, and read back through the stored command's schema. */
  const sealedFrom = (list: SealedList, shelf: LoadedCatalogue) => {
    const saved = { ...list, id: 'list', picks: list.units, waivedRules: [] }
    const price = calculateRosterExportPrice(saved, shelf, null)!
    return parseRosterSnapshot(JSON.stringify(rosterSnapshot(saved, price, [], sealedTextFacts(saved, price, shelf))))
  }
  // The reference data names no Force Disposition, so the copy names each by its ID, as an export without rules does.
  const copyOf = (roster: Roster, army: string) => sealedRosterText(roster, army, () => undefined, 'test')

  it('keeps the Detachment a valid borrow takes its Force Disposition from', () => {
    const detachment = (name: string) => ({ faction: 'necrons', name, dp: 1, enhancements: [], enhancementIds: {} })
    const kotc: LoadedCatalogue = {
      ...loaded,
      vsPoints: {
        books: {},
        factions: {},
        units: {},
        detachments: { pantheon: detachment('Pantheon of Woe'), skyshroud: detachment('Skyshroud Spearhead') },
      },
    }
    const sealed = sealedFrom(
      {
        catalogueId: 'necrons',
        detachmentIds: ['pantheon'],
        disposition: 'disruption',
        optionalRules: ['kotc-borrowed-disposition'],
        borrowedDetachmentId: 'skyshroud',
        limit: 600,
        name: 'Borrowing',
        units: [{ entryId: 'immortals', models: 5 }],
      },
      kotc,
    )
    expect(sealed.built?.borrowedDetachment).toBe('Skyshroud Spearhead')
    expect(importRosterFile({ file: copyOf(sealed, 'Necrons') }, kotc)).toMatchObject({
      disposition: 'disruption',
      borrowedDetachmentId: 'skyshroud',
      optionalRules: ['kotc-borrowed-disposition'],
    })
  })
})
