/**
 * A rules version read from VS Data alone, as the catalogue reads one once BSData is gone.
 *
 * A small release, seeded with the records and points a VS Data release publishes for them (IDs, names and numbers,
 * no rules text), is written as a snapshot holding the pinned `composition.json` and the current rules version's
 * `summaries/<rules version>.construction.json`, and no `definitions/`. The server's own release loader reads it
 * (`vsRosterDefinitionsIn`, `vsPointsIn`), so saved IDs map through the frozen `catalogue/legacy-ids` maps as the app's
 * do. A test adds the records it needs with `vsOnlyLoaded({ definitions, factions, rules })`, each in place of the seed's of
 * its ID. Imported only by tests.
 *
 * The seed is shaped after the v0.18.23 release and holds only what building, pricing and checking one squad reads. It
 * has no model `weapons`, no unit or weapon profiles, no unit ability links, and no Gladius rules or Enhancements, and
 * none of the fields v0.18.28 adds, such as `warlord: "required"` and a weapon's `onlyAgainst`. A lane that reads any of
 * them supplies those records from the release it tests against.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AbilityReminder } from '../core/reminders'
import type { PointsSnapshot, VsDataConstruction } from '../core/vsDataConstruction'
import { type LoadedCatalogue, treelessCatalogue } from '../shared/catalogueIndex'
import { vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsProfilesIndex } from '../shared/vsDataProfiles'
import type { VsLoaded } from '../shared/vsLoaded'
import { CATALOGUE_COMPOSITION_FILE } from './pricesRevisions'
import { frozenNameIn, vsPointsIn, vsRosterDefinitionsIn } from './vsDataPoints'
import { vsDataReleaseFiles, writeFiles } from './vsData.fixtures'
import { vsRuleRecordsIn } from './vsDataEffects'
import { compactVsDataRelease } from './vsDataRelease'

/** The current rules version, the base of `catalogue/composition.json`, whose release the fixture stands in for. */
export const VS_ONLY_RULES_VERSION = 'mfm-1-7'

/** The saved IDs a Space Marines list holds, and the VS Data records they read as. */
export const spaceMarines = { catalogueId: 'e0af-67df-9d63-8fb7', faction: 'space-marines' } as const
export const gladiusTaskForce = { detachmentId: 'd2dc-693e-b491-b16d', id: 'space-marines.gladius-task-force' } as const
export const intercessorSquad = {
  entryId: '85b1-eb9a-17a6-e5be',
  unit: 'space-marines.intercessor-squad',
  sergeant: 'space-marines.intercessor-squad.intercessor-sergeant',
  intercessor: 'space-marines.intercessor-squad.intercessor',
  wargearOption: 'space-marines.intercessor-squad.intercessor-wargear',
  grenadeLauncher: 'space-marines.intercessor-squad.grenade-launcher',
} as const

/** A list of the Gladius Task Force at Strike Force, as a saved list names it. */
export const gladiusList = {
  catalogueId: spaceMarines.catalogueId,
  detachmentIds: [gladiusTaskForce.detachmentId],
  limit: 2000,
} as const

type Records = VsDataConstruction['definitions']
type Factions = PointsSnapshot['factions']
/** A rule record of the release, with its summary and its effect blocks under `data.facts`, as VS Data publishes one. */
type RuleRecord = Parameters<typeof vsDataReleaseFiles>[0][number]
/** What a test adds to the seed: roster records, points, and rule records. */
export type VsOnlyRecords = { definitions?: Records; factions?: Factions; rules?: RuleRecord[] }

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const squad = intercessorSquad.unit
const wargear = (name: string) => `${squad}.${name}`

