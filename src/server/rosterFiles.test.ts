import { frozenPickKey } from '../core/frozenPicks'
import type { RosterPick, VsPick } from '../core/roster'
import { removedNamesOf, unmatchedDetachmentReason, unplacedChoiceReason } from '../shared/importMismatch'
import { Window } from 'happy-dom'
import { describe, expect, it } from 'vitest'
import { structuredRosterFile } from '../core/structuredRosterFile'
import {
  exportRosterFile,
  importRosterExchange,
  importParsedRoster,
  importRosterFile,
  importRosterCatalogueId,
  type ImportFallbackListener,
  matchesImportFaction,
  assumeWarlord,
  groupHosts,
  importReachOf,
  pricedRosterExport,
  withAlliedBooks,
  sealedTextFacts,
} from '../shared/rosterFiles'
import type { Roster } from '../core/battle'
import { parseRosterSnapshot } from '../core/commands'
import { rosterSnapshot } from '../core/rosterSnapshot'
import { sealedRosterText } from '../core/sealedEventRosterBundle'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { ImportFallback, ImportVsMaps } from '../shared/importedVsPicks'
import type { LoadedRules } from '../shared/rules'
import { importNamesOf, NO_IMPORT_NAMES, type ImportNames } from '../shared/importNames'
import { calculateRosterExportPrice, calculateRosterPrice, RETIRED_DATASHEET_NAME } from '../shared/pricing'
import { shelfOf, points as costOf } from './catalogue.fixtures'
import { vsCurrentOf } from '../shared/vsCurrent'
import { vsRosterData } from '../shared/vsDataLegality'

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

/** The catalogue with VS Data's Enhancements of its Detachments, by the catalogue options standing for them. */
const withVsEnhancements: LoadedCatalogue = {
  ...loaded,
  vsRoster: {
    construction: {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      definitions: {
        enhancement: {
          'necrons.skyshroud-spearhead.veil-of-darkness': { name: 'Veil of Darkness', data: {} },
          'necrons.pantheon-of-woe.demanding-leadership': { name: 'Demanding Leadership', data: {} },
        },
      },
      unavailable: [],
      points: [],
    },
    books: {},
    detachments: { skyshroud: 'necrons.skyshroud-spearhead', pantheon: 'necrons.pantheon-of-woe' },
    units: {},
    enhancements: {
      'necrons.skyshroud-spearhead/veil': 'necrons.skyshroud-spearhead.veil-of-darkness',
      'necrons.pantheon-of-woe/relic': 'necrons.pantheon-of-woe.demanding-leadership',
    },
    attachments: {},
    attachmentHosts: [],
  },
}

/** A squad whose heavy weapon names its carrier, as the Terminator Squad's cyclone missile launcher does. */
const terminators: LoadedCatalogue = {
  ...loaded,
  revision: 'test-revision',
  factions: [{ id: 'terminators', name: 'Imperium - Adeptus Astartes - Space Marines', references: [] }],
  detachments: new Map(),
}

