/**
 * Seeds only the IDs, names and numbers that building, pricing and checking one squad reads, shaped after the v0.18.23
 * release and read by the server's own release loader; it has no weapon or unit profiles, no ability links and no
 * Gladius rules or Enhancements, so a test that reads those supplies them with `vsOnlyLoaded`, each in place of the
 * seed's of its ID.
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
import { record } from '../core/vsRecord.fixtures'

/** The base of `catalogue/composition.json`, whose release the fixture stands in for. */
export const VS_ONLY_RULES_VERSION = 'mfm-1-7'

/** With the VS Data records the saved IDs read as. */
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

export const gladiusList = {
  catalogueId: spaceMarines.catalogueId,
  detachmentIds: [gladiusTaskForce.detachmentId],
  limit: 2000,
} as const

type Records = VsDataConstruction['definitions']
type Factions = PointsSnapshot['factions']
/** Effect blocks go under `data.facts`, as VS Data publishes them. */
type RuleRecord = Parameters<typeof vsDataReleaseFiles>[0][number]
export type VsOnlyRecords = { definitions?: Records; factions?: Factions; rules?: RuleRecord[] }

const squad = intercessorSquad.unit
const wargear = (name: string) => `${squad}.${name}`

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

/** The points row of a unit bought at one size, at one price for every copy. */
export const pricedUnit = (id: string, name: string, models: number, points: number) => ({
  id,
  name,
  tiers: [{ copies: { from: 1 }, costs: [{ models, points }] }],
})

/** Each added row replaces the one of its ID in place; the rest follow. */
const byId = <T extends { id: string }>(rows: readonly T[], added: readonly T[]) => [
  ...rows.map((row) => added.find((candidate) => candidate.id === row.id) ?? row),
  ...added.filter((candidate) => !rows.some((row) => row.id === candidate.id)),
]

/** The loader reads the first row of an ID, so `more` replaces rows rather than following them. */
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
 * Laid out as a snapshot built from VS Data alone, with no `definitions/` folder and, given `rules`, their summaries
 * and effect blocks; the caller removes the directory it returns.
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
 * A datasheet the frozen ID maps name reads under its saved entry ID, and any other under `vs:<unit id>`
 * (`VS_ONLY_ENTRY`).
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
 * For readers typed by the whole catalogue, such as `buildPick`; `revision` stands for the catalogue a download or a
 * refresh brings.
 */
export function vsOnlyCatalogue(loaded: VsLoaded = vsOnlyLoaded(), revision = 'vs-only-fixture'): LoadedCatalogue {
  return treelessCatalogue(loaded, revision)
}

/** Indexes VS Data's stat lines by its own unit IDs, as the release loader does for every unit it prices. */
export function vsOnlyProfiled(loaded: VsLoaded = vsOnlyLoaded(), revision?: string): LoadedCatalogue {
  return {
    ...vsOnlyCatalogue(loaded, revision),
    vsProfiles: vsProfilesIndex(vsRosterDefinitions(loaded.vsRoster!), {}, null, [], () => undefined),
  }
}

/** `loaded`, which keeps the records of `earlier` for the lists built on them, as the version `earlier`. */
export const withEarlier = <T extends VsLoaded>(loaded: T, earlier: VsLoaded) => ({
  ...loaded,
  vsRosterIn: (version: string) => (version === 'earlier' ? (earlier.vsRoster ?? null) : null),
})

/** Joins each kind's records, but a faction's points come from one part alone. */
export function joinedRecords(...parts: VsOnlyRecords[]): VsOnlyRecords {
  const definitions: Records = {}
  for (const part of parts)
    for (const [kind, records] of Object.entries(part.definitions ?? {})) definitions[kind] = { ...definitions[kind], ...records }
  return { definitions, factions: parts.flatMap((part) => part.factions ?? []), rules: parts.flatMap((part) => part.rules ?? []) }
}

const gun = { range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: -1, damage: 1 }
/** The simulator fields the squad on these (`vsOnlyProfiled`), since a unit with no stat line fields no sheet. */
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

/** Its attachment record leads the Intercessor Squad. */
export const gravisCaptain = {
  entryId: '152d-fdb1-dfcd-2251',
  unit: 'space-marines.captain-in-gravis-armour',
  boltgun: 'space-marines.captain-in-gravis-armour.master-crafted-boltgun',
} as const

/** Imperium Adeptus Astartes infantry, one model, with `keywords` besides. */
export const characterRecord = (name: string, keywords: string[]) =>
  record(name, {
    faction: spaceMarines.faction,
    coreAbilities: [],
    factionKeywords: ['ADEPTUS ASTARTES'],
    keywords: ['IMPERIUM', 'INFANTRY', 'ADEPTUS ASTARTES', ...keywords],
    sizes: [1],
  })

/**
 * Without its points, which come from one part (`joinedRecords`), so a test prices it there with `gravisCaptainPoints`.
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

export const gravisCaptainPoints = pricedUnit(gravisCaptain.unit, 'Captain in Gravis Armour', 1, 90)

/** `later` renames both their guns, so a test can tell a frozen read (`fielded`) from today's catalogue. */
export function ledSquadReleases(): { fielded: LoadedCatalogue; later: LoadedCatalogue } {
  const priced: VsOnlyRecords = { factions: [{ id: spaceMarines.faction, detachments: [], units: [gravisCaptainPoints] }] }
  // The wargear record and the profile both name a gun, in different reads.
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

export const squadRecordWith = (data: Record<string, unknown>) =>
  record('Intercessor Squad', { ...seedRecords.unit![squad]!.data, ...data })

/** Ten models cost twice as much. */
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

/** Has a typed CP gain. */
export const squadCommand = `${squad}.squad-command`

/** The datasheet then shows the rule, so a player can set an alert on it. */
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

/** Saved under the key the squad's datasheet shows the rule by. */
export const squadCommandAlert: AbilityReminder = {
  key: `datasheet:vs:${squadCommand}`,
  ability: 'Squad Command',
  description: '',
  timings: [{ moment: 'turn-start', phase: null, turn: 'your-turn' }],
}

/** `pick` has the player pick one of `options`, in this order. */
export const squadPick = { pick: `${squad}.war-rites`, options: [`${squad}.rite-of-iron`, `${squad}.rite-of-ash`] } as const
const pickRule = (id: string, data = {}) => ({ kind: 'ability', id, aliases: [], name: id, summary: 'A rule.', data })

/** As The Silent King holds Triarch Abilities. */
export const pickRecords: VsOnlyRecords = {
  rules: [
    pickRule(squadPick.pick, { offers: squadPick.options.map((id) => ({ kind: 'ability', id })) }),
    ...squadPick.options.map((id) => pickRule(id)),
  ],
  definitions: { unit: { [squad]: squadRecordWith({ abilities: [...squadPick.options, squadPick.pick].toSorted() }) } },
}