/** The release's records for one Space Marines Battleline squad in its Detachment, as VS Data writes them. */
const seedRecords: Records = {
  'battle-size': {
    incursion: record('Incursion', { points: 1000, detachmentPoints: 2, enhancements: 2, duplicates: 2 }),
    'strike-force': record('Strike Force', { points: 2000, detachmentPoints: 3, enhancements: 4, duplicates: 3 }),
    onslaught: record('Onslaught', { points: 3000, detachmentPoints: 3, enhancements: 4, duplicates: 3 }),
  },
  faction: { [spaceMarines.faction]: record('Adeptus Astartes') },
  detachment: { [gladiusTaskForce.id]: record('Gladius Task Force', { faction: spaceMarines.faction }) },
  unit: {
    [squad]: record('Intercessor Squad', {
      faction: spaceMarines.faction,
      coreAbilities: [],
      factionKeywords: ['ADEPTUS ASTARTES'],
      keywords: ['BATTLELINE', 'EXPLOSIVES', 'IMPERIUM', 'INFANTRY', 'TACTICUS', 'ADEPTUS ASTARTES', 'INTERCESSOR SQUAD'],
      limits: [
        { battleSize: 'incursion', perRoster: 4 },
        { battleSize: 'strike-force', perRoster: 6 },
        { battleSize: 'onslaught', perRoster: 6 },
      ],
      sizes: [5, 10],
    }),
  },
  model: {
    [intercessorSquad.sergeant]: record('Intercessor Sergeant', {
      unit: squad,
      min: 1,
      max: 1,
      wargear: { [wargear('bolt-pistol')]: 1, [wargear('bolt-rifle')]: 1, [wargear('knives-and-fists')]: 1 },
    }),
    [intercessorSquad.intercessor]: record('Intercessor', {
      unit: squad,
      min: 4,
      max: 9,
      bySize: [
        { size: 5, min: 4, max: 4 },
        { size: 10, min: 9, max: 9 },
      ],
      wargear: { [wargear('bolt-pistol')]: 1, [wargear('bolt-rifle')]: 1, [wargear('knives-and-fists')]: 1 },
    }),
  },
  'roster-option': {
    [`${squad}.intercessor-sergeant-bolt-rifle`]: record('Intercessor Sergeant Bolt Rifle', {
      unit: squad,
      carrier: intercessorSquad.sergeant,
      per: 'carrier',
      choose: { min: 0, max: 1 },
      replaces: { [wargear('bolt-rifle')]: 1 },
      choices: [wargear('chainsword'), wargear('hand-flamer'), wargear('plasma-pistol'), wargear('power-weapon')],
    }),
    [`${squad}.intercessor-sergeant-knives-and-fists`]: record('Intercessor Sergeant Knives and Fists', {
      unit: squad,
      carrier: intercessorSquad.sergeant,
      per: 'carrier',
      choose: { min: 0, max: 1 },
      replaces: { [wargear('knives-and-fists')]: 1 },
      choices: [wargear('chainsword'), wargear('power-fist'), wargear('power-weapon'), wargear('thunder-hammer')],
    }),
    [intercessorSquad.wargearOption]: record('Intercessor wargear', {
      unit: squad,
      carrier: intercessorSquad.intercessor,
      per: 'carrier',
      choose: { min: 0, max: 1 },
      choices: [intercessorSquad.grenadeLauncher],
      caps: [{ choices: [intercessorSquad.grenadeLauncher], max: 1, per: { models: 5 } }],
    }),
  },
  wargear: Object.fromEntries(
    [
      ['bolt-pistol', 'Bolt Pistol'],
      ['bolt-rifle', 'Bolt Rifle'],
      ['chainsword', 'Chainsword'],
      ['grenade-launcher', 'Grenade Launcher'],
      ['hand-flamer', 'Hand Flamer'],
      ['knives-and-fists', 'Knives and Fists'],
      ['plasma-pistol', 'Plasma Pistol'],
      ['power-fist', 'Power Fist'],
      ['power-weapon', 'Power Weapon'],
      ['thunder-hammer', 'Thunder Hammer'],
    ].map(([id, name]) => [wargear(id!), record(name!)]),
  ),
}

/** The release's points for those records. */
const seedFactions: Factions = [
  {
    id: spaceMarines.faction,
    detachments: [{ id: gladiusTaskForce.id, dp: 3, enhancements: [] }],
    units: [
      {
        id: squad,
        name: 'Intercessor Squad',
        tiers: [
          {
            copies: { from: 1 },
            costs: [
              { models: 5, points: 85 },
              { models: 10, points: 170 },
            ],
          },
        ],
      },
    ],
  },
]

/** `rows` with each of `added` in place of the row of its ID, and after them where none has it. */
const byId = <T extends { id: string }>(rows: readonly T[], added: readonly T[]) => [
  ...rows.map((row) => added.find((candidate) => candidate.id === row.id) ?? row),
  ...added.filter((candidate) => !rows.some((row) => row.id === candidate.id)),
]