describe('a specialist the text names only by its weapon', () => {
  const list = (unit: string) => `Cyclone check (200 Points)

Space Marines
Strike Force (2,000 Points)

OTHER DATASHEETS

${unit}

Exported with New Recruit v36.49, Data Version: v2`

  it('arms the model that carries it', () => {
    const imported = importRosterFile(
      {
        file: list(`Terminator Squad (200 Points)
  • 1x Terminator Sergeant
     ◦ 1x Power weapon
     ◦ 1x Storm bolter
  • 4x Terminator
     ◦ 1x Cyclone missile launcher
     ◦ 3x Power fist
     ◦ 1x Power fist
     ◦ 4x Storm bolter`),
      },
      terminators,
    )

    expect(imported.currentPoints).toBe(200)
  })

  it('reports a weapon no model is left to carry', () => {
    const imported = importRosterFile(
      {
        file: list(`Terminator Squad (200 Points)
  • 1x Terminator Sergeant
  • 4x Terminator
     ◦ 1x Heavy flamer
     ◦ 1x Cyclone missile launcher`),
      },
      terminators,
    )

    expect(imported.unplaced).toEqual([
      {
        unit: 'Terminator Squad',
        choices: [{ name: 'Heavy flamer', reason: 'no model in the imported unit carries it' }],
      },
    ])
  })
})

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

  describe('a list whose setup was cut down to its detachment', () => {
    const imported = importRosterFile(
      { file: `Pantheon of Woe\nOTHER DATASHEETS\n\nTomb Blades (70 pts)\n• 3x Twin gauss blaster\n` },
      loaded,
    )

    it('reads the detachment', () => {
      expect(imported.detachmentIds).toEqual(['pantheon'])
    })

    it('does not report the detachment as unread', () => {
      expect(imported.unknown).toEqual([])
    })
  })

  it('replaces default repeated wargear with the exported choice', () => {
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

    expect(imported.units[0]?.spreads?.['model/weapon']).toEqual({ blaster: 0, beamer: 3 })
  })

  it('matches an enhancement after its export label', () => {
    const imported = importRosterFile(
      {
        file: `Lord (80 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Lokhust Lord (80 Points)
    • Enhancement: Demanding Leader

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.units[0]?.choices?.enhancements).toBe('relic')
  })

  it('places equipment nested under a model line', () => {
    const imported = importRosterFile(
      {
        file: `List (100 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)
    • 3x Tomb Blade
        ◦ 3x Particle beamer

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.units[0]?.spreads?.['model/weapon']).toEqual({ blaster: 0, beamer: 3 })
  })

  it('matches an enhancement the official app spells otherwise, through its VS Data ID', () => {
    const imported = importRosterFile(
      {
        file: `Lord (80 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Lokhust Lord (80 Points)
    • Enhancement: Demanding Leadership

Exported with BattleBase, Data Version: v20260812`,
      },
      withVsEnhancements,
    )

    expect(imported.units[0]?.choices?.enhancements).toBe('relic')
  })

  it('matches an enhancement after a plural export label', () => {
    const imported = importRosterFile(
      {
        file: `List (100 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Lokhust Lord (80 Points)
    • Enhancements: Demanding Leader

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.units[0]?.choices?.enhancements).toBe('relic')
  })

  it('sizes a squad from the models its lines state', () => {
    const imported = importRosterFile(
      {
        file: `List (100 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

BATTLELINE

Intercessor Squad (160 Points)
    • 1x Intercessor Sergeant
    • 9x Intercessor

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.units[0]?.models).toBe(10)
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

  it('names equipment the datasheet cannot place instead of defaulting silently', () => {
    const imported = importRosterFile(
      {
        file: `Blades (70 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)
    • 3x Photon lance

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([
      { unit: 'Tomb Blades', choices: [{ name: 'Photon lance', reason: 'nothing in the Necrons catalogue is called that' }] },
    ])
  })

  it('names an enhancement the faction does not offer', () => {
    const imported = importRosterFile(
      {
        file: `Lord (80 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Lokhust Lord (80 Points)
    • Enhancement: Withering Presence

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([
      { unit: 'Lokhust Lord', choices: [{ name: 'Withering Presence', reason: 'nothing in the Necrons catalogue is called that' }] },
    ])
  })

  it('names a Warlord the datasheet cannot be', () => {
    const imported = importRosterFile(
      {
        file: `Lord (80 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Lokhust Lord (80 Points)
    • Warlord

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([
      { unit: 'Lokhust Lord', choices: [{ name: 'Warlord', reason: 'this datasheet has no Warlord option' }] },
    ])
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

  it('names an attachment whose target is not in the list', () => {
    const imported = importRosterFile(
      {
        file: `Lord (80 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Lokhust Lord (80 Points)
    • Leading: Immortals

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([
      { unit: 'Lokhust Lord', choices: [{ name: 'Leading Immortals', reason: 'this list has no Immortals' }] },
    ])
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

  it('names the detachment an enhancement belongs to', () => {
    const imported = importRosterFile(
      {
        file: `Lord (80 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Lokhust Lord (80 Points)
    • Enhancement: Veil of Darkness

Exported with BattleBase, Data Version: v20260812`,
      },
      withVsEnhancements,
    )

    expect(imported.unplaced).toEqual([
      { unit: 'Lokhust Lord', choices: [{ name: 'Veil of Darkness', reason: 'an enhancement of the Skyshroud Spearhead detachment' }] },
    ])
  })

  it('takes the detachment of an enhancement in a list that names none', () => {
    const imported = importRosterFile(
      {
        file: `CHARACTERS

Lokhust Lord (80 Points)
  • Enhancements: Veil of Darkness

Exported with New Recruit v38.18, Data Version: v17`,
      },
      withVsEnhancements,
    )

    expect(imported.detachmentIds).toEqual(['skyshroud'])
  })

  it('takes the detachment of an enhancement a list spells as BSData does where the official app spells it otherwise', () => {
    const imported = importRosterFile(
      {
        file: `CHARACTERS

Lokhust Lord (80 Points)
  • Enhancements: Demanding Leader

Exported with New Recruit v38.18, Data Version: v17`,
      },
      withVsEnhancements,
    )

    expect(imported.detachmentIds).toEqual(['pantheon'])
  })

  it('separates an enhancement of the chosen detachment from one of another', () => {
    const imported = importRosterFile(
      {
        file: `Blades (70 Points)

Necrons
Skyshroud Spearhead (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)
    • Enhancement: Veil of Darkness

Exported with BattleBase, Data Version: v20260812`,
      },
      withVsEnhancements,
    )

    expect(imported.unplaced).toEqual([
      { unit: 'Tomb Blades', choices: [{ name: 'Veil of Darkness', reason: 'this datasheet cannot take that enhancement' }] },
    ])
  })

  it('separates wargear the faction has from wargear it does not', () => {
    const imported = importRosterFile(
      {
        file: `Blades (70 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)
    • 3x Tesla carbine

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([
      { unit: 'Tomb Blades', choices: [{ name: 'Tesla carbine', reason: 'this datasheet does not offer it' }] },
    ])
  })

  it('knows wargear the faction has by the name BSData gave it, frozen, over the catalogue’s', () => {
    const names = { ...NO_IMPORT_NAMES, entryNames: new Map([['hull-lascannon', ['Hull lascannon']]]) }

    expect(unplacedChoiceReason('Hull lascannon', { reach: importReachOf(loaded), catalogueId: 'necrons', detachmentIds: [], names })).toBe(
      'this datasheet does not offer it',
    )
  })

  it('names the faction a datasheet belongs to instead', () => {
    const imported = importRosterFile(
      {
        file: `Allies (100 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Terminator Squad (100 Points)

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unknown).toEqual([{ name: 'Terminator Squad', reason: 'a Space Marines datasheet, not Necrons' }])
  })

  it('names the closest datasheet to one it cannot find', () => {
    const imported = importRosterFile(
      {
        file: `Blades (70 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blade Squad (70 Points)

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unknown).toEqual([
      { name: 'Tomb Blade Squad', reason: 'no Necrons datasheet is called that; the closest is "Tomb Blades"' },
    ])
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

  it('reads a translated datasheet and its translated wargear', () => {
    const imported = importRosterFile(
      {
        file: `Cuchillas (70 puntos)

Necrones
Pantheon of Woe (2 puntos de destacamento)
Fuerza de Choque (2000 puntos)

OTRAS HOJAS DE DATOS

Cuchillas sepulcrales (70 puntos)
  • 3 Tomb Blade
     ◦ 3 Haz de partículas

Exportada con la versión de la app: v2.4.0 (139), versión de los datos v925`,
      },
      loaded,
      undefined,
      null,
      new Map([
        ['Necrons', ['Necrones']],
        ['Tomb Blades', ['Cuchillas sepulcrales']],
        ['Particle beamer', ['Haz de partículas']],
      ]),
    )

    expect([imported.units.map((unit) => unit.entryId), imported.unknown, imported.unplaced]).toEqual([['tomb-blades'], [], []])
  })

  it('reads a datasheet and its wargear by the names the official app prints in the list’s language', () => {
    const importNames = importNamesOf(
      {
        factions: [],
        detachments: {},
        enhancements: [],
        dispositions: [],
        units: {
          'necrons.tomb-blades': { name: ['Tomb Blades', 'Cuchillas sepulcrales'], pieces: [['Particle Beamer', 'Haz de partículas']] },
        },
      },
      { 'unit:necrons.tomb-blades': ['bsdata.tomb-blades'] },
      { units: {}, detachments: {}, datasheetNames: new Map(), detachmentNames: new Map(), entryNames: new Map(), bookNames: new Map() },
    )
    const imported = importRosterFile(
      {
        file: `Cuchillas (70 puntos)

Necrons
Strike Force (2000 puntos)

OTRAS HOJAS DE DATOS

Cuchillas sepulcrales (70 puntos)
  • 3 Tomb Blade
     ◦ 3 Haz de partículas

Exportada con la versión de la app: v2.4.0 (139), versión de los datos v925`,
      },
      loaded,
      undefined,
      {
        factionNames: new Map(),
        factionKeys: new Map(),
        detachmentReferences: new Map(),
        detachmentDetails: new Map(),
        importNames,
      } as Partial<LoadedRules> as LoadedRules,
    )

    expect([imported.units.map((unit) => unit.entryId), imported.unknown, imported.unplaced]).toEqual([['tomb-blades'], [], []])
  })

  it('reads a list with names a download from an earlier release carries, which lack the frozen ones', () => {
    const imported = importRosterFile(
      {
        file: `Blades (70 Points)

Necrons
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)
  • 3x Tomb Blade

Exported with App Version: v2.4.0 (139), Data Version: v925`,
      },
      loaded,
      undefined,
      {
        factionNames: new Map(),
        factionKeys: new Map(),
        detachmentReferences: new Map(),
        detachmentDetails: new Map(),
        importNames: { datasheets: new Map(), pieces: new Map(), detachments: new Map() } as unknown as ImportNames,
      } as Partial<LoadedRules> as LoadedRules,
    )

    expect(imported.units.map((unit) => unit.entryId)).toEqual(['tomb-blades'])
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

  it('reads the faction from its datasheets where the official app translated its name', () => {
    const imported = importRosterFile(
      {
        file: `Cuchillas (140 puntos)

Necrones
Pantheon of Woe (2 puntos de destacamento)
Fuerza de Choque (2000 puntos)

OTRAS HOJAS DE DATOS

Tomb Blades (70 puntos)
  • 3 Tomb Blade

Tomb Blades (70 puntos)
  • 3 Tomb Blade

Exportada con la versión de la app: v2.4.0 (139), versión de los datos v925`,
      },
      loaded,
    )

    expect(imported.catalogueId).toBe('necrons')
  })

  it('names the closest detachment to one it cannot find', () => {
    const imported = importRosterFile(
      {
        file: `Blades (70 Points)

Necrons
Pantheon of Doom (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unknown).toEqual([
      { name: 'Pantheon of Doom', reason: 'no Necrons detachment is called that; the closest is "Pantheon of Woe"' },
    ])
  })

  it('names the data update that removed a detachment the list still takes', () => {
    const update = (recordedAt: number, kind: 'detachment-removed' | 'detachment-added') => ({
      recordedAt,
      changes: {
        factions: [{ catalogueId: 'necrons', faction: 'Necrons', changes: [{ kind, id: 'doom', name: 'Pantheon of Doom' }] }],
        omitted: 0,
      },
    })
    const file = `Blades (70 Points)

Necrons
Pantheon of Doom (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)

Exported with BattleBase, Data Version: v20260812`
    const reasons = (history: ReturnType<typeof update>[]) =>
      importRosterFile({ file }, loaded, undefined, null, undefined, removedNamesOf(history)).unknown.map((entry) => entry.reason)

    expect([
      reasons([update(Date.UTC(2026, 8, 30), 'detachment-removed')]),
      reasons([update(Date.UTC(2026, 8, 2), 'detachment-removed'), update(Date.UTC(2026, 8, 30), 'detachment-added')]),
    ]).toEqual([['removed in the 30 Sept 2026 data update'], ['no Necrons detachment is called that; the closest is "Pantheon of Woe"']])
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

  it('separates an attachment target this list holds from one it does not', () => {
    const imported = importRosterFile(
      {
        file: `Crowded (300 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Lokhust Lord (100 Points)
    • Leading: Immortals

Lokhust Lord (100 Points)
    • Leading: Immortals

OTHER DATASHEETS

Immortals (100 Points)
    • Leader: Lokhust Lord

Exported with BattleBase, Data Version: v20260812`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([
      { unit: 'Lokhust Lord (entry 2)', choices: [{ name: 'Leading Immortals', reason: 'every Immortals in this list is already led' }] },
    ])
  })

  it('pairs repeated attachments by occurrence', () => {
    const imported = importRosterFile(
      {
        file: `Repeated leaders (600 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Lokhust Lord (100 Points)
    • Leading: Immortals

Lokhust Lord (100 Points)
    • Leading: Immortals

Lokhust Lord (100 Points)
    • Leading: Immortals

OTHER DATASHEETS

Immortals (100 Points)
    • Leader: Lokhust Lord

Immortals (100 Points)
    • Leader: Lokhust Lord

Immortals (100 Points)
    • Leader: Lokhust Lord

Exported with BattleBase, Data Version: v20260826`,
      },
      loaded,
    )

    expect(imported.units.map((unit) => unit.attachedTo)).toEqual([3, 4, 5, undefined, undefined, undefined])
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

  it('takes a translated force disposition from its detachment', () => {
    const imported = importRosterFile(
      { file: list('CHARACTERS\n\nLokhust Lord (80 Points)').replace('Detachment Points)\n', 'Detachment Points)\nStörangriff\n') },
      loaded,
    )

    expect(imported).toMatchObject({ disposition: 'disruption', unknown: [] })
  })

  it('reports a force disposition its detachments cannot settle', () => {
    const imported = importRosterFile(
      {
        file: list('CHARACTERS\n\nLokhust Lord (80 Points)')
          .replace(
            'Pantheon of Woe (2 Detachment Points)',
            'Pantheon of Woe (2 Detachment Points)\nSkyshroud Spearhead (1 Detachment Point)',
          )
          .replace('Detachment Point)\n', 'Detachment Point)\nStörangriff\n'),
      },
      loaded,
    )

    expect(imported).toMatchObject({
      disposition: null,
      unknown: [{ name: 'Störangriff', reason: 'this force disposition is not recognised' }],
    })
  })

  it('attaches a leader listed with its bodyguard', () => {
    const imported = importRosterFile(
      {
        file: list(`ATTACHED UNITS

Attached unit 1

Lokhust Lord (80 Points)
• Attached as: Leader (Character)

Immortals (70 Points)
• Attached as: Bodyguard (Battleline)
• 5x Immortal`),
      },
      loaded,
    )

    expect(imported.units.map((unit) => unit.attachedTo)).toEqual([1, undefined])
  })

  it('matches an enhancement it marks as an upgrade', () => {
    const imported = importRosterFile(
      { file: list('CHARACTERS\n\nLokhust Lord (80 Points)\n• Enhancements: Demanding Leader (Upgrade)') },
      loaded,
    )

    expect(imported.units[0]?.choices?.enhancements).toBe('relic')
  })

  it('matches an enhancement the catalogue itself names as an upgrade', () => {
    const imported = importRosterFile(
      { file: list('CHARACTERS\n\nLokhust Lord (80 Points)\n• Enhancements: Furious Assault (Upgrade)') },
      loaded,
    )

    expect(imported.units[0]?.choices?.enhancements).toBe('assault')
  })

  it.each(['Demanding Leader (one per army)', 'Demanding Leader (one per army) (Upgrade)'])(
    'selects the enhancement labelled %s',
    (name) => {
      const imported = importRosterFile({ file: list(`CHARACTERS\n\nLokhust Lord (80 Points)\n• Enhancements: ${name}`) }, loaded)

      expect(imported.units[0]?.choices?.enhancements).toBe('relic')
    },
  )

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

  it('crowns a unit whose Warlord entry the catalogue renames', () => {
    const imported = importRosterFile(
      { file: list('CHARACTERS\n\nTempestor Prime (100 Points)\n• 1x Militarum Tempestus Warlord') },
      loaded,
    )

    expect(imported.units[0]?.toggles).toEqual({ 'scion-warlord': 1 })
  })

  it('reads a hull weapon apart from the sponsons that share a name with the other option', () => {
    const imported = importRosterFile(
      { file: list('OTHER DATASHEETS\n\nBattle Tank (150 Points)\n• 2x Heavy bolter\n• 1x Lascannon') },
      loaded,
    )

    expect(imported.units[0]?.choices?.hull).toBe('hull-lascannon')
  })
})

describe('Praetorium roster import', () => {
  const setup = 'Repeated (999 Points)\n\nNecrons\nNo detachment\nStrike Force (2,000 Points)\n\nOTHER DATASHEETS\n\n'
  const footer = '\nExported with Praetorium.gg vtest\nRuleset: necrons\n'

  it('reports each repeated partially matched entry separately', () => {
    const text = setup + 'Tomb Blades (70 Points)\n • 3x Photon lance\n\nTomb Blades (70 Points)\n • 3x Photon lance\n' + footer
    expect(importRosterFile({ file: text }, loaded).unplaced.map((row) => row.unit)).toEqual([
      'Tomb Blades (entry 1)',
      'Tomb Blades (entry 2)',
    ])
  })

  it('separates stated points from the authoritative price of the matched entries', () => {
    const text = setup + 'Tomb Blades (70 Points)\n • 3x Particle beamer\n' + footer
    expect(importRosterFile({ file: text }, loaded)).toMatchObject({ reportedPoints: 999, currentPoints: 70, sourceUnitCount: 1 })
  })

  it('does not fall back to a same-named unit when a stated attachment identity is missing', () => {
    const text =
      setup +
      'Lokhust Lord (70 Points)\n • Leading: Immortals\n • Attached to entry: 99\n\nImmortals (100 Points)\n • Roster entry: 2\n' +
      footer
    expect(importRosterFile({ file: text }, loaded).unplaced).toEqual([
      {
        unit: 'Lokhust Lord',
        choices: [{ name: 'Attached to entry 99', reason: 'the attachment does not identify exactly one other matched entry' }],
      },
    ])
  })

  it('preserves explicit model counts when there is no equipment to infer them from', () => {
    const text = setup + 'Tomb Blades (70 Points)\n • Models: 6\n' + footer
    expect(importRosterFile({ file: text }, loaded).units[0]?.models).toBe(6)
  })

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

  it('imports a list of exactly the largest entry set it accepts', () => {
    const text = setup + 'Tomb Blades (70 Points)\n'.repeat(100) + footer
    expect(importRosterFile({ file: text }, loaded).units).toHaveLength(100)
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

  it('reports an explicit zero model count instead of silently using the minimum squad size', () => {
    const text = setup + 'Tomb Blades (70 Points)\n • Models: 0\n' + footer
    expect(importRosterFile({ file: text }, loaded).unplaced).toEqual([
      { unit: 'Tomb Blades', choices: [{ name: '0 models', reason: 'this datasheet fields 3 to 6 models' }] },
    ])
  })

  it('round-trips exported attachments', () => {
    const exported = exportRosterFile(
      {
        catalogueId: 'necrons',
        detachmentIds: [],
        disposition: null,
        limit: 2000,
        name: 'Shared force',
        units: [{ entryId: 'lord', choices: { enhancements: 'relic' }, attachedTo: 1 }, { entryId: 'immortals' }],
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
            enhancements: ['Demanding Leader'],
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
            upgrades: [],
            wargear: [],
            toggles: [],
          },
        ],
      },
      [],
    )

    expect(importRosterFile({ file: exported.text }, loaded)).toMatchObject({
      source: 'praetorium',
      name: 'Shared force',
      catalogueId: 'necrons',
      // The Leader is written among the characters, above the unit it leads, and comes back still leading it.
      units: [{ entryId: 'lord', choices: { enhancements: 'relic' }, attachedTo: 1 }, { entryId: 'immortals' }],
      unknown: [],
    })
  })
})

describe("Praetorium's copy in the official app's layout", () => {
  const copy = (units: string) =>
    `Twin hulls (600 Points)\n\nNecrons\nNo detachment\nStrike Force (2,000 Points)\n\n${units}\nExported with Praetorium.gg vtest\n`

  it('joins and embarks the numbered one of same-named units, from either side of a join', () => {
    const imported = importRosterFile(
      {
        file: copy(
          [
            'CHARACTERS\n\nLokhust Lord (70 Points)\n  • Leading: Immortals (2)\n',
            'OTHER DATASHEETS\n\nImmortals (100 Points)\n  • Embarked in: Battle Tank (2)\n',
            'Immortals (100 Points)\n',
            'Lokhust Lord (70 Points)\n',
            'Immortals (100 Points)\n  • Leader: Lokhust Lord (2)\n',
            'Battle Tank (150 Points)\n',
            'Battle Tank (150 Points)\n',
          ].join('\n'),
        ),
      },
      loaded,
    )
    expect(imported).toMatchObject({ source: 'praetorium', unknown: [] })
    expect(imported.units.map((unit) => [unit.entryId, unit.attachedTo, unit.embarkedIn])).toEqual([
      ['lord', 2, undefined],
      ['immortals', undefined, 6],
      ['immortals', undefined, undefined],
      ['lord', 4, undefined],
      ['immortals', undefined, undefined],
      ['battle-tank', undefined, undefined],
      ['battle-tank', undefined, undefined],
    ])
  })

  it('counts a model once where its line lists a piece named as the model', () => {
    const team = (rail: string) =>
      importRosterFile(
        { file: copy(`OTHER DATASHEETS\n\nPathfinder Team (90 Points)\n  • 8x Pathfinders w/ pulse carbine\n${rail}`) },
        loaded,
      ).units
    const single = '  • 1x Pathfinders w/ rail rifle\n'
    expect(team(`${single}     ◦ 1x Pathfinders w/ rail rifle\n`)).toEqual(team(single))
  })

  it('reads its custom budget against the battle size', () => {
    const budgeted = copy('OTHER DATASHEETS\n\nImmortals (100 Points)\n').replace('(2,000 Points)', '(2,000 Points, budget 1,750)')
    expect(importRosterFile({ file: budgeted }, loaded)).toMatchObject({ limit: 2000, pointsBudget: 1750, unknown: [] })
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

  it('names a squad size the datasheet does not field', () => {
    const imported = importRosterFile(
      {
        file: `+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Xenos - Necrons
+ TOTAL ARMY POINTS: 70pts
++++++++++++++++++++++++++++++++++++++++++++++

8x Tomb Blades (70 pts)
• 8x Tomb Blade: 8 with Particle beamer

Created with newrecruit.eu v35.51`,
      },
      loaded,
    )

    expect(imported.unplaced).toEqual([
      { unit: 'Tomb Blades', choices: [{ name: '8 models', reason: 'this datasheet fields 3 to 6 models' }] },
    ])
  })

  it('resolves setup and grouped model choices', () => {
    const imported = importRosterFile(
      {
        file: `+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Xenos - Necrons
+ DETACHMENT: Pantheon\u00a0of\u00a0Woe, Skyshroud\u00a0Spearhead (Test Rule)
+ FORCE DISPOSITION: Purge the Foe
+ TOTAL ARMY POINTS: 70pts
++++++++++++++++++++++++++++++++++++++++++++++

3x Tomb Blades (70 pts)
• 1x Tomb Blade: Twin gauss blaster
• 2x Tomb Blade: 2 with Particle beamer

Created with newrecruit.eu v35.51`,
      },
      loaded,
    )

    expect(imported).toMatchObject({
      source: 'newrecruit',
      name: 'Necrons 70pts',
      catalogueId: 'necrons',
      detachmentIds: ['pantheon', 'skyshroud'],
      disposition: 'purge-the-foe',
      limit: 600,
      units: [{ models: 3, spreads: { 'model/weapon': { blaster: 1, beamer: 2 } } }],
      unknown: [],
    })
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

  it('reads back each repeated unit’s custom name', () => {
    expect(importRosterFile({ file: exported.text }, loaded).units.map((unit) => unit.nickname)).toEqual(['Alpha', 'Bravo'])
  })

  it("reads back a custom name written as an earlier export's Nickname line", () => {
    const older = [
      'Named squads (400 Points)',
      '',
      'Necrons',
      'No detachment',
      'Strike Force (2,000 Points)',
      '',
      'OTHER DATASHEETS',
      '',
      'Immortals (200 Points)',
      '    • Nickname: Alpha',
      '',
      'Immortals (200 Points)',
      '    • Nickname: Bravo',
      '',
      'Exported with Praetorium.gg vtest',
      'Ruleset: necrons',
      '',
    ].join('\n')
    expect(importRosterFile({ file: older }, loaded).units.map((unit) => unit.nickname)).toEqual(['Alpha', 'Bravo'])
  })

  it('writes each custom name on its own line under its datasheet', () => {
    expect(exported.text).toContain(
      'Immortals (200 Points)\n  • Custom name: Alpha\n  • 5 models\n\nImmortals (200 Points)\n  • Custom name: Bravo\n  • 5 models\n',
    )
  })

  it('reports nothing unread for the custom name lines', () => {
    const imported = importRosterFile({ file: exported.text }, loaded)
    expect([imported.unknown, imported.unplaced]).toEqual([[], []])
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

  it('keeps every resolved entry and its attachment', () => {
    expect(importRosterExchange(exchange, loaded, null, 'Xenos - Necrons')).toMatchObject({
      units: exchange.picks,
      unknown: [],
      unplaced: [],
      sourceUnitCount: 3,
      reportedPoints: 135,
    })
  })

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

  it('keeps an entry the rules version cannot build, with its attachment, and names it in the review to replace', () => {
    const picks = [{ entryId: 'lord', attachedTo: 1 }, { entryId: 'retired-unit' }, ...exchange.picks.slice(1)]
    const imported = importRosterExchange({ ...exchange, picks }, loaded, null, 'Xenos - Necrons')
    expect([imported.units, imported.unknown, imported.unplaced.map((entry) => entry.unit)]).toEqual([
      picks,
      [],
      [`${RETIRED_DATASHEET_NAME} (entry 2)`],
    ])
  })

  it('names an entry it keeps as last built, as one to reselect, by its kept name', () => {
    const retired = { entryId: 'retired-unit' }
    const frozen = {
      key: frozenPickKey(retired),
      rulesVersion: 'mfm-1-7',
      capturedAt: 1,
      name: 'Canoptek Tomb Crawlers',
      points: 50,
      models: 2,
      wargear: [],
      enhancements: [],
      upgrades: [],
      errors: [],
      combat: null,
    }
    const imported = importRosterExchange(
      { ...exchange, picks: [...exchange.picks, { ...retired, frozen }, { entryId: 'another-retired-unit' }] },
      loaded,
      null,
      'Xenos - Necrons',
    )
    expect(imported.unplaced.map((entry) => entry.unit)).toEqual([
      `Canoptek Tomb Crawlers (entry ${exchange.picks.length + 1})`,
      `A retired unit (entry ${exchange.picks.length + 2})`,
    ])
    // Both are kept to be replaced, so the review counts only the code's other entries as matched.
    expect(imported.units).toHaveLength(exchange.picks.length + 2)
    expect('toReplace' in imported && imported.toReplace).toBe(2)
  })

  it('drops an attachment to a position outside the list, and names it', () => {
    const picks = [{ entryId: 'lord', attachedTo: 9 }, ...exchange.picks.slice(1)]
    const imported = importRosterExchange({ ...exchange, picks }, loaded, null, 'Xenos - Necrons')
    expect([imported.units[0], imported.unplaced]).toEqual([
      { entryId: 'lord' },
      [{ unit: 'Lokhust Lord (entry 1)', choices: [{ name: 'Attached to entry 10', reason: 'that entry is not in the list' }] }],
    ])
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
  it.each([
    [
      'listforge',
      `Lord - Necrons - Disruption - Pantheon of Woe (150 Points)

Attached Units:
Lokhust Lord + Immortals (150 pts)
  Lokhust Lord (80 pts)
    • Warlord
    • E: Demanding Leader
  Immortals (70 pts)
    • 5x Immortal
      • 5x Tesla carbine
`,
    ],
    [
      'listforge-wtc',
      `+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
List Name: Lord
Factions Used: Necrons
Army Points: 150
Disposition: Disruption
Detachment(s): Pantheon of Woe
+++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++

ATTACHED UNITS:
Lokhust Lord + Immortals (150 pts)
  Lokhust Lord (80 pts)
    • Warlord
    • Enhancement: Demanding Leader
  Immortals (70 pts)
    • 5x Immortal
      • 5x Tesla carbine
`,
    ],
    [
      'warmind',
      `Lord
──────────────────────────────
Faction: Necrons
Detachment: Pantheon of Woe
Battle Size: Strike Force (2000 pts)
Total: 150 / 2000 pts · 2/3 DP · ✓ Legal
Disposition: Disruption

BATTLELINE
Lokhust Lord (80 pts) · Warlord
   · Enhancement: Demanding Leader (+10 pts)
   └ Leads: Immortals ×5 (70 pts)
      · 5× Tesla carbine

──────────────────────────────
150 / 2000 pts · 2 units · Strike Force
Built with Warmind · https://warmind.online`,
    ],
    [
      'warscribe',
      `Lord (150 Points)

+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Necrons
+ DETACHMENT: Pantheon of Woe
+ FORCE DISPOSITION: Disruption
+ BATTLE SIZE: Strike Force
+ TOTAL ARMY POINTS: 150pts
+ NUMBER OF UNITS: 2
+++++++++++++++++++++++++++++++++++++++++++++++

Char1: 1x Lokhust Lord (80 pts): Staff of light, Warlord
Leading: Immortals

5x Immortals (70 pts): 5x Tesla carbine, 5x Close combat weapon

Data: v995
Created with Warscribe
40k.warscribe.app`,
    ],
    [
      'ironbuilt',
      `+==========================================
Lord — Necrons
Pantheon of Woe (1DP)
Force Disposition: Disruption
150 / 2000 pts · 2 units
+==========================================

── ATTACHED CHARACTERS ─────────
----Attached Unit A [150 pts]---------------------
Lokhust Lord [WARLORD] [80 pts]
Enhancement: Demanding Leader (+10)
↳ Attached to:

Immortals [70 pts]
5x Immortal
Weapons: Tesla carbine x5

Total: 150 pts`,
    ],
    [
      'wtc',
      `+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Xenos - Necrons
+ DETACHMENT: Pantheon of Woe
+ FORCE DISPOSITION: Disruption
+ TOTAL ARMY POINTS: 150pts
+ WARLORD: Char1: Lokhust Lord
+++++++++++++++++++++++++++++++++++++++++++++++

Attached Unit 1

Lokhust Lord (80 pts)
• Attached as: Leader (Character)
• Warlord
• Demanding Leader (+10 pts)

Immortals (70 pts)
• Attached as: Bodyguard
• 5x Immortal
• 5x Tesla carbine`,
    ],
    [
      '40k-app',
      `Lord
Necrons · Pantheon of Woe
Mission: Disruption
150/2000 pts

CHARACTERS [80 pts]
Lokhust Lord [80 pts] - Warlord
Attached to Immortals
Enhancement: Demanding Leader (+10 pts)

BATTLELINE [70 pts]
Immortals [70 pts] (5 models)
Led by Lokhust Lord
5× Tesla carbine`,
    ],
  ])('imports %s text with its attachment, enhancement, and reported points', (format, file) => {
    const imported = importRosterFile({ file }, loaded)

    expect(imported).toMatchObject({
      catalogueId: 'necrons',
      detachmentIds: ['pantheon'],
      disposition: 'disruption',
      format,
      source: 'roster-file',
      reportedPoints: 150,
      unknown: [],
      sourceUnitCount: 2,
    })
    expect(imported.units.map((unit) => unit.entryId)).toEqual(['lord', 'immortals'])
    expect(imported.units[0]?.attachedTo).toBe(1)
  })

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
  it('names a unit the data makes Warlord though its pick saves no crown', () => {
    expect(exportOf({ units: [{ entryId: 'phaeron' }] }).text).toMatch(/\nPhaeron \(\d+ Points\)\n  • Warlord\n/)
  })
  it('writes a unit embarked in its transport and reads it back into it', () => {
    const embarked = exportOf({ units: [{ entryId: 'battle-tank' }, { entryId: 'immortals', models: 5, embarkedIn: 0 }] })
    expect(embarked.text).toMatch(/\nImmortals \(\d+ Points\)\n  • Embarked in: Battle Tank\n/)
    expect(importRosterFile({ file: embarked.text }, loaded).units).toMatchObject([
      { entryId: 'battle-tank' },
      { entryId: 'immortals', embarkedIn: 0 },
    ])
  })
  it('counts a saved detachment the text leaves out', () => {
    expect(exportOf({ detachmentIds: ['pantheon', 'retired-detachment'] }).omittedSelectionCount).toBe(1)
  })
  it('counts a saved option the text leaves out', () => {
    expect(exportOf({ units: [{ entryId: 'immortals', models: 6, choices: { retired: 'option' } }] }).omittedSelectionCount).toBe(1)
  })
  it('counts an entry the rules version cannot price as a left-out unit, not a left-out option', () => {
    expect(exportOf({ units: [...data.units, { entryId: 'retired-unit' }] })).toMatchObject({
      omittedUnitCount: 1,
      omittedSelectionCount: 0,
    })
  })
  it('writes a well-formed roster file for Tabletop Simulator with a selection for each unit', () => {
    const file = exportRosterFile({ ...data, format: 'ros' }, loaded, { ...priced, disposition: priced.disposition ?? null }, [
      'Disruption',
    ])
    const roster = new new Window().DOMParser().parseFromString(file.text, 'application/xml')
    expect({
      format: structuredRosterFile(file.text),
      error: roster.querySelector('parsererror')?.textContent ?? null,
      units: [...roster.querySelectorAll('roster > forces > force > selections > selection')].map((unit) => unit.getAttribute('entryId')),
      leftOutOfFile: file.leftOutOfFile,
    }).toEqual({ format: 'ros', error: null, units: data.units.map((unit) => unit.entryId), leftOutOfFile: [] })
  })
  it('exports under rules a download from an earlier release saved without the official app’s names', () => {
    const rules = { dispositions: new Map() } as Partial<LoadedRules> as LoadedRules
    const earlier = exportRosterFile(data, loaded, { ...priced, disposition: priced.disposition ?? null }, ['Disruption'], rules)
    expect(earlier.text).toBe(exported.text)
  })
  const { source: _source, format: _format, ...readable } = importRosterFile({ file: exported.text }, loaded)
  it('round-trips every supported field', () => {
    expect(readable).toMatchObject({
      detachmentIds: ['pantheon', 'skyshroud'],
      disposition: 'disruption',
      limit: 2000,
      pointsBudget: 1500,
      unknown: [],
      unplaced: [],
      units: [
        { entryId: 'lord', models: 1, choices: { enhancements: 'relic' }, attachedTo: 1 },
        { entryId: 'immortals', models: 6 },
        { entryId: 'tempestor', toggles: { 'scion-warlord': 1 } },
        { entryId: 'tomb-blades', models: 4, spreads: { 'model/weapon': { blaster: 4, beamer: 0 } } },
      ],
    })
  })
})

describe('a readable export of an Enhancement VS Data names', () => {
  // The frozen maps file the catalogue's Demanding Leader under VS Data's Demanding Leadership in Pantheon of Woe.
  const filed: LoadedCatalogue = {
    ...withVsEnhancements,
    vsPoints: {
      books: {},
      factions: {},
      units: {},
      detachments: {
        pantheon: {
          faction: 'necrons',
          name: 'Pantheon of Woe',
          dp: null,
          enhancements: [],
          enhancementIds: { relic: 'necrons.pantheon-of-woe.demanding-leadership' },
        },
      },
    },
  }

  it('prints the chosen Enhancement by the name VS Data gives it', () => {
    const data = {
      catalogueId: 'necrons',
      detachmentIds: ['pantheon'],
      disposition: null,
      limit: 2000,
      name: 'Official names',
      units: [{ entryId: 'lord', choices: { enhancements: 'relic' } }],
    }
    const priced = calculateRosterExportPrice(data, filed, null)!
    const { text } = exportRosterFile(data, filed, { ...priced, disposition: priced.disposition ?? null }, [])
    const named = text.split('\n').filter((line) => line.includes('Enhancement:'))
    expect(named).toHaveLength(1)
    expect(named[0]).toBe('  • Enhancement: Demanding Leadership')
  })
})

describe('a Tabletop Simulator export names the record of each description', () => {
  const filed: LoadedCatalogue = { ...loaded, revision: 'test-revision' }
  const fileOf = (units: RosterPick[]) => {
    const data = {
      catalogueId: 'necrons',
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      name: 'Records',
      format: 'ros' as const,
      units,
    }
    const priced = calculateRosterPrice(data, filed, null)!
    const file = exportRosterFile(data, filed, { ...priced, disposition: priced.disposition ?? null }, [])
    const roster = new new Window().DOMParser().parseFromString(file.text, 'application/xml')
    // Every description in the file, in its order, as the browser finds the ones it swaps for summaries.
    const described = [...roster.querySelectorAll('force > selections > selection')].flatMap((unit) =>
      [
        ...unit.querySelectorAll(
          'profile[typeName="Abilities"] > characteristics > characteristic[name="Description"], rule > description',
        ),
      ].map((description) => ({ owner: unit.getAttribute('entryId'), id: description.closest('profile, rule')?.getAttribute('id') })),
    )
    return { described, records: file.descriptions?.map(({ catalogueId, owner, id }) => ({ catalogueId, owner, id })) }
  }

  it('names each unit as the owner of the profile ID it repeats, in the order the file writes them', () => {
    const { described, records } = fileOf([{ entryId: 'alpha' }, { entryId: 'beta' }, { entryId: 'alpha' }])
    expect({ described, records }).toEqual({
      described: [
        { owner: 'alpha', id: 'protocols' },
        { owner: 'beta', id: 'protocols' },
        { owner: 'alpha', id: 'protocols' },
      ],
      records: [
        { catalogueId: 'necrons', owner: 'alpha', id: 'protocols' },
        { catalogueId: 'necrons', owner: 'beta', id: 'protocols' },
        { catalogueId: 'necrons', owner: 'alpha', id: 'protocols' },
      ],
    })
  })

  it('reads an allied unit’s description in its own book', () => {
    const { records } = fileOf([{ entryId: 'alpha' }, { entryId: 'gamma', catalogueId: 'marines' }])
    expect(records).toEqual([
      { catalogueId: 'necrons', owner: 'alpha', id: 'protocols' },
      { catalogueId: 'marines', owner: 'gamma', id: 'protocols' },
    ])
  })
})

describe('a Tabletop Simulator export of a unit only VS Data defines', () => {
  // The Canoptek Reanimator has no catalogue datasheet here: VS Data alone defines and prices it, as it does a new datasheet.
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const reanimator = 'necrons.canoptek-reanimator'
  const vsRoster = {
    ...vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'MFM 1.6' },
        unavailable: [],
        points: [
          {
            id: 'mfm-1-7',
            factions: [
              {
                id: 'necrons',
                detachments: [],
                units: [
                  { id: reanimator, name: 'Canoptek Reanimator', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 75 }] }] },
                ],
              },
            ],
          },
        ],
        definitions: {
          faction: { necrons: record('Necrons', {}) },
          unit: { [reanimator]: record('Canoptek Reanimator', { faction: 'necrons', keywords: ['VEHICLE'], sizes: [1] }) },
          model: { [`${reanimator}.reanimator`]: record('Canoptek Reanimator', { unit: reanimator, min: 1, max: 1, wargear: {} }) },
        },
      },
      { books: { necrons: 'necrons' }, detachments: {}, units: {}, enhancements: {} },
      null,
      () => undefined,
    ),
    rulesVersion: 'mfm-1-7',
  }
  const fielded: LoadedCatalogue = { ...loaded, vsRoster, vs: vsCurrentOf(vsRoster, 'mfm-1-7') }

  it('writes the unit from VS Data beside a catalogue pick the tree writes, and names no unit as left out', () => {
    const data = {
      catalogueId: 'necrons',
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      name: 'New datasheets',
      format: 'ros' as const,
      units: [
        { entryId: 'immortals' },
        // A unit only VS Data defines is saved as a VS pick, keyed by its VS Data unit, as the builder adds it.
        { entryId: `vs:${reanimator}`, vs: { models: { [`${reanimator}.reanimator`]: 1 }, options: {} } },
      ],
    }
    const priced = calculateRosterPrice(data, fielded, null)!
    const file = exportRosterFile(data, fielded, { ...priced, disposition: priced.disposition ?? null }, [])
    const roster = new new Window().DOMParser().parseFromString(file.text, 'application/xml')
    expect({
      priced: priced.units.map((unit) => [unit.entryId, unit.points]),
      inFile: [...roster.querySelectorAll('roster > forces > force > selections > selection')].map((unit) => unit.getAttribute('entryId')),
      leftOutOfFile: file.leftOutOfFile,
    }).toEqual({
      priced: [
        ['immortals', expect.any(Number)],
        [`vs:${reanimator}`, 75],
      ],
      inFile: ['immortals', `vs:${reanimator}`],
      leftOutOfFile: [],
    })
  })
})

describe('text import sizing', () => {
  it('counts the models a text names before the wargear they carry', () => {
    const file =
      'Scouts - Necrons - Pantheon of Woe (65 Points)\n\nVehicle:\nPiranhas (65 pts)\n  • Piranhas\n    • 2x Twin pulse carbine\n'
    expect(importRosterFile({ file }, loaded).units[0]?.models).toBe(1)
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

describe('a list another app read into army text', () => {
  const list = (detachment: string, unit: { name: string; selections?: { name: string; count: number; model?: string }[] }) =>
    importParsedRoster(
      {
        name: 'Tomb World',
        faction: 'Necrons',
        detachment,
        disposition: null,
        limit: 2000,
        units: [{ name: unit.name, selections: unit.selections ?? [], leading: null, models: 3, warlord: false }],
      },
      'battlebase',
      loaded,
    )

  it('keeps the detachments it knows when another is unknown', () => {
    const imported = list('Pantheon of Woe, Retired Host', { name: 'Tomb Blades' })
    expect([imported.detachmentIds, imported.unknown.map((entry) => entry.name)]).toEqual([['pantheon'], ['Retired Host']])
  })

  it('finds a datasheet the app names in the singular', () => {
    expect(list('Pantheon of Woe', { name: 'Tomb Blade' }).units.map((unit) => unit.entryId)).toEqual(['tomb-blades'])
  })
})

describe('why an import keeps each catalogue pick', () => {
  // The import corpus tools read a list as the server does, through importRosterFile, and count what its listener hears.
  const tombWorld = `Tomb World (205 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)
    • 3x Twin gauss blaster

Piranhas (65 Points)

Tomb Blades (70 Points)
    • 3x Twin gauss blaster

Exported with BattleBase, Data Version: v20260812`
  /** The frozen maps the server passes, with no datasheet in them. */
  const emptyMaps: ImportVsMaps = { options: {}, allegiances: {}, models: new Set() }
  const read = (catalogue: LoadedCatalogue, vsMaps?: ImportVsMaps, fellBack?: ImportFallbackListener) =>
    importRosterFile({ file: tombWorld }, catalogue, undefined, null, undefined, undefined, vsMaps, fellBack)

  /** The datasheet of each pick the list comes in with, and each (datasheet, reason) pair the import's listener hears. */
  function heard(catalogue: LoadedCatalogue, vsMaps?: ImportVsMaps) {
    const fallbacks: [string, ImportFallback][] = []
    const imported = read(catalogue, vsMaps, (entryId, fallback) => fallbacks.push([entryId, fallback]))
    return { units: imported.units.map((unit) => [unit.entryId, Boolean(unit.vs)]), fallbacks }
  }

  const each = (fallback: ImportFallback) => [
    ['tomb-blades', fallback],
    ['piranhas', fallback],
    ['tomb-blades', fallback],
  ]
  const catalogueUnits = [
    ['tomb-blades', false],
    ['piranhas', false],
    ['tomb-blades', false],
  ]

  it.each([
    ['without', undefined],
    ['with', emptyMaps],
  ])("hears each pick once as having no VS Data where the catalogue has none, %s the server's maps", (_, vsMaps) => {
    expect(heard(loaded, vsMaps)).toEqual({ units: catalogueUnits, fallbacks: each('no-vs-data') })
  })

  it('tries VS Data only with the maps, which only the server holds', () => {
    expect([heard(withVsEnhancements), heard(withVsEnhancements, emptyMaps)]).toEqual([
      { units: catalogueUnits, fallbacks: each('no-vs-data') },
      { units: catalogueUnits, fallbacks: each('not-native') },
    ])
  })

  it('comes in the same when its listener fails', () => {
    const tried: string[] = []
    const failing = (entryId: string) => {
      tried.push(entryId)
      throw new Error('the listener failed')
    }
    expect([read(loaded, undefined, failing), tried]).toEqual([read(loaded), ['tomb-blades', 'piranhas', 'tomb-blades']])
  })
})

describe('why an import keeps a pick of a datasheet the builder adds by VS Data', () => {
  // Tomb Blades are a datasheet the builder adds by VS Data in MFM 1.7 (`vsNativeUnits.json`); Piranhas are not.
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const id = (name: string) => `necrons.tomb-blades.${name}`
  /** The catalogue with VS Data's Tomb Blades, each model carrying `carried` beside its blaster, as the catalogue's does not. */
  function withVsTombBlades(carried: Record<string, number> = {}): LoadedCatalogue {
    const vsRoster = {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'MFM 1.6' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { necrons: record('Necrons', {}) },
            unit: { 'necrons.tomb-blades': record('Tomb Blades', { faction: 'necrons', keywords: ['MOUNTED'], sizes: [3, 6] }) },
            model: {
              [id('tomb-blade')]: record('Tomb Blade', {
                unit: 'necrons.tomb-blades',
                min: 3,
                max: 6,
                wargear: { [id('twin-gauss-blaster')]: 1, ...carried },
              }),
            },
            wargear: {
              [id('twin-gauss-blaster')]: record('Twin gauss blaster', {}),
              [id('particle-beamer')]: record('Particle beamer', {}),
              [id('shieldvanes')]: record('Shieldvanes', {}),
            },
            'roster-option': {
              [id('weapon')]: record('Weapon', {
                unit: 'necrons.tomb-blades',
                carrier: id('tomb-blade'),
                per: 'carrier',
                choose: { min: 0, max: 1 },
                replaces: { [id('twin-gauss-blaster')]: 1 },
                choices: [id('particle-beamer')],
              }),
            },
          },
        },
        { books: { necrons: 'necrons' }, detachments: {}, units: { 'tomb-blades': 'necrons.tomb-blades' }, enhancements: {} },
        null,
        (entryId) => (entryId === 'tomb-blades' ? 'Tomb Blades' : undefined),
      ),
      rulesVersion: 'mfm-1-7',
    }
    return { ...loaded, vsRoster, vs: vsCurrentOf(vsRoster, 'mfm-1-7') }
  }
  /** The server's frozen maps, translating the Tomb Blades' choices as `choices` gives. */
  const mapsOf = (choices: ImportVsMaps['options'][string]['choices']): ImportVsMaps => ({
    options: { 'tomb-blades': { unit: 'necrons.tomb-blades', choices, unmatched: [] } },
    allegiances: {},
    models: new Set(),
  })
  const beamer = { [id('weapon')]: { [id('particle-beamer')]: 1 } }
  const maps = mapsOf({ 'model/weapon|blaster': { options: {} }, 'model/weapon|beamer': { options: beamer } })
  // A BattleBase list that names no Tomb Blade reads through the catalogue, as VS Data can't size the squad from its print;
  // the official app's footer names its data build, so its list is spelled in the app's names.
  const battleBase = 'Exported with BattleBase, Data Version: v20260812'
  const officialApp = 'Exported with App Version: v2.8.1 (1), Data Version: v995'
  const tombBlades = (wargear: string, footer = battleBase) => `Tomb World (70 Points)

Necrons
Pantheon of Woe (2 Detachment Points)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tomb Blades (70 Points)
${wargear}

${footer}`

  /** The datasheet, VS Data reading (if any) and size of each pick the list comes in with, and what the listener hears. */
  function heard(catalogue: LoadedCatalogue, file: string, vsMaps?: ImportVsMaps) {
    const fallbacks: [string, ImportFallback][] = []
    const imported = importRosterFile({ file }, catalogue, undefined, null, undefined, undefined, vsMaps, (entryId, fallback) =>
      fallbacks.push([entryId, fallback]),
    )
    return { units: imported.units.map((unit) => [unit.entryId, unit.vs ?? null, unit.models]), fallbacks }
  }

  it.each<[string, ImportVsMaps | undefined, ImportFallback]>([
    ['without maps', undefined, 'no-vs-data'],
    // As the corpus tools read it: the maps, though they hold no entry for the datasheet the list already read.
    ['with maps that have no entry for it', { ...maps, options: {} }, 'not-native'],
  ])('hears no pick an official-app list already reads into VS Data, %s', (_, vsMaps, other) => {
    const file = tombBlades('  • 3x Tomb Blade\n    • 3x Twin gauss blaster\n\nPiranhas (65 Points)', officialApp)
    expect(heard(withVsTombBlades(), file, vsMaps)).toEqual({
      units: [
        ['tomb-blades', { models: { [id('tomb-blade')]: 3 }, options: {} }, 3],
        ['piranhas', null, 1],
      ],
      fallbacks: [['piranhas', other]],
    })
  })

  it('brings in a catalogue pick the maps read as a VS pick, and hears nothing of it', () => {
    expect(heard(withVsTombBlades(), tombBlades('    • 3x Particle beamer'), maps)).toEqual({
      units: [['tomb-blades', { models: { [id('tomb-blade')]: 3 }, options: { [id('weapon')]: { [id('particle-beamer')]: 3 } } }, 3]],
      fallbacks: [],
    })
  })

  it.each<[ImportFallback, string, LoadedCatalogue, ImportVsMaps]>([
    ['unmapped', 'the maps have no entry for its datasheet', withVsTombBlades(), { ...maps, options: {} }],
    [
      'unmapped',
      "the maps' entry for its datasheet names another VS Data unit",
      withVsTombBlades(),
      { ...maps, options: { 'tomb-blades': { ...maps.options['tomb-blades']!, unit: 'necrons.canoptek-wraiths' } } },
    ],
    ['unread', 'the map has no translation of its choice', withVsTombBlades(), mapsOf({ 'model/weapon|blaster': { options: {} } })],
    [
      'refused',
      "VS Data's checker refuses what the map reads",
      withVsTombBlades(),
      mapsOf({
        'model/weapon|blaster': { options: {} },
        'model/weapon|beamer': { options: { [id('weapon')]: { [id('shieldvanes')]: 1 } } },
      }),
    ],
    ['priced', 'VS Data gives it other wargear than the catalogue', withVsTombBlades({ [id('shieldvanes')]: 1 }), maps],
  ])('keeps it a catalogue pick and hears it as %s where %s', (fallback, _, catalogue, vsMaps) => {
    const read = heard(catalogue, tombBlades('    • 3x Particle beamer'), vsMaps)
    expect(read).toEqual({ units: [['tomb-blades', null, 3]], fallbacks: [['tomb-blades', fallback]] })
  })

  it('keeps a printed size the datasheet no longer fields, and hears it as the size', () => {
    const file = tombBlades('  • 8x Tomb Blade\n    • 8x Twin gauss blaster', officialApp)
    expect(heard(withVsTombBlades(), file, maps)).toEqual({ units: [['tomb-blades', null, 8]], fallbacks: [['tomb-blades', 'size']] })
  })
})

describe('a unit only VS Data defines that the picker offers beside BSData books', () => {
  // Immortals and an Overlord are catalogue datasheets VS Data reads; the Lord and the Warden have no datasheet, so the
  // picker offers them as `vs:test.lord` and `vs:test.warden`. Both Leaders lead Immortals.
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const units: Record<string, [id: string, name: string, keywords: string[]]> = {
    immortals: ['test.immortals', 'Immortals', ['INFANTRY']],
    overlord: ['test.overlord', 'Overlord', ['INFANTRY', 'CHARACTER']],
    lord: ['test.lord', 'Lord', ['INFANTRY', 'CHARACTER']],
    warden: ['test.warden', 'Warden', ['INFANTRY', 'CHARACTER']],
  }
  const vsRoster = {
    ...vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'MFM 1.6' },
        unavailable: [],
        points: [
          {
            id: 'mfm-1-7',
            factions: [
              {
                id: 'test',
                detachments: [],
                units: Object.values(units).map(([id, name]) => ({
                  id,
                  name,
                  tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 60 }] }],
                })),
              },
            ],
          },
        ],
        definitions: {
          faction: { test: record('Necrons', {}) },
          detachment: { 'test.awakened-dynasty': record('Awakened Dynasty', { faction: 'test' }) },
          unit: Object.fromEntries(
            Object.values(units).map(([id, name, keywords]) => [id, record(name, { faction: 'test', keywords, sizes: [1] })]),
          ),
          model: Object.fromEntries(
            Object.values(units).map(([id, name]) => [`${id}.model`, record(name, { unit: id, min: 1, max: 1, wargear: {} })]),
          ),
          attachment: {
            'test.overlord': { name: 'Overlord', data: { unit: 'test.overlord', leads: ['test.immortals'] } },
            'test.lord': { name: 'Lord', data: { unit: 'test.lord', leads: ['test.immortals'] } },
          },
        },
      },
      // The frozen maps read the two catalogue datasheets alone.
      { books: { necrons: 'test' }, detachments: {}, units: { immortals: 'test.immortals', overlord: 'test.overlord' }, enhancements: {} },
      null,
      (id) => units[id]?.[1],
    ),
    rulesVersion: 'mfm-1-7',
  }
  const necrons: LoadedCatalogue = {
    ...loaded,
    revision: 'test-revision',
    factions: [{ id: 'necrons', name: 'Xenos - Necrons', references: [] }],
    detachments: new Map(),
    vsRoster,
    vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
  }
  /** The frozen maps the server passes, with no datasheet in them. */
  const emptyMaps: ImportVsMaps = { options: {}, allegiances: {}, models: new Set() }

  it('comes in unbuilt, and says so, where its printed loadout does not read', () => {
    const file = `Lords (60 Points)

Necrons
Awakened Dynasty (1 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Lord (60 Points)
  • 1x Lord
     ◦ 1x Gauss blaster

Exported with App Version: v2.8.1 (1), Data Version: v995`
    const read = (vsMaps?: ImportVsMaps) => {
      const imported = importRosterFile({ file }, necrons, undefined, null, undefined, undefined, vsMaps)
      return {
        units: imported.units.map((unit) => [unit.entryId, unit.vs ?? null]),
        // The book offers no Detachment here, so the list's own is unknown either way.
        unknownLord: imported.unknown.some((entry) => entry.name === 'Lord'),
        unplaced: imported.unplaced,
      }
    }
    // A device holds no frozen maps, so it reads the unit as unknown, as before the picker offered it.
    expect([read(emptyMaps), read()]).toEqual([
      {
        units: [['vs:test.lord', null]],
        unknownLord: false,
        unplaced: [{ unit: 'Lord', choices: [{ name: 'Lord', reason: 'its loadout could not be read, so add it again' }] }],
      },
      { units: [], unknownLord: true, unplaced: [] },
    ])
  })

  it('reads as unknown a name whose translations name two units only VS Data defines', () => {
    const file = `Seigneurs (60 Points)

Necrons
Awakened Dynasty (1 Detachment Points)
Strike Force (2,000 Points)

CHARACTERS

Seigneur (60 Points)
  • 1x Seigneur

Exported with App Version: v2.8.1 (1), Data Version: v995`
    // A list builder's translation that gives the Lord and the Warden one name says neither.
    const translations = new Map([
      ['Lord', ['Seigneur']],
      ['Warden', ['Seigneur']],
    ])
    const imported = importRosterFile({ file }, necrons, undefined, null, translations, undefined, emptyMaps)
    expect([imported.units, imported.unknown.some((entry) => entry.name === 'Seigneur')]).toEqual([[], true])
  })

  it('attaches the Leader VS Data alone defines in its group, and says why the Leader after it stays unattached', () => {
    const imported = importRosterFile(
      {
        file: `Necrons [0 points]
Necrons
Battle Size: Strike Force (2000 point limit)

Detachments: Awakened Dynasty (1/3 Detachment Points)

Attached Unit

  Immortals (0 points)
    • 1 Immortal

  Lord (0 points)
    • 1 Lord

  Overlord (0 points)
    • Warlord

Created with WarOrgan ()`,
      },
      necrons,
      undefined,
      null,
      undefined,
      undefined,
      emptyMaps,
    )
    expect({
      units: imported.units.map((unit) => [unit.entryId, unit.attachedTo]),
      notes: imported.unplaced.flatMap(({ choices }) =>
        choices.flatMap((choice) => (choice.name.startsWith('Attached to') ? [`${choice.name}: ${choice.reason}`] : [])),
      ),
    }).toEqual({
      units: [
        ['immortals', undefined],
        ['vs:test.lord', 0],
        ['overlord', undefined],
      ],
      notes: ['Attached to Immortals: as the list fields it, it cannot lead Immortals, which is already led by Lord'],
    })
  })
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

  it('reads the chapter its units name where the list states only their parent faction', () => {
    const imported = importRosterFile(list('Space Marines', 'Terminator Squad (100 Points)\n\nInquisitor (50 Points)'), books)
    expect(imported.catalogueId).toBe('ultramarines')
  })

  it('reads each piece of a line joining wargear the datasheet knows by name', () => {
    const imported = importRosterFile(list('Ultramarines', 'Inquisitor (50 Points)\n  • 1x Combi-weapon and Mystic stave'), books)
    expect(imported.unplaced).toEqual([])
  })

  it('reads the datasheet BSData splits out by the choice the official app lists', () => {
    const imported = importRosterFile(list('Ultramarines', 'Soul Grinder (180 Points)\n  • Daemonic Allegiance: Tzeentch'), books)
    expect([imported.units.map((unit) => unit.entryId), imported.unknown, imported.unplaced]).toEqual([['tzeentch-grinder'], [], []])
  })

  it('brings in a datasheet with no stated allegiance and says which it became', () => {
    const imported = importRosterFile(list('Ultramarines', 'Soul Grinder (180 Points)\n  • 1x Iron claw'), books)
    expect([imported.units[0]?.entryId, imported.unplaced[0]?.choices[0]]).toEqual([
      'khorne-grinder',
      { name: 'Allegiance', reason: 'the list names no god, so it came in as Khorne Soul Grinder' },
    ])
  })

  it("reads the official app's spellings of a model and its wargear", () => {
    const imported = importRosterFile(list('Ultramarines', 'Boyz (80 Points)\n  • 1x Boss Nob\n     ◦ 1x Transdimensional isolator'), books)
    expect([imported.unknown, imported.unplaced]).toEqual([[], []])
  })

  it('reads the model name the official app prints for a unit BSData names its model after', () => {
    const imported = importRosterFile(list('Ultramarines', 'Sentinel Guard Sodality (240 Points)\n  • 3x Custodian Guard'), books)
    expect(imported.unplaced).toEqual([])
  })
})

it('attaches a group listed without its bodyguard to the one unit its others can join', () => {
  const necrons: LoadedCatalogue = {
    ...loaded,
    revision: 'test-revision',
    factions: [{ id: 'necrons', name: 'Xenos - Necrons', references: [] }],
    detachments: new Map(),
  }
  const imported = importRosterFile(
    {
      file: `Grouped [200 points]
Necrons
Battle Size: Strike Force (2000 point limit)

Detachments: Awakened Dynasty (1/3 Detachment Points)

Attached Unit

  Immortals (70 points)
    • 5 Immortals with Gauss blaster

  Overlord (85 points)
    • Warlord

Battleline

  Immortals (70 points)
    • 5 Immortals with Gauss blaster

Created with WarOrgan ()`,
    },
    necrons,
  )
  expect(imported.units.map((unit) => unit.attachedTo)).toEqual([undefined, 0, undefined])
  expect([imported.format, imported.source]).toEqual(['warorgan', 'roster-file'])
})

it("doesn't count a group's unit as joining another of its own datasheet when it infers the group's bodyguard", () => {
  // A Daemonic Herald leads INFANTRY DAEMON units, which it is itself. Counted as able to join each other, its two copies
  // would loop and leave the whole group unattached; as VS Data reads it, a unit never joins its own datasheet, so the
  // group's one bodyguard is the Riders the Rider Lord leads. The Heralds lead no MOUNTED unit, so as the list fields them
  // they join no unit in the group: they stay unattached, and the import says so.
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const entries: Record<string, [string, string]> = {
    riders: ['test.riders', 'Riders'],
    'rider-lord': ['test.rider-lord', 'Rider Lord'],
    herald: ['test.herald', 'Daemonic Herald'],
  }
  const keywords: Record<string, string[]> = {
    riders: ['MOUNTED', 'DAEMON'],
    'rider-lord': ['MOUNTED', 'CHARACTER', 'DAEMON'],
    herald: ['INFANTRY', 'CHARACTER', 'DAEMON'],
  }
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { test: record('Daemons', {}) },
        unit: Object.fromEntries(
          Object.entries(entries).map(([key, [id, name]]) => [id, record(name, { faction: 'test', keywords: keywords[key], sizes: [1] })]),
        ),
        model: Object.fromEntries(
          Object.values(entries).map(([id, name]) => [`${id}.model`, record(name, { unit: id, min: 1, max: 1, wargear: {} })]),
        ),
        attachment: {
          'test.rider-lord': { name: 'Rider Lord', data: { unit: 'test.rider-lord', leads: ['test.riders'] } },
          'test.herald': {
            name: 'Daemonic Herald',
            data: { unit: 'test.herald', conditional: [{ role: 'leads', keywords: ['INFANTRY', 'DAEMON'] }] },
          },
        },
      },
    },
    {
      books: { daemons: 'test' },
      detachments: {},
      units: Object.fromEntries(Object.entries(entries).map(([key, [id]]) => [key, id])),
      enhancements: {},
    },
    null,
    (id) => entries[id]?.[1],
  )
  const daemons: LoadedCatalogue = {
    ...loaded,
    revision: 'test-revision',
    factions: [{ id: 'daemons', name: 'Chaos - Chaos Daemons', references: [] }],
    detachments: new Map(),
    vsRoster,
    vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
  }
  const imported = importRosterFile(
    {
      file: `Daemons [0 points]
Chaos Daemons
Battle Size: Strike Force (2000 point limit)

Detachments: Daemonic Incursion (1/3 Detachment Points)

Attached Unit

  Riders (0 points)
    • 3 Riders

  Rider Lord (0 points)
    • Warlord

  Daemonic Herald (0 points)
    • 1 Daemonic Herald

  Daemonic Herald (0 points)
    • 1 Daemonic Herald

Created with WarOrgan ()`,
    },
    daemons,
  )
  expect({
    attachedTo: imported.units.map((unit) => unit.attachedTo),
    noted: imported.unplaced.filter(({ choices }) => choices.some((choice) => choice.name === 'Attached to Riders')).length,
  }).toEqual({ attachedTo: [undefined, 0, undefined, undefined], noted: 2 })
})

it("leaves a grouped unit unattached, and says so, where its list's loadout lets it join no unit in the group", () => {
  // A Champion leads Paladin Squads only in Terminator Armour, which this one doesn't carry, so the group gives it no host
  // its list admits; the import infers no attachment pricing would refuse.
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const entries: Record<string, [string, string]> = {
    champion: ['host.champion', 'Champion of Titan'],
    paladins: ['host.paladins', 'Paladin Squad'],
  }
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { test: record('Knights', {}) },
        unit: {
          'host.champion': record('Champion of Titan', { faction: 'test', keywords: ['INFANTRY', 'CHARACTER'], sizes: [1] }),
          'host.paladins': record('Paladin Squad', { faction: 'test', keywords: ['INFANTRY'], sizes: [5] }),
        },
        model: {
          'host.champion.model': record('Champion of Titan', { unit: 'host.champion', min: 1, max: 1, wargear: {} }),
          'host.paladins.model': record('Paladin', { unit: 'host.paladins', min: 5, max: 5, wargear: {} }),
        },
        wargear: { 'host.champion.armour': record('Terminator Armour', {}) },
        attachment: {
          'host.champion': {
            name: 'Champion of Titan',
            data: {
              unit: 'host.champion',
              conditional: [{ role: 'leads', units: ['host.paladins'], when: { withWargear: ['host.champion.armour'] } }],
            },
          },
        },
      },
    },
    {
      books: { knights: 'test' },
      detachments: {},
      units: Object.fromEntries(Object.entries(entries).map(([key, [id]]) => [key, id])),
      enhancements: {},
    },
    null,
    (id) => entries[id]?.[1],
  )
  const knights: LoadedCatalogue = {
    ...loaded,
    revision: 'test-revision',
    factions: [{ id: 'knights', name: 'Imperium - Grey Knights', references: [] }],
    detachments: new Map(),
    vsRoster,
    vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
  }
  const imported = importRosterFile(
    {
      file: `Knights [0 points]
Grey Knights
Battle Size: Strike Force (2000 point limit)

Detachments: Teleport Strike Force (1/3 Detachment Points)

Attached Unit

  Paladin Squad (0 points)
    • 5 Paladins

  Champion of Titan (0 points)
    • Warlord

Created with WarOrgan ()`,
    },
    knights,
  )
  expect({
    attachedTo: imported.units.map((unit) => unit.attachedTo),
    noted: imported.unplaced.some(({ choices }) => choices.some((choice) => /Paladin Squad/.test(choice.name))),
  }).toEqual({ attachedTo: [undefined, undefined], noted: true })
})

describe('a group a list fields, judged together', () => {
  // A one-book list whose catalogue datasheets VS Data defines, each as `units` names it, imported from WarOrgan's text.
  const groupedImport = (
    units: Record<string, [id: string, name: string, keywords: string[]]>,
    attachment: Record<string, Record<string, unknown>>,
    group: string,
  ) => {
    const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
    const vsRoster = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'MFM 1.6' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { test: record('Necrons', {}) },
          unit: Object.fromEntries(
            Object.values(units).map(([id, name, keywords]) => [id, record(name, { faction: 'test', keywords, sizes: [1] })]),
          ),
          model: Object.fromEntries(
            Object.values(units).map(([id, name]) => [`${id}.model`, record(name, { unit: id, min: 1, max: 1, wargear: {} })]),
          ),
          attachment: Object.fromEntries(Object.entries(attachment).map(([id, data]) => [id, { name: id, data: { unit: id, ...data } }])),
        },
      },
      {
        books: { necrons: 'test' },
        detachments: {},
        units: Object.fromEntries(Object.entries(units).map(([key, [id]]) => [key, id])),
        enhancements: {},
      },
      null,
      (id) => units[id]?.[1],
    )
    const necrons: LoadedCatalogue = {
      ...loaded,
      revision: 'test-revision',
      factions: [{ id: 'necrons', name: 'Xenos - Necrons', references: [] }],
      detachments: new Map(),
      vsRoster,
      vs: vsCurrentOf(vsRoster, 'mfm-1-7'),
    }
    const imported = importRosterFile(
      {
        file: `Necrons [0 points]
Necrons
Battle Size: Strike Force (2000 point limit)

Detachments: Awakened Dynasty (1/3 Detachment Points)

Attached Unit
${group}
Created with WarOrgan ()`,
      },
      necrons,
    )
    return {
      attachedTo: imported.units.map((unit) => unit.attachedTo),
      notes: imported.unplaced.flatMap(({ choices }) =>
        choices.flatMap((choice) => (choice.name.startsWith('Attached to') ? [`${choice.name}: ${choice.reason}`] : [])),
      ),
    }
  }

  it('keeps the first of two Leaders a bodyguard takes one of, and says why the second stays unattached', () => {
    const units: Record<string, [string, string, string[]]> = {
      immortals: ['test.immortals', 'Immortals', ['INFANTRY']],
      overlord: ['test.overlord', 'Overlord', ['INFANTRY', 'CHARACTER']],
      lord: ['test.lord', 'Lord', ['INFANTRY', 'CHARACTER']],
    }
    expect(
      groupedImport(
        units,
        { 'test.overlord': { leads: ['test.immortals'] }, 'test.lord': { leads: ['test.immortals'] } },
        `
  Immortals (0 points)
    • 1 Immortal

  Overlord (0 points)
    • Warlord

  Lord (0 points)
    • 1 Lord
`,
      ),
    ).toEqual({
      attachedTo: [undefined, 0, undefined],
      notes: ['Attached to Immortals: as the list fields it, it cannot lead Immortals, which is already led by Overlord'],
    })
  })

  it('attaches a unit that could join two units of its group to the one its loadout lets it join', () => {
    // Without its armour, a Champion leads the Strike Squad, not the Paladin Squad its armour would let it lead.
    const units: Record<string, [string, string, string[]]> = {
      strike: ['test.strike', 'Strike Squad', ['INFANTRY']],
      paladins: ['test.paladins', 'Paladin Squad', ['INFANTRY']],
      champion: ['test.champion', 'Champion', ['INFANTRY', 'CHARACTER']],
    }
    expect(
      groupedImport(
        units,
        {
          'test.champion': {
            leads: ['test.strike'],
            conditional: [{ role: 'leads', units: ['test.paladins'], when: { withWargear: ['test.champion.armour'] } }],
          },
        },
        `
  Strike Squad (0 points)
    • 1 Strike Squad

  Paladin Squad (0 points)
    • 1 Paladin Squad

  Champion (0 points)
    • Warlord
`,
      ),
    ).toEqual({ attachedTo: [undefined, undefined, 0], notes: [] })
  })

  it('judges each copy of a Leader at its own place, in each group that fields one', () => {
    const units: Record<string, [string, string, string[]]> = {
      immortals: ['test.immortals', 'Immortals', ['INFANTRY']],
      overlord: ['test.overlord', 'Overlord', ['INFANTRY', 'CHARACTER']],
      lord: ['test.lord', 'Lord', ['INFANTRY', 'CHARACTER']],
    }
    const group = `
  Immortals (0 points)
    • 1 Immortal

  Lord (0 points)
    • 1 Lord
`
    // The first group's Lord leads its Immortals; the second's would be a second Leader beside its Overlord.
    expect(
      groupedImport(
        units,
        { 'test.overlord': { leads: ['test.immortals'] }, 'test.lord': { leads: ['test.immortals'] } },
        `${group}
Attached Unit

  Immortals (0 points)
    • 1 Immortal

  Overlord (0 points)
    • Warlord

  Lord (0 points)
    • 1 Lord
`,
      ),
    ).toEqual({
      attachedTo: [undefined, 0, undefined, 2, undefined],
      notes: ['Attached to Immortals: as the list fields it, it cannot lead Immortals, which is already led by Overlord'],
    })
  })

  it('attaches Cryptothralls, which join only beside a Cryptek, with the Technomancer their group fields', () => {
    const units: Record<string, [string, string, string[]]> = {
      immortals: ['test.immortals', 'Immortals', ['INFANTRY']],
      cryptothralls: ['test.cryptothralls', 'Cryptothralls', ['INFANTRY', 'CRYPTOTHRALLS']],
      technomancer: ['test.technomancer', 'Technomancer', ['INFANTRY', 'CHARACTER', 'CRYPTEK']],
    }
    expect(
      groupedImport(
        units,
        {
          'test.technomancer': { supports: ['test.immortals'] },
          'test.cryptothralls': { joins: [{ ledBy: ['CRYPTEK'], exclusive: ['CRYPTOTHRALLS'] }] },
        },
        `
  Immortals (0 points)
    • 1 Immortal

  Cryptothralls (0 points)
    • 1 Cryptothrall

  Technomancer (0 points)
    • Warlord
`,
      ),
    ).toEqual({ attachedTo: [undefined, 0, 0], notes: [] })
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

describe('groupHosts', () => {
  const canJoin: Record<string, string[]> = {
    ogryns: ['command'],
    command: ['shocks'],
    servitors: ['techmarine', 'tacticals'],
    techmarine: ['tacticals'],
  }
  const joins = (member: string, host: string) => (canJoin[member] ?? []).includes(host)

  it('joins each unit to the one other unit it can join', () => {
    expect(Object.fromEntries(groupHosts(['command', 'shocks', 'ogryns'], joins))).toEqual({ ogryns: 'command', command: 'shocks' })
  })

  it('joins a unit that can join several to the one nothing else takes it to', () => {
    expect(groupHosts(['techmarine', 'tacticals', 'servitors'], joins).get('servitors')).toBe('tacticals')
  })

  it("joins a unit that can join none to the group's one bodyguard", () => {
    expect(
      groupHosts(['captain', 'intercessors', 'lieutenant'], (member, host) => member === 'captain' && host === 'intercessors').get(
        'lieutenant',
      ),
    ).toBe('intercessors')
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
    const unit = (entryId: string) => imported.units.find((pick) => pick.entryId === entryId)

    it('reads it as a plain list', () => {
      expect<string | null>(imported.format).toBe('plain-list')
    })

    it('takes the faction its units belong to', () => {
      expect(imported.catalogueId).toBe('necrons')
    })

    it('reads the detachment, force disposition and battle size', () => {
      expect(imported).toMatchObject({ detachmentIds: ['pantheon'], disposition: 'take-and-hold', limit: 2000 })
    })

    it('reads each unit by its translated name', () => {
      expect([imported.units.map((pick) => pick.entryId), imported.unknown]).toEqual([
        ['tempestor', 'lord', 'intercessor-squad', 'tomb-blades'],
        [],
      ])
    })

    it('crowns the Warlord the list marks', () => {
      expect(unit('tempestor')?.toggles).toEqual({ 'scion-warlord': 1 })
    })

    it('takes the enhancement listed under its character', () => {
      expect(unit('lord')?.choices?.enhancements).toBe('relic')
    })

    it('sizes each squad from the count after its name', () => {
      expect([unit('intercessor-squad')?.models, unit('tomb-blades')?.models]).toEqual([10, 5])
    })

    it('reports the lines under a unit that are not wargear instead of dropping them or keeping them as notes', () => {
      expect([
        imported.unplaced.flatMap((entry) => entry.choices.map((choice) => choice.name)),
        imported.units.filter((pick) => pick.note),
      ]).toEqual([expect.arrayContaining(['Accompagné de ses 2 gardes', 'Proxy : Berserkers']), []])
    })
  })

  it.each([
    ['with its stated points', 'Liste de travail – 2 000 points\n', 2000],
    ['without stated points', '\n', null],
  ])('reads a French list under its faction and detachment heading, %s', (_, points, reportedPoints) => {
    const imported = importFrench(`NECRONS – PANTHEON OF WOE\n${points}${frenchSetup}\n\n${frenchUnits}`)

    expect(imported).toMatchObject({ catalogueId: 'necrons', detachmentIds: ['pantheon'], limit: 2000, reportedPoints, unknown: [] })
    expect(imported.units.map((pick) => pick.entryId)).toEqual(['tempestor', 'lord', 'intercessor-squad', 'tomb-blades'])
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
    const unit = (entryId: string) => imported.units.find((pick) => pick.entryId === entryId)

    it('reads the faction, detachment and battle size', () => {
      expect(imported).toMatchObject({ catalogueId: 'necrons', detachmentIds: ['pantheon'], limit: 2000 })
    })

    it('reads every unit', () => {
      expect([imported.units.map((pick) => pick.entryId), imported.unknown]).toEqual([
        ['tempestor', 'lord', 'intercessor-squad', 'tomb-blades'],
        [],
      ])
    })

    it('crowns the Warlord the list marks', () => {
      expect(unit('tempestor')?.toggles).toEqual({ 'scion-warlord': 1 })
    })

    it('sizes each squad from the count after its name', () => {
      expect([unit('intercessor-squad')?.models, unit('tomb-blades')?.models]).toEqual([10, 5])
    })
  })
})

describe("Praetorium's list text", () => {
  const native = (units: string, header = 'No detachment') =>
    `Native (200 Points)\n\nNecrons\n${header}\nStrike Force (2,000 Points)\n\nOTHER DATASHEETS\n\n${units}\n\nExported with Praetorium.gg vtest\n`

  it('says which transport an embarked unit lost when its transport did not import', () => {
    const imported = importRosterFile(
      { file: native('Unknown Ark (100 Points)\n\nImmortals (100 Points)\n  • Embarked in: Unknown Ark\n  • 5 models') },
      loaded,
    )
    expect(imported.units).toMatchObject([{ entryId: 'immortals' }])
    expect(imported.units[0]).not.toHaveProperty('embarkedIn')
    expect(imported.unplaced.find((row) => row.unit === 'Immortals')?.choices).toContainEqual({
      name: 'Embarked in Unknown Ark',
      reason: 'its transport did not import',
    })
  })

  it('names the unit a joiner joined when that unit did not import', () => {
    const imported = importRosterFile(
      { file: native('Unknown Ark (100 Points)\n\nLokhust Lord (100 Points)\n  • Leading: Unknown Ark') },
      loaded,
    )
    expect(imported.unplaced.find((row) => row.unit === 'Lokhust Lord')?.choices).toContainEqual({
      name: 'Attached to Unknown Ark',
      reason: 'the unit it joins did not import',
    })
  })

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

  describe('with an allied book', () => {
    const shelf = shelfOf(
      {
        selectionEntries: [{ id: 'ours', name: 'Ours', type: 'unit', costs: costOf(10) }],
        catalogueLinks: [
          { targetId: 'cat-1', importRootEntries: true },
          { targetId: 'cat-2', importRootEntries: true },
        ],
      },
      { selectionEntries: [{ id: 'own-agent', name: 'Agent', type: 'unit', costs: costOf(20) }] },
      { selectionEntries: [{ id: 'allied-agent', name: 'Agent', type: 'unit', costs: costOf(30) }] },
    )
    const data = {
      catalogueId: 'cat',
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      name: 'Two agents',
      units: [{ entryId: 'allied-agent' }, { entryId: 'ours' }, { entryId: 'own-agent' }],
    }

    it('reads each allied unit from the book it names where two books share a datasheet name', () => {
      const { text } = pricedRosterExport(data, shelf, null)!.file
      expect(text).toContain('\n\nALLIED UNITS\n\nAgent (30 Points)\n  • Allied from: Book 2\n')
      expect(importRosterFile({ file: text }, shelf).units.map((unit) => unit.entryId)).toEqual(['ours', 'own-agent', 'allied-agent'])
    })

    it('reads an allied joiner from its own book only, not from the book of the unit it joins', () => {
      const { text } = pricedRosterExport(
        { ...data, units: [{ entryId: 'ours' }, { entryId: 'allied-agent', attachedTo: 0 }] },
        shelf,
        null,
      )!.file
      expect(text).toMatch(/\n\nALLIED UNITS\n\nAgent \(30 Points\)\n  • \w+: Ours\n  • Allied from: Book 2\n/)
      expect(importRosterFile({ file: text }, shelf).units).toMatchObject([{ entryId: 'ours' }, { entryId: 'allied-agent', attachedTo: 0 }])

      const misfiled = importRosterFile({ file: text.replace('\nAgent (30 Points)\n', '\nOurs (10 Points)\n') }, shelf)
      expect(misfiled.units.map((unit) => unit.entryId)).toEqual(['ours'])
      expect(misfiled.unknown.map((unit) => unit.name)).toEqual(['Ours (entry 2)'])
    })

    it('reads a joiner from the main army under an allied host from its own book, not the host’s', () => {
      const { text } = pricedRosterExport(
        { ...data, units: [{ entryId: 'allied-agent' }, { entryId: 'own-agent', attachedTo: 0 }] },
        shelf,
        null,
      )!.file
      // Both units are named Agent, so each names the other by its place among them.
      expect(text).toMatch(/\nOTHER DATASHEETS\n\nAgent \(20 Points\)\n  • \w+: Agent \(2\)\n/)
      expect(text).toContain('\n\nALLIED UNITS\n\nAgent (30 Points)\n')
      expect(importRosterFile({ file: text }, shelf).units).toMatchObject([
        { entryId: 'own-agent', attachedTo: 1 },
        { entryId: 'allied-agent' },
      ])
    })
  })

  it('writes two differently equipped copies of a progressively priced unit apart and reads each back', () => {
    const tiered: LoadedCatalogue = {
      ...loaded,
      vsPoints: {
        books: {},
        factions: {},
        units: {
          'tomb-blades': {
            faction: 'necrons',
            tiers: [
              { copies: { from: 1, to: 1 }, costs: [{ models: 3, points: 70 }] },
              { copies: { from: 2 }, costs: [{ models: 3, points: 85 }] },
            ],
            wargear: [],
          },
        },
        detachments: {},
      },
    }
    const spreads = (blaster: number, beamer: number) => ({ 'model/weapon': { blaster, beamer } })
    const units = [
      { entryId: 'tomb-blades', models: 3, spreads: spreads(3, 0) },
      { entryId: 'tomb-blades', models: 3, spreads: spreads(0, 3) },
    ]
    const data = { catalogueId: 'necrons', detachmentIds: [], disposition: null, limit: 2000, name: 'Tiers', units }
    const { text } = pricedRosterExport(data, tiered, null)!.file
    expect(text).toContain('Tomb Blades (70 Points)\n  • 3x Tomb Blade\n     ◦ 3x Twin gauss blaster\n')
    expect(text).toContain('Tomb Blades (85 Points)\n  • 3x Tomb Blade\n     ◦ 3x Particle beamer\n')
    expect(importRosterFile({ file: text }, tiered).units).toMatchObject(units)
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

  it('reads back into the picks the list was sealed with: loadouts, joins and transports', () => {
    const list: SealedList = {
      catalogueId: 'necrons',
      detachmentIds: ['pantheon', 'skyshroud'],
      disposition: 'disruption',
      limit: 2000,
      name: 'Sealed',
      units: [
        { entryId: 'lord', choices: { enhancements: 'relic' }, attachedTo: 1 },
        { entryId: 'immortals', models: 6 },
        { entryId: 'tomb-blades', models: 4 },
        { entryId: 'battle-tank' },
        { entryId: 'immortals', models: 5, embarkedIn: 3 },
      ],
    }
    const copied = importRosterFile({ file: copyOf(sealedFrom(list, loaded), 'Necrons') }, loaded)
    expect(copied).toMatchObject({ format: 'praetorium', detachmentIds: ['pantheon', 'skyshroud'], disposition: 'disruption', unknown: [] })
    // The copy reads back as the list's own readable export does.
    expect(copied.units).toEqual(importRosterFile({ file: pricedRosterExport(list, loaded, null)!.file.text }, loaded).units)
    const squad = copied.units.findIndex((unit) => unit.entryId === 'immortals' && unit.models === 6)
    const tank = copied.units.findIndex((unit) => unit.entryId === 'battle-tank')
    expect(copied.units).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ entryId: 'lord', choices: { enhancements: 'relic' }, attachedTo: squad }),
        expect.objectContaining({ entryId: 'immortals', models: 5, embarkedIn: tank }),
        expect.objectContaining({ entryId: 'tomb-blades', models: 4, spreads: { 'model/weapon': { blaster: 4, beamer: 0 } } }),
      ]),
    )
  })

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

  describe('with an allied book', () => {
    const shelf = shelfOf(
      {
        selectionEntries: [{ id: 'ours', name: 'Ours', type: 'unit', costs: costOf(10) }],
        catalogueLinks: [
          { targetId: 'cat-1', importRootEntries: true },
          { targetId: 'cat-2', importRootEntries: true },
        ],
      },
      { selectionEntries: [{ id: 'own-agent', name: 'Agent', type: 'unit', costs: costOf(20) }] },
      { selectionEntries: [{ id: 'allied-agent', name: 'Agent', type: 'unit', costs: costOf(30) }] },
    )
    const sealed = sealedFrom(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        limit: 2000,
        name: 'Two agents',
        units: [{ entryId: 'allied-agent' }, { entryId: 'ours' }, { entryId: 'own-agent' }],
      },
      shelf,
    )
    const copiedIds = (roster: Roster) =>
      importRosterFile({ file: copyOf(roster, 'Test catalogue') }, shelf).units.map((unit) => unit.entryId)

    it('reads each unit back from the book it was sealed from, which the current rules leave alone', () => {
      expect(copyOf(sealed, 'Test catalogue')).toContain('\n\nALLIED UNITS\n\nAgent (30 Points)\n  • Allied from: Book 2\n')
      expect(copiedIds(sealed)).toEqual(['ours', 'own-agent', 'allied-agent'])
    })

    it('keeps the book a unit was sealed from where the current rules lend it from none', () => {
      // The rules now print the borrowed Agent in the army's own book.
      const moved = shelfOf(
        {
          selectionEntries: [
            { id: 'ours', name: 'Ours', type: 'unit', costs: costOf(10) },
            { id: 'allied-agent', name: 'Agent', type: 'unit', costs: costOf(30) },
          ],
          catalogueLinks: [{ targetId: 'cat-1', importRootEntries: true }],
        },
        { selectionEntries: [{ id: 'own-agent', name: 'Agent', type: 'unit', costs: costOf(20) }] },
      )
      expect(copyOf(withAlliedBooks(sealed, moved), 'Test catalogue')).toContain(
        '\n\nALLIED UNITS\n\nAgent (30 Points)\n  • Allied from: Book 2\n',
      )
    })
  })
})