/**
 * The seed with `more` records and points, each in place of the seed's of its ID: the loader reads the first row of an
 * ID, so a row added after the seed's would never be read.
 */
function constructionWith(more: VsOnlyRecords): VsDataConstruction {
  const definitions: Records = { ...seedRecords }
  for (const [kind, records] of Object.entries(more.definitions ?? {})) definitions[kind] = { ...definitions[kind], ...records }
  const factions = seedFactions.map((faction) => {
    const added = more.factions?.find((candidate) => candidate.id === faction.id)
    return added
      ? { ...faction, detachments: byId(faction.detachments, added.detachments), units: byId(faction.units, added.units) }
      : faction
  })
  factions.push(...(more.factions ?? []).filter((added) => !seedFactions.some((faction) => faction.id === added.id)))
  return {
    release: 'vs-only-fixture',
    rulesVersion: { edition: '11th', update: 'MFM 1.7' },
    definitions,
    unavailable: [],
    points: [{ id: VS_ONLY_RULES_VERSION, factions }],
  }
}

/**
 * A snapshot of the seed release with `more` records and points, as one built from VS Data alone is laid out: the
 * pinned `composition.json`, the current rules version's construction file, and a `revision.json` that pins no
 * `definitions`, with no `definitions/` folder. With `rules`, it keeps their summaries and effect blocks too, as
 * materializing compacts a release's rule records (`summaries/<rules version>.json` and `.effects.json`). The caller
 * removes the directory it returns.
 */
export function vsOnlySnapshot(more: VsOnlyRecords = {}): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-only-'))
  fs.copyFileSync(path.resolve('catalogue', CATALOGUE_COMPOSITION_FILE), path.join(directory, CATALOGUE_COMPOSITION_FILE))
  fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ summaries: 'vs-only-fixture' }))
  fs.mkdirSync(path.join(directory, 'summaries'))
  fs.writeFileSync(path.join(directory, 'summaries', `${VS_ONLY_RULES_VERSION}.construction.json`), JSON.stringify(constructionWith(more)))
  if (more.rules?.length) {
    const release = path.join(directory, 'release')
    writeFiles(release, vsDataReleaseFiles(more.rules, 'MFM 1.7'))
    compactVsDataRelease(release, path.join(directory, 'summaries', `${VS_ONLY_RULES_VERSION}.json`))
    fs.rmSync(release, { recursive: true, force: true })
  }
  return directory
}

/**
 * The current rules version as the server's release loader reads it from a snapshot of the seed release, with `more`
 * records and points, and no BSData definitions. A datasheet the frozen ID maps name reads under its saved entry ID;
 * a unit they don't name reads under `vs:<unit id>` (`VS_ONLY_ENTRY`). Its rule records' facts, where `more` gives
 * `rules`, are read by record as a VS pick reads them (`vsRuleRecordsIn`).
 */
export function vsOnlyLoaded(more: VsOnlyRecords = {}): VsLoaded {
  const directory = vsOnlySnapshot(more)
  try {
    const names = frozenNameIn(VS_ONLY_RULES_VERSION)
    const vsRoster = vsRosterDefinitionsIn(directory, names)
    const vsPoints = vsPointsIn(directory, names)
    if (!vsRoster || !vsPoints) throw new Error('the release loader read no VS Data from the fixture snapshot')
    const rules = vsRuleRecordsIn(directory)
    return { vsRoster: rules ? { ...vsRoster, ...rules } : vsRoster, vsPoints }
  } finally {
    // The loader reads the snapshot whole, so nothing reads the directory again.
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

/**
 * `loaded` for the readers still typed by the whole catalogue, as `buildPick` and `vsPickPrices` are: the catalogue the
 * service serves from a snapshot with no BSData tree (`treelessCatalogue`, `loadCatalogue`), so a reader that reaches
 * for a BSData tree finds none and VS Data alone builds the pick. `revision` stands for the catalogue a download or a
 * refresh brings.
 */
export function vsOnlyCatalogue(loaded: VsLoaded = vsOnlyLoaded(), revision = 'vs-only-fixture'): LoadedCatalogue {
  return treelessCatalogue(loaded, revision)
}

/** `vsOnlyCatalogue` with VS Data's stat lines indexed by its own unit IDs, as the release loader indexes every unit it prices. */
export function vsOnlyProfiled(loaded: VsLoaded = vsOnlyLoaded(), revision?: string): LoadedCatalogue {
  return {
    ...vsOnlyCatalogue(loaded, revision),
    vsProfiles: vsProfilesIndex(vsRosterDefinitions(loaded.vsRoster!), {}, null, [], () => undefined),
  }
}

/** `parts` as one set of records, each kind's records joined; a faction's points come from one part alone. */
export function joinedRecords(...parts: VsOnlyRecords[]): VsOnlyRecords {
  const definitions: Records = {}
  for (const part of parts)
    for (const [kind, records] of Object.entries(part.definitions ?? {})) definitions[kind] = { ...definitions[kind], ...records }
  return { definitions, factions: parts.flatMap((part) => part.factions ?? []), rules: parts.flatMap((part) => part.rules ?? []) }
}

const gun = { range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: -1, damage: 1 }
/**
 * The stat line VS Data prints for the Intercessor Squad and the profiles of its Bolt Rifle and Chainsword, which the
 * simulator fields it on (`vsOnlyProfiled`): a unit with no stat line fields no sheet.
 */
export const squadProfileRecords: VsOnlyRecords = {
  definitions: {
    'unit-profile': {
      [`${squad}.line`]: record('Intercessor Squad', {
        unit: squad,
        movement: 6,
        toughness: 4,
        save: 3,
        wounds: 2,
        leadership: 6,
        objectiveControl: 2,
      }),
    },
    'weapon-profile': {
      [wargear('bolt-rifle')]: record('Bolt Rifle', { unit: squad, wargear: wargear('bolt-rifle'), ...gun }),
      [wargear('chainsword')]: record('Chainsword', {
        unit: squad,
        wargear: wargear('chainsword'),
        ...gun,
        range: 'melee',
        attacks: 4,
        armourPenetration: 0,
      }),
    },
  },
}

/** A Captain in Gravis Armour, a CHARACTER whose attachment record leads the Intercessor Squad, and the IDs it reads as. */
export const gravisCaptain = {
  entryId: '152d-fdb1-dfcd-2251',
  unit: 'space-marines.captain-in-gravis-armour',
  boltgun: 'space-marines.captain-in-gravis-armour.master-crafted-boltgun',
} as const

/** A lone CHARACTER's unit record: Imperium Adeptus Astartes infantry, one model, with `keywords` besides. */
export const characterRecord = (name: string, keywords: string[]) =>
  record(name, {
    faction: spaceMarines.faction,
    coreAbilities: [],
    factionKeywords: ['ADEPTUS ASTARTES'],
    keywords: ['IMPERIUM', 'INFANTRY', 'ADEPTUS ASTARTES', ...keywords],
    sizes: [1],
  })

/**
 * The Captain's records, with its stat line and Master-crafted Boltgun, but not its points: a faction's points come from
 * one part (`joinedRecords`), so a test prices it there with `gravisCaptainPoints`.
 */
export const gravisCaptainRecords: VsOnlyRecords = {
  definitions: {
    unit: { [gravisCaptain.unit]: characterRecord('Captain in Gravis Armour', ['CHARACTER', 'GRAVIS', 'CAPTAIN']) },
    model: {
      [`${gravisCaptain.unit}.captain`]: record('Captain in Gravis Armour', {
        unit: gravisCaptain.unit,
        min: 1,
        max: 1,
        wargear: { [gravisCaptain.boltgun]: 1 },
      }),
    },
    wargear: { [gravisCaptain.boltgun]: record('Master-crafted Boltgun') },
    attachment: { [gravisCaptain.unit]: record('Captain in Gravis Armour', { unit: gravisCaptain.unit, leads: [squad] }) },
    'unit-profile': {
      [`${gravisCaptain.unit}.line`]: record('Captain in Gravis Armour', {
        unit: gravisCaptain.unit,
        movement: 5,
        toughness: 6,
        save: 3,
        wounds: 6,
        leadership: 6,
        objectiveControl: 1,
      }),
    },
    'weapon-profile': {
      [gravisCaptain.boltgun]: record('Master-crafted Boltgun', {
        unit: gravisCaptain.unit,
        wargear: gravisCaptain.boltgun,
        ...gun,
        skill: 2,
        damage: 2,
      }),
    },
  },
}

/** The Captain's points, for a test's faction entry. */
export const gravisCaptainPoints = {
  id: gravisCaptain.unit,
  name: 'Captain in Gravis Armour',
  tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }],
}

/**
 * The squad led by its Captain as a battle fields them (`fielded`), and the release after, which renames both their guns
 * (`later`): what the simulator reads of them changes, so a test can tell a frozen read from today's catalogue.
 */
export function ledSquadReleases(): { fielded: LoadedCatalogue; later: LoadedCatalogue } {
  const priced: VsOnlyRecords = { factions: [{ id: spaceMarines.faction, detachments: [], units: [gravisCaptainPoints] }] }
  // A gun is renamed by its wargear record and its profile alike, which name it in different reads.
  const renamed = (records: VsOnlyRecords, id: string, name: string): VsOnlyRecords => ({
    definitions: {
      wargear: { [id]: record(name) },
      'weapon-profile': { [id]: { ...records.definitions!['weapon-profile']![id]!, name } },
    },
  })
  const released = (...more: VsOnlyRecords[]) => vsOnlyLoaded(joinedRecords(squadProfileRecords, gravisCaptainRecords, priced, ...more))
  return {
    fielded: vsOnlyProfiled(released(), 'fielded'),
    later: vsOnlyProfiled(
      released(
        renamed(squadProfileRecords, wargear('bolt-rifle'), 'Bolt Rifle Mk II'),
        renamed(gravisCaptainRecords, gravisCaptain.boltgun, 'Relic Boltgun'),
      ),
      'later',
    ),
  }
}

/** The seed's Intercessor Squad record with `data` over the seed's own. */
export const squadRecordWith = (data: Record<string, unknown>) =>
  record('Intercessor Squad', { ...seedRecords.unit![squad]!.data, ...data })

/** The seed's points with an Intercessor Squad of five at `points`, and of ten at twice that. */
export const squadPricedAt = (points: number): VsOnlyRecords => ({
  factions: [
    {
      id: spaceMarines.faction,
      detachments: [],
      units: [
        {
          id: squad,
          name: 'Intercessor Squad',
          tiers: [
            {
              copies: { from: 1 },
              costs: [
                { models: 5, points },
                { models: 10, points: points * 2 },
              ],
            },
          ],
        },
      ],
    },
  ],
})

/** The Intercessor Squad's own rule, as VS Data publishes it, with a typed CP gain. */
export const squadCommand = `${squad}.squad-command`

/** The seed with the squad holding `squadCommand`, so its datasheet shows the rule and a player can set an alert on it. */
export const squadCommandRecords: VsOnlyRecords = {
  rules: [
    {
      kind: 'ability',
      id: squadCommand,
      aliases: [],
      name: 'Squad Command',
      summary: 'At the start of your Command phase, you gain 1CP.',
      data: {
        facts: {
          format: 'vs-data-facts',
          version: '1',
          fields: { cpGain: { timing: { at: 'phase-start', phase: 'command', turn: 'own' } } },
        },
      },
    },
  ],
  definitions: { unit: { [squad]: squadRecordWith({ abilities: [squadCommand] }) } },
}

/** A player's alert on `squadCommand`, saved under the key the squad's datasheet shows the rule by. */
export const squadCommandAlert: AbilityReminder = {
  key: `datasheet:vs:${squadCommand}`,
  ability: 'Squad Command',
  description: '',
  timings: [{ moment: 'turn-start', phase: null, turn: 'your-turn' }],
}

/** The abilities `pickRecords` puts on the squad: `pick` has the player pick one of `options`, in the order it lists them. */
export const squadPick = { pick: `${squad}.war-rites`, options: [`${squad}.rite-of-iron`, `${squad}.rite-of-ash`] } as const
const pickRule = (id: string, data = {}) => ({ kind: 'ability', id, aliases: [], name: id, summary: 'A rule.', data })

/** The seed with the squad holding a pick and its options, as The Silent King holds Triarch Abilities (`squadPick`). */
export const pickRecords: VsOnlyRecords = {
  rules: [
    pickRule(squadPick.pick, { offers: squadPick.options.map((id) => ({ kind: 'ability', id })) }),
    ...squadPick.options.map((id) => pickRule(id)),
  ],
  definitions: { unit: { [squad]: squadRecordWith({ abilities: [...squadPick.options, squadPick.pick].toSorted() }) } },
}
