import { COMMAND_PHASE_CP, FIXED_SECONDARIES, NEW_ORDERS, PAINTED_ARMY_POINTS } from '../core/battle'
import { BATTLE_ROUNDS } from '../core/battlePhases'
import { KEYWORD_RECORD_KINDS } from '../core/datasheet'
import { summaryBlocks } from '../core/summaryMarkdown'
import { type VsDataConstruction, type VsDataDefinitions, vsDataConstructionSchema, vsDataDefinitions } from '../core/vsDataConstruction'
import { abilityKey } from '../shared/vsDataAbilities'
import { statedOption, vsOptionStatements } from '../shared/vsDataOptionLimits'
import { servedOptions } from '../shared/vsDataServedOptions'
import {
  EFFECT_BLOCKS,
  triggeredBattleShockBlock,
  untriggeringBattleShockBlock,
  type VsDataEffectsFile,
  vsDataEffectBlocksSchema,
  vsDataEffectsPath,
} from '../shared/vsDataEffects'
import { hash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import {
  vsDataAttributionSchema,
  vsDataCitationSchema,
  vsDataSourceSchema,
  vsDataMissionPackSchema,
  type VsDataMissionPack,
  vsDataObjectiveSetupSchema,
  vsDataTerrainSchema,
  type VsDataCoreRule,
  type VsDataDetachment,
  type VsDataStratagem,
  vsDataStratagemSchema,
  type VsDataSummariesFile,
  type VsDataNames,
  type VsDataUnit,
  vsDataEdition,
  vsDataKey,
  type VsDataRulesVersion,
  type VsDataBaseSize,
  vsDataBaseSizeSchema,
  vsDataUnitSchema,
  stratagemPartsSchema,
} from '../shared/vsData'

const fileSchema = z.object({ path: z.string().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/) })
const manifestSchema = z.object({
  formatVersion: z.literal(1),
  release: z.string(),
  rulesVersion: z.object({ edition: z.string(), update: z.string() }),
  identity: fileSchema,
  localisation: z.array(fileSchema.extend({ language: z.string() })).default([]),
  schemas: z.array(fileSchema),
  categories: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['complete', 'partial', 'retained']),
      sources: z.array(z.object({ revision: z.string().optional() })),
      records: z.array(fileSchema.extend({ kind: z.string(), id: z.string() })),
    }),
  ),
})
export type VsDataManifest = z.infer<typeof manifestSchema>

const refSchema = z.object({ kind: z.string().min(1), id: z.string().min(1) })
const identitySchema = z.object({
  entries: z.array(
    refSchema.extend({
      name: z.string().optional(),
      aliases: z.array(z.string()).optional(),
      retired: z.unknown().optional(),
      absent: z.literal(true).optional(),
      references: z.array(refSchema).optional(),
    }),
  ),
})
type IdentityEntry = z.infer<typeof identitySchema>['entries'][number]
const recordSchema = refSchema.extend({
  rulesVersion: z.object({ update: z.string() }),
  attribution: vsDataAttributionSchema.optional(),
  source: vsDataSourceSchema.optional(),
  data: z.object({
    summary: z.string().min(1),
    citations: z.array(vsDataCitationSchema).optional(),
    provisional: z.boolean().optional(),
    summarySpans: z
      .array(z.object({ start: z.number().int(), end: z.number().int(), bold: z.literal(true).optional(), target: refSchema.optional() }))
      .optional(),
    interpretation: z.array(z.object({ question: z.string() })).optional(),
    parts: stratagemPartsSchema.optional(),
    ruleType: z.string().optional(),
    detachment: z.object({ id: z.string() }).optional(),
    cp: z.number().int().optional(),
    stratagem: z.unknown().optional(),
    facts: z.unknown().optional(),
  }),
})
const typedStratagemSchema = z.object({
  phases: z.array(z.string()),
  turn: z.string(),
  windows: z.unknown().optional(),
  type: z.string().optional(),
})
/** Only versioned facts are typed; the unversioned format is a draft reading. */
const factsSchema = z.object({
  format: z.literal('vs-data-facts'),
  fields: z.object({ stratagem: z.object({ limit: z.string().optional() }).optional() }),
})
const effectFactsSchema = z.object({
  format: z.literal('vs-data-facts'),
  version: z.literal('1'),
  fields: z.record(z.string(), z.unknown()),
})
const packRecordSchema = z.object({
  kind: z.literal('mission-pack'),
  rulesVersion: z.object({ update: z.string() }),
  data: vsDataMissionPackSchema,
})
const objectiveLayoutSetupSchema = vsDataObjectiveSetupSchema.omit({ source: true }).extend({ page: z.string() })
const objectiveSetupRecordSchema = z.object({
  formatVersion: z.literal(1),
  kind: z.literal('mission-objective-setup'),
  id: z.string(),
  rulesVersion: z.object({ edition: z.string(), update: z.string() }),
  source: vsDataSourceSchema,
  data: z.object({ layouts: z.record(z.string(), objectiveLayoutSetupSchema.optional().catch(undefined)) }),
})
const terrainRecordSchema = z.object({ rulesVersion: z.object({ update: z.string() }), data: vsDataTerrainSchema })

/** A record with words of its own to show: not one VS Data holds back as `{ "unresolved": … }`, nor one, such as a mission card, complete without its own text. */
const hasSummary = (record: unknown) => typeof (record as { data?: { summary?: unknown } } | null)?.data?.summary === 'string'

const MANIFEST = 'manifest.json'
/** The categories whose records are rule summaries; others, such as datasheets, hold data Praetorium reads elsewhere. */
const SUMMARY_CATEGORIES = new Set(['rules-reference', 'mission-rules'])
const MISSION_PACKS = 'mission-packs'
const MISSION_OBJECTIVES = 'mission-objectives'
const TERRAIN = 'terrain'
const STRATAGEM_RULE_TYPES = new Set(['stratagem', 'core-stratagem'])
const KEYWORD_KINDS: ReadonlySet<string> = new Set(KEYWORD_RECORD_KINDS)
const IDENTITY = 'identity.json'

/** The release's manifest, or null where the folder holds no VS Data catalogue release. */
export function readVsDataManifest(directory: string): VsDataManifest | null {
  const file = path.join(directory, MANIFEST)
  if (!fs.existsSync(file)) return null
  const parsed = manifestSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')))
  return parsed.success ? parsed.data : null
}

/**
 * What is wrong with an unpacked VS Data catalogue release, as its own `verify` checks it: exactly the
 * files the manifest lists, each with its SHA-256, every record at the path its kind and ID give, and
 * categories and records in order. Like `verify`, it does not validate the records again.
 */
export function vsDataReleaseErrors(directory: string): string[] {
  const errors: string[] = []
  const present = new Set<string>()
  for (const entry of fs.readdirSync(directory, { withFileTypes: true, recursive: true })) {
    const file = path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')
    if (entry.isFile()) present.add(file)
    else if (!entry.isDirectory()) errors.push(`${file}: not a regular file`)
  }
  if (!present.delete(MANIFEST)) return [...errors, `${MANIFEST}: missing`]
  const manifest = readVsDataManifest(directory)
  if (!manifest) return [...errors, `${MANIFEST}: not a VS Data catalogue release`]
  if (manifest.identity.path !== IDENTITY) errors.push(`/identity/path must be ${IDENTITY}`)
  const listed = [...manifest.schemas, manifest.identity, ...manifest.localisation]
  manifest.categories.forEach((category, at) => {
    if (at > 0 && manifest.categories[at - 1]!.name >= category.name) errors.push(`/categories/${at} is not in ascending name order`)
    if (category.status === 'retained') {
      if (category.records.length) errors.push(`/categories/${at} is retained but lists records`)
      category.sources.forEach((source, step) => {
        if (!source.revision) errors.push(`/categories/${at}/sources/${step} is missing the retained revision`)
      })
    }
    category.records.forEach((record, step) => {
      const expected = `records/${category.name}/${record.kind}/${record.id}.json`
      if (record.path !== expected) errors.push(`/categories/${at}/records/${step}/path must be ${expected}`)
      const previous = category.records[step - 1]
      if (previous && vsDataKey(previous) >= vsDataKey(record)) errors.push(`/categories/${at}/records/${step} is not in ascending order`)
      listed.push(record)
    })
  })
  for (const { path: file, sha256 } of listed) {
    if (!present.delete(file)) errors.push(`${file}: missing`)
    else if (hash('sha256', fs.readFileSync(path.join(directory, file))) !== sha256) errors.push(`${file}: checksum mismatch`)
  }
  errors.push(...[...present].map((file) => `${file}: not listed in the manifest`))
  return errors.sort()
}

/**
 * Refuses a VS Data release that fails verification, or that describes an MFM no rules version here
 * plays: its summaries would show on cards printing other rules.
 */
export function checkVsDataRelease(directory: string, editions: readonly { id: string; name: string }[]) {
  const errors = vsDataReleaseErrors(directory)
  if (errors.length) throw new Error(`VS Data release failed verification:\n${errors.join('\n')}`)
  const { rulesVersion } = readVsDataManifest(directory)!
  const edition = vsDataEdition(rulesVersion, editions)
  if (!edition) throw new Error(`VS Data release describes ${describe(rulesVersion)}, which no rules version plays`)
  return edition
}

/**
 * The retired release line a pinned earlier VS Data release, once verified, is kept for: one describing an MFM no rules
 * version here plays any more, named by its tag (`rules-<line>-v<version>`), whose construction file alone keeps the
 * saved picks holding its VS IDs readable. Null where a rules version plays the release, which `checkVsDataRelease`
 * then matches; a release no tag names, or whose line a rules version names, is refused as that refuses it.
 */
export function retiredVsDataLine(directory: string, editions: readonly { id: string; name: string }[], release: string) {
  const errors = vsDataReleaseErrors(directory)
  if (errors.length) throw new Error(`VS Data release failed verification:\n${errors.join('\n')}`)
  const { rulesVersion } = readVsDataManifest(directory)!
  if (vsDataEdition(rulesVersion, editions)) return null
  const line = /^rules-([a-z0-9]+(?:-[a-z0-9]+)*)-v\d+\.\d+\.\d+$/.exec(release)?.[1]
  if (!line || editions.some((edition) => edition.id === line))
    throw new Error(`VS Data release describes ${describe(rulesVersion)}, which no rules version plays`)
  return line
}

/** A Stratagem record's typed facts, or none for any other record; the limit is read only from versioned facts. */
function stratagemOf(
  { kind, id, data }: z.infer<typeof recordSchema>,
  identity: readonly { kind: string; id: string; name?: string }[],
): VsDataStratagem[] {
  const stratagem = typedStratagemSchema.safeParse(data.stratagem)
  if (kind !== 'ability' || !data.ruleType || !STRATAGEM_RULE_TYPES.has(data.ruleType) || data.cp === undefined || !stratagem.success)
    return []
  const name = identity.find((entry) => entry.kind === kind && entry.id === id)?.name
  const core = data.ruleType === 'core-stratagem'
  const detachment = core ? null : (identity.find((entry) => entry.kind === 'detachment' && entry.id === data.detachment?.id)?.name ?? null)
  const facts = factsSchema.safeParse(data.facts)
  const parsed = vsDataStratagemSchema.safeParse({
    id,
    name,
    detachment,
    cp: data.cp,
    phases: stratagem.data.phases,
    turn: stratagem.data.turn,
    ...(stratagem.data.windows ? { windows: stratagem.data.windows } : {}),
    type: stratagem.data.type ?? null,
    limit: (facts.success && facts.data.fields.stratagem?.limit) || null,
  })
  return parsed.success && (core || detachment) ? [parsed.data] : []
}

const unitDataSchema = z.object({
  sizes: z.array(z.number().int()).default([]),
  optionGroups: z
    .array(
      z.object({
        max: z.number().int(),
        per: z.union([z.literal('carrier'), z.object({ models: z.number().int() })]).nullish(),
        options: z.array(z.object({ option: z.string(), choices: z.array(z.string()).optional() })),
      }),
    )
    .optional(),
  defaults: z.record(z.string(), z.record(z.string(), z.number().int())).optional(),
  defaultModels: z.record(z.string(), z.number().int()).optional(),
})
const modelDataSchema = z.object({
  unit: z.string(),
  min: z.number().int(),
  max: z.number().int(),
  wargear: z.record(z.string(), z.number().int()).default({}),
})
const optionDataSchema = z.object({
  unit: z.string(),
  carrier: z.string().optional(),
  per: z.union([z.literal('carrier'), z.object({ models: z.number().int() })]).nullish(),
  choose: z.object({ min: z.number().int(), max: z.number().int() }),
  choices: z.array(z.string()),
  replaces: z.record(z.string(), z.number().int()).optional(),
  caps: z
    .array(
      z.object({
        choices: z.array(z.string()),
        max: z.number().int(),
        per: z.union([z.literal('carrier'), z.object({ models: z.number().int() })]).nullish(),
      }),
    )
    .optional(),
})
const invulnerableSaveSchema = z.object({
  roll: z.number().int(),
  against: z.enum(['ranged', 'melee']).optional(),
  conditional: z.literal(true).optional(),
  summary: z.string().optional(),
})
// A profile can hold several saves, as Wyches' against ranged attacks and against melee ones.
const unitProfileDataSchema = z.object({
  unit: z.string(),
  models: z.array(z.string()).optional(),
  baseSize: z.unknown().optional(),
  gaps: z.array(z.object({ field: z.string(), reason: z.string() })).optional(),
  invulnerableSave: z.union([invulnerableSaveSchema, z.array(invulnerableSaveSchema)]).optional(),
})
const transportDataSchema = z.object({
  unit: z.string(),
  capacity: vsDataUnitSchema.shape.transport.unwrap().omit({ firingDeck: true }).optional(),
  firingDeck: z.number().int().optional(),
})

/**
 * Each unit's datasheet data from the release's roster definitions and transport facts, with its models and wargear
 * named, and no field a datasheet does not show, then each other unit the identity aliases to a BSData entry, as a
 * Crucible datasheet has only its abilities, so a datasheet finds its unit and that unit's abilities.
 */
function compactUnits(
  manifest: VsDataManifest,
  read: (name: string) => unknown,
  identity: readonly { kind: string; id: string; name?: string; aliases?: readonly string[]; retired?: unknown }[],
  definitions: VsDataDefinitions,
) {
  // Records of different kinds can share an ID, as a weapon's wargear and its profile do, so each is named by its own
  // kind's entry, and by the ID's other entries only where its kind has none.
  const names = new Map(identity.map((entry) => [`${entry.kind}:${entry.id}`, entry.name]))
  const anyKind = new Map(identity.map((entry) => [entry.id, entry.name]))
  const named = (kind: 'model' | 'wargear' | 'unit-profile') => (id: string) => names.get(`${kind}:${id}`) ?? anyKind.get(id) ?? id
  const model = named('model')
  const wargear = named('wargear')
  const counted = (counts: Record<string, number>, name: (id: string) => string) =>
    Object.entries(counts).map(([id, count]) => [name(id), count] as [string, number])
  const recordsOf = (category: string, kind: string) =>
    (manifest.categories.find((candidate) => candidate.name === category)?.records ?? [])
      .filter((entry) => entry.path.split('/')[2] === kind)
      .map((entry) => read(entry.path) as { id: string; rulesVersion?: { update?: string }; source?: unknown; data: unknown })
      .filter((record) => record.rulesVersion?.update === manifest.rulesVersion.update)
  const units: Record<string, VsDataUnit> = {}
  const unitOf = (id: string) => (units[id] ??= { sizes: [], models: [], options: [] })
  const unitData = recordsOf('rosters', 'unit').map((record) => ({ id: record.id, data: unitDataSchema.parse(record.data) }))
  for (const { id, data } of unitData) {
    unitOf(id).sizes = data.sizes
    if (data.defaultModels) unitOf(id).defaultModels = counted(data.defaultModels, model)
  }
  for (const record of recordsOf('rosters', 'model')) {
    const data = modelDataSchema.parse(record.data)
    unitOf(data.unit).models.push({ name: model(record.id), min: data.min, max: data.max, wargear: counted(data.wargear, wargear) })
  }
  // Each unit's options together, in the release's order, so each is named and limited as its own unit's records say.
  const optionRecords = new Map<string, { id: string; data: z.infer<typeof optionDataSchema> }[]>()
  for (const record of recordsOf('rosters', 'roster-option')) {
    const data = optionDataSchema.parse(record.data)
    optionRecords.set(data.unit, [...(optionRecords.get(data.unit) ?? []), { id: record.id, data }])
  }
  const unitDataById = new Map(unitData.map(({ id, data }) => [id, data]))
  // Each option words its limits as agents read them (`vsOptionStatements`), which the served caps alone leave out, and
  // still says each limit it shares in full, for a client older than `sharedLimits`.
  for (const [unit, records] of optionRecords) {
    const { options: statements, shared } = vsOptionStatements(definitions, unit)
    unitOf(unit).options = servedOptions(records, unitDataById.get(unit), { model, wargear }).map((option, at) => {
      const statement = statements.get(records[at]!.id)
      return statement ? { ...option, ...statedOption(statement, true) } : option
    })
    if (shared.length) unitOf(unit).sharedLimits = shared
  }
  // A condition's summary is kept as the profile's own record, so it is served and withheld as any other summary is.
  const conditions: { kind: string; id: string; summary: string; source?: z.infer<typeof vsDataSourceSchema> }[] = []
  for (const record of recordsOf('profiles', 'unit-profile')) {
    const { unit, models, baseSize, gaps, invulnerableSave } = unitProfileDataSchema.parse(record.data)
    // A base no official source prints, or one in a form this reader does not know, is shown as none, which leaves the
    // whole unit to its fallback; another gap leaves the stat line out.
    const typed = baseSize === undefined ? null : vsDataBaseSizeSchema.safeParse(baseSize)
    const size = typed?.success ? namedBase(typed.data, { model, wargear }) : null
    if (typed || gaps?.some((gap) => gap.field === 'baseSize' && gap.reason === 'no-source'))
      unitOf(unit).bases = [...(unitOf(unit).bases ?? []), { ...(models ? { models: models.map(model) } : {}), size }]
    const saves = invulnerableSave === undefined ? [] : [invulnerableSave].flat()
    for (const [at, save] of saves.entries()) {
      // Each condition is its own record, named by the profile and, where it holds several, the save's place.
      const condition = saves.length > 1 ? `${record.id}#${at}` : record.id
      unitOf(unit).invulnerableSaves = [
        ...(unitOf(unit).invulnerableSaves ?? []),
        {
          profile: record.id,
          ...(record.id !== unit ? { model: named('unit-profile')(record.id) } : {}),
          roll: save.roll,
          ...(save.against ? { against: save.against } : {}),
          ...(save.conditional ? { conditional: true as const } : {}),
          ...(save.summary ? { condition } : {}),
        },
      ]
      // The condition's summary keeps the official source its profile was checked against.
      const source = vsDataSourceSchema.safeParse(record.source)
      if (save.summary)
        conditions.push({ kind: 'unit-profile', id: condition, summary: save.summary, ...(source.success ? { source: source.data } : {}) })
    }
  }
  for (const record of recordsOf('profiles', 'transport-profile')) {
    const data = transportDataSchema.parse(record.data)
    const whenEquipped = data.capacity?.whenEquipped?.map((condition) => ({
      ...(condition.wargear ? { wargear: wargear(condition.wargear) } : {}),
      ...(condition.model ? { model: model(condition.model) } : {}),
      pool: condition.pool,
    }))
    if (data.capacity || data.firingDeck !== undefined)
      unitOf(data.unit).transport = {
        ...data.capacity,
        ...(whenEquipped ? { whenEquipped } : {}),
        ...(data.firingDeck !== undefined ? { firingDeck: data.firingDeck } : {}),
      }
  }
  for (const entry of identity)
    if (entry.kind === 'unit' && !entry.retired && entry.aliases?.some((alias) => alias.startsWith('bsdata.'))) unitOf(entry.id)
  return { units, conditions }
}

const coreRuleDataSchema = z.object({
  document: z.string(),
  section: z.string().optional(),
  ruleNumber: z.string().optional(),
  parent: refSchema.optional(),
  order: z.number().int(),
  anchor: z.string(),
  stratagem: refSchema.optional(),
})

/** Each rule of the release's rules documents, with what a page needs to place and address it. */
function coreRulesOf(
  manifest: VsDataManifest,
  read: (name: string) => unknown,
  identity: readonly { kind: string; id: string; name?: string }[],
): VsDataCoreRule[] {
  const names = new Map(identity.flatMap((entry) => (entry.kind === 'core-rule' && entry.name ? [[entry.id, entry.name] as const] : [])))
  return manifest.categories
    .flatMap((category) => category.records)
    .filter((entry) => entry.path.split('/')[2] === 'core-rule')
    .map((entry) => read(entry.path) as { id: string; rulesVersion?: { update?: string }; data: unknown })
    .filter((record) => record.rulesVersion?.update === manifest.rulesVersion.update)
    .flatMap((record) => {
      const name = names.get(record.id)
      const data = coreRuleDataSchema.safeParse(record.data)
      return name && data.success
        ? [
            {
              id: record.id,
              name,
              document: data.data.document,
              section: data.data.section ?? null,
              number: data.data.ruleNumber ?? null,
              parent: data.data.parent?.id ?? null,
              order: data.data.order,
              anchor: data.data.anchor,
              stratagem: data.data.stratagem?.id ?? null,
            },
          ]
        : []
    })
}

/** A typed base with the models and wargear it names by their names, as a datasheet prints them. */
function namedBase<T extends VsDataBaseSize>(size: T, named: Record<'model' | 'wargear', (id: string) => string>): T {
  if (typeof size !== 'object') return size
  return Object.fromEntries(
    Object.entries(size).map(([key, value]) => [
      key,
      key === 'models' || key === 'wargear'
        ? (value as string[]).map(key === 'models' ? named.model : named.wargear)
        : Array.isArray(value)
          ? value.map((part) => namedBase(part, named))
          : value && typeof value === 'object'
            ? namedBase(value as VsDataBaseSize, named)
            : value,
    ]),
  ) as T
}

const detachmentDataSchema = z.object({
  absent: z.literal(true).optional(),
  stratagems: z.array(z.string()).default([]),
  stratagemsUnlisted: z.array(z.string()).default([]),
  enhancements: z.array(z.string()).default([]),
  enhancementsUnlisted: z.array(z.string()).default([]),
})

/**
 * Each Detachment the release's roster records list for its rules version, named, with what its build prints, then each
 * the identity marks absent from that build, which has no roster record.
 */
function detachmentsOf(
  manifest: VsDataManifest,
  read: (name: string) => unknown,
  identity: readonly { kind: string; id: string; name?: string; absent?: true }[],
): VsDataDetachment[] {
  const names = new Map(identity.flatMap((entry) => (entry.kind === 'detachment' && entry.name ? [[entry.id, entry.name] as const] : [])))
  const absent = identity.flatMap((entry) =>
    entry.kind === 'detachment' && entry.absent && entry.name
      ? [{ name: entry.name, ...detachmentDataSchema.parse({ absent: true }) }]
      : [],
  )
  const listed = (manifest.categories.find((category) => category.name === 'rosters')?.records ?? [])
    .filter((entry) => entry.path.split('/')[2] === 'detachment')
    .map((entry) => read(entry.path) as { id: string; rulesVersion?: { update?: string }; data: unknown })
    .filter((record) => record.rulesVersion?.update === manifest.rulesVersion.update)
    .flatMap((record) => {
      const name = names.get(record.id)
      const lists = detachmentDataSchema.safeParse(record.data)
      return name && lists.success ? [{ name, ...lists.data }] : []
    })
  return [...listed, ...absent]
}

/**
 * Each datasheet and ability the identity marks absent from this rules version, by BSData ids: the profile's where the
 * ability has a BSData alias, and otherwise its `abilityKey`, as several absent rows sharing one alias keep none.
 */
function absentAbilitiesOf(
  identity: readonly {
    kind: string
    id: string
    name?: string
    aliases?: readonly string[]
    absent?: true
    references?: readonly { kind: string; id: string }[]
  }[],
) {
  const bsdata = (aliases: readonly string[] | undefined) =>
    (aliases ?? []).flatMap((alias) => (alias.startsWith('bsdata.') ? [alias.slice('bsdata.'.length).replaceAll('.', '-')] : []))
  const unitAliases = new Map(identity.flatMap((entry) => (entry.kind === 'unit' ? [[entry.id, bsdata(entry.aliases)] as const] : [])))
  const profiles: [string, string][] = []
  const names: [string, string][] = []
  const detachments: [string, string][] = []
  for (const entry of identity) {
    if (entry.kind !== 'ability' || !entry.absent) continue
    const own = bsdata(entry.aliases)
    // A Detachment's rule is hidden under that Detachment, by the VS Data id it names it by.
    if (entry.name)
      for (const reference of entry.references ?? [])
        if (reference.kind === 'detachment') detachments.push([reference.id, abilityKey(entry.name)])
    for (const reference of entry.references ?? [])
      for (const datasheet of reference.kind === 'unit' ? (unitAliases.get(reference.id) ?? []) : []) {
        if (own.length) profiles.push(...own.map((profile): [string, string] => [datasheet, profile]))
        else if (entry.name) names.push([datasheet, abilityKey(entry.name)])
      }
  }
  return { profiles, names, detachments }
}

const localisationSchema = z.object({
  entries: z.array(
    refSchema.extend({
      display: z.string().optional(),
      aliases: z.array(z.object({ name: z.string() })).optional(),
    }),
  ),
})

/**
 * Every spelling the release's localisation gives each faction, Detachment, Enhancement and unit, and each model and
 * piece of wargear of a unit, the identity's English name first; an entity no language spells otherwise is left out.
 */
function namesOf(
  manifest: VsDataManifest,
  read: (name: string) => unknown,
  identity: readonly IdentityEntry[],
  dispositions: readonly { id: string; name: string }[],
): VsDataNames {
  const spellings = new Map<string, string[]>()
  for (const { path: file } of manifest.localisation)
    for (const entry of localisationSchema.parse(read(file)).entries) {
      const names = spellings.get(vsDataKey(entry)) ?? []
      // A spelling ending in a full stop, as some Kill Team models' Spanish and Italian names, reads as the card's sentence.
      names.push(
        ...[entry.display, ...(entry.aliases ?? []).map((alias) => alias.name)].filter(
          (name): name is string => name !== undefined && !name.endsWith('.'),
        ),
      )
      spellings.set(vsDataKey(entry), names)
    }
  const named = (entry: { kind: string; id: string; name?: string }) =>
    entry.name ? [...new Set([entry.name, ...(spellings.get(vsDataKey(entry)) ?? [])])] : []
  const spelled = (entry: { kind: string; id: string; name?: string }) => {
    const names = named(entry)
    return names.length > 1 ? [names] : []
  }
  const current = identity.filter((entry) => !entry.retired && !entry.absent)
  const refers = (entry: IdentityEntry, kind: string) => (entry.references ?? []).filter((reference) => reference.kind === kind)
  // A unit's pieces are its models and the wargear they carry or its options offer, which VS Data names under the unit.
  const pieces = new Map<string, IdentityEntry[]>()
  const hold = (unit: string, piece: IdentityEntry | undefined) => {
    if (piece && !pieces.get(unit)?.includes(piece)) pieces.set(unit, [...(pieces.get(unit) ?? []), piece])
  }
  const byKey = new Map(current.map((entry) => [vsDataKey(entry), entry]))
  const units = new Set(current.flatMap((entry) => (entry.kind === 'unit' ? [entry.id] : [])))
  for (const entry of current) {
    if (entry.kind !== 'model' && entry.kind !== 'roster-option' && entry.kind !== 'wargear') continue
    const owners = [...refers(entry, 'unit').map(({ id }) => id), entry.id.slice(0, entry.id.lastIndexOf('.'))].filter((id) =>
      units.has(id),
    )
    for (const unit of owners) {
      if (entry.kind !== 'roster-option') hold(unit, entry)
      for (const { id } of refers(entry, 'wargear')) hold(unit, byKey.get(`wargear:${id}`))
    }
  }
  const enhancements = new Set(
    current.flatMap((entry) => (entry.kind === 'detachment' ? refers(entry, 'ability').map(({ id }) => id) : [])),
  )
  const ofKind = (kind: string, wanted: (entry: IdentityEntry) => boolean = () => true) =>
    current.filter((entry) => entry.kind === kind && wanted(entry)).flatMap(spelled)
  // Every unit and Detachment keeps its English name, which reads a list by its ID where BSData spells it otherwise.
  const byId = (kind: string) =>
    Object.fromEntries(current.flatMap((entry) => (entry.kind === kind && entry.name ? [[entry.id, named(entry)] as const] : [])))
  return {
    factions: ofKind('faction'),
    detachments: byId('detachment'),
    enhancements: ofKind('ability', (entry) => enhancements.has(entry.id)),
    dispositions: dispositions.flatMap(({ id, name }) => spelled({ kind: 'disposition', id, name })),
    units: Object.fromEntries(
      Object.entries(byId('unit')).map(([id, name]) => [id, { name, pieces: (pieces.get(id) ?? []).flatMap(spelled) }] as const),
    ),
    abilities: Object.fromEntries(
      current.flatMap((entry) => (entry.kind === 'ability' && !entry.absent && entry.name ? [[entry.id, entry.name] as const] : [])),
    ),
  }
}

const describe = ({ edition, update }: VsDataRulesVersion) => `${edition} ${update}`

/**
 * Each record's effect blocks by `kind:id`, summarized or not, its rules named by the names the rules print, which is how
 * Praetorium finds them. A record whose facts are in the unversioned format has no typed blocks.
 */
const RECORD_FIELDS = new Set(['detail', 'stratagem', 'enhancement', 'award'])
const keywordSchema = z.string().min(1)
/**
 * The two conditions a record states only in its `detail`, which compaction otherwise drops: the Army Faction its rule
 * holds under alone (`armyFaction`, or `condition.armyFaction` as the Towering Example records state it), and the Faction
 * keyword it gives units in place of their own (`replace`'s keys, `replacementFactionKeyword`), as Cults of the Dark Gods.
 */
function detailConditionsOf(detail: unknown) {
  if (!detail || typeof detail !== 'object') return {}
  const fields = detail as Record<string, unknown>
  const condition = fields.condition && typeof fields.condition === 'object' ? (fields.condition as Record<string, unknown>) : {}
  const armyFaction = keywordSchema.safeParse(fields.armyFaction ?? condition.armyFaction)
  const replaced = z.record(keywordSchema, z.unknown()).safeParse(fields.replace)
  const keyword = keywordSchema.safeParse(fields.replacementFactionKeyword)
  return {
    ...(armyFaction.success ? { armyFaction: armyFaction.data } : {}),
    ...(replaced.success && keyword.success && Object.keys(replaced.data).length
      ? { factionReplacement: { units: Object.keys(replaced.data), keyword: keyword.data } }
      : {}),
  }
}
const carriesSchema = z.object({ kind: z.literal('carries'), wargear: z.array(z.string()) })
/** A combat block with each `carries` condition naming its wargear beside their IDs, for a choice no loadout settles. */
function withWargearNames(value: unknown, nameOf: (id: string) => string | undefined): unknown {
  if (Array.isArray(value)) return value.map((item) => withWargearNames(item, nameOf))
  if (!value || typeof value !== 'object') return value
  const carries = carriesSchema.safeParse(value)
  if (carries.success) return { ...value, names: carries.data.wargear.map((id) => nameOf(id) ?? id) }
  return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, withWargearNames(held, nameOf)]))
}

const pickedRulesSchema = z.looseObject({ picks: z.array(z.looseObject({ rule: refSchema })) })
/** A Stratagem's facts whose When VS Data types, its `after` too where it has one, as one an untriggered Battle-shock entry may take. */
const typedWhenSchema = z.object({ when: z.object({ at: z.string().min(1), after: z.string().min(1).optional() }) })
function effectsOf(released: readonly unknown[], update: string, identity: readonly z.infer<typeof identitySchema>['entries'][number][]) {
  const names = new Map(identity.flatMap((entry) => (entry.name ? [[vsDataKey(entry), entry.name] as const] : [])))
  const effects: VsDataEffectsFile['effects'] = {}
  for (const record of released) {
    const parsed = refSchema
      .extend({ rulesVersion: z.object({ update: z.string() }), data: z.object({ facts: z.unknown().optional() }) })
      .safeParse(record)
    const facts = parsed.success && parsed.data.rulesVersion.update === update ? effectFactsSchema.safeParse(parsed.data.data.facts) : null
    if (!facts?.success) continue
    const blocks: Record<string, unknown> = Object.fromEntries(
      EFFECT_BLOCKS.flatMap((block) => (block in facts.data.fields ? [[block, facts.data.fields[block]]] : [])),
    )
    // A field Praetorium does not know is kept as a marker rather than dropped, so a rule that also states, say, a
    // reserves block is not read as acting only outside a fight (`actsOutsideCombat`). `detail` is its summary's words,
    // and `stratagem`, `enhancement` and `award` type the record itself, which other readers take, never an effect.
    const unread = Object.keys(facts.data.fields).filter(
      (field) => !RECORD_FIELDS.has(field) && !(EFFECT_BLOCKS as readonly string[]).includes(field),
    )
    if (unread.length) blocks.unread = unread
    Object.assign(blocks, detailConditionsOf(facts.data.fields.detail))
    if (!Object.keys(blocks).length) continue
    const references = z.array(refSchema).optional().parse(blocks.references)
    if (references) blocks.references = [...new Set(references.flatMap((reference) => names.get(vsDataKey(reference)) ?? []))]
    // A pick names the rule whose options it gives as a reference does, so a reader matches it to that rule by name; one
    // the identity names no rule for keeps its key, which matches none.
    const picks = pickedRulesSchema.safeParse(blocks.options)
    if (picks.success)
      blocks.options = {
        ...picks.data,
        picks: picks.data.picks.map((pick) => ({ ...pick, rule: names.get(vsDataKey(pick.rule)) ?? vsDataKey(pick.rule) })),
      }
    if (blocks.combat) blocks.combat = withWargearNames(blocks.combat, (id) => names.get(vsDataKey({ kind: 'wargear', id })))
    // A Battle-shock entry may leave out its trigger only on a Stratagem whose When VS Data types, as it takes that When.
    // A test for the unit the When names needs the event, its `after`, that names it.
    const when = typedWhenSchema.safeParse(facts.data.fields.stratagem)
    const battleShockBlock = !when.success
      ? triggeredBattleShockBlock
      : when.data.when.after === undefined
        ? untriggeringBattleShockBlock
        : vsDataEffectBlocksSchema.shape.battleShock
    // A block Praetorium cannot read, as one holding a field it does not know, is held back as VS Data holds back its own.
    // An attachment block giving a role it cannot read stops the release instead: holding it back would drop a host or
    // read it in the wrong role, where legality places a role only on a list of units alone.
    for (const block of EFFECT_BLOCKS) {
      if (!(block in blocks)) continue
      const read = (block === 'battleShock' ? battleShockBlock : vsDataEffectBlocksSchema.shape[block]).safeParse(blocks[block])
      if (read.success) continue
      if (block === 'attachment' && typeof blocks[block] === 'object' && blocks[block] !== null && 'role' in blocks[block])
        throw new Error(
          `${vsDataKey(parsed.data!)}: its attachment block gives a role Praetorium cannot place (${read.error.issues.map((issue) => issue.message).join('; ')})`,
        )
      blocks[block] = { unresolved: `Praetorium cannot read this ${block} block` }
    }
    effects[vsDataKey(parsed.data!)] = blocks
  }
  return effects
}

/**
 * Reduces a verified release to the one file Praetorium reads, `file`, so the snapshot does not carry thousands of
 * record files and the identity: each summary of the release's rules version, the aliases of every current entry a
 * summary is for or links to, each Stratagem's typed facts, the mission packs and the terrain records. The unpacked
 * release is removed.
 */
/** Sources Praetorium never credits for a summary, by any name or address that would credit them. */
const UNCREDITED = /battle\s*base|bsdata|wahapedia/i

/**
 * Refuses a summary whose provenance, the official source it was checked against, the publications it cites or the
 * licensed work it adapts, names a source Praetorium never credits, so no release can bring such a credit to a page or the API.
 */
function refuseUncreditedSources(record: z.infer<typeof recordSchema>) {
  // Every free-text field of the source, the citations and the attribution, page labels included.
  const texts = [record.source, ...(record.data.citations ?? []), record.attribution].flatMap((held) =>
    Object.values(held ?? {}).filter((value): value is string => typeof value === 'string'),
  )
  const named = texts.find((text) => UNCREDITED.test(text))
  if (named) throw new Error(`VS Data record ${vsDataKey(record)} credits ${named}, a source Praetorium never credits`)
}

/**
 * Refuses a pack whose battle rounds or battle ready bonus differ from the ones every battle plays: a battle's length and
 * bonus are not read per pack, so a pack printing others would be played by Praetorium's numbers without a sign of it.
 */
function refuseUnplayedBattleLength(pack: VsDataMissionPack) {
  if (pack.battleRounds && pack.battleRounds.count !== BATTLE_ROUNDS)
    throw new Error(`VS Data mission pack ${pack.id} lasts ${pack.battleRounds.count} battle rounds; battles play ${BATTLE_ROUNDS}`)
  if (pack.battleReady && pack.battleReady.vp !== PAINTED_ARMY_POINTS)
    throw new Error(`VS Data mission pack ${pack.id} pays ${pack.battleReady.vp} VP battle ready; battles pay ${PAINTED_ARMY_POINTS}`)
}

/** The typed block each core rule prints a number of every battle in, by the rule's VS Data ID. */
const PLAYED_BLOCKS = new Map<string, 'coreCp' | 'secondaryChoice' | 'tacticalSwap'>([
  ['gain-core-cp', 'coreCp'],
  ['chapter-approved.select-secondary-missions', 'secondaryChoice'],
  ['chapter-approved.tactical-secondary-missions', 'tacticalSwap'],
])
const playedFactsSchema = z.object({ version: z.literal('1'), fields: z.record(z.string(), z.unknown()) })
const coreCpSchema = z.object({ cp: z.number() })
const secondaryChoiceSchema = z.object({ fixed: z.number() })
const tacticalSwapSchema = z.object({ cp: z.number(), perBattle: z.number(), phase: z.string(), discard: z.number(), draw: z.number() })

const timesOf = (count: number) => (count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`)
const swapOf = (swap: z.infer<typeof tacticalSwapSchema>) =>
  `${swap.cp} CP, ${timesOf(swap.perBattle)} a battle, in the ${swap.phase} phase, discarding ${swap.discard} and drawing ${swap.draw}`
/**
 * New Orders as `NEW_ORDERS` plays it, in the words `swapOf` gives a printed swap, so the two are equal only when every
 * number is. Its CP, limit and phase are the Stratagem's: a limit other than once a battle reads "once a turn" and so on,
 * which no printed swap equals. A `use-new-orders` command names one active card and draws one in its place, so the
 * swap is always one for one. `NEW_ORDERS` holds no moment within the phase, so a printed `at` is not compared.
 */
const NEW_ORDERS_PLAYED = `${NEW_ORDERS.cp} CP, once a ${NEW_ORDERS.limit}, in the ${NEW_ORDERS.phases?.join(' or ') ?? 'any'} phase, discarding 1 and drawing 1`

/**
 * Refuses a core rule whose typed facts print a number other than the one every battle plays: the CP of each Command
 * phase, the Fixed Missions a Fixed player picks and New Orders are Praetorium's constants, never read per release, so a
 * rules update changing one would be played by the old number without a sign of it. A release without the block, as each
 * one before VS Data typed them, or with facts in an earlier format, is not checked; one whose block or `vs-data-facts`
 * envelope this build cannot read is refused, as it may print another number.
 */
function refuseUnplayedCoreRule(record: z.infer<typeof recordSchema>) {
  const block = record.kind === 'core-rule' ? PLAYED_BLOCKS.get(record.id) : undefined
  if (!block || !z.object({ format: z.literal('vs-data-facts') }).safeParse(record.data.facts).success) return
  const rule = `VS Data core rule ${record.id}`
  const facts = playedFactsSchema.safeParse(record.data.facts)
  if (!facts.success) throw new Error(`${rule} gives vs-data-facts this build cannot read, so it cannot check its ${block}`)
  const printed = facts.data.fields[block]
  if (printed === undefined) return
  const read = <T>(schema: z.ZodType<T>) => {
    const parsed = schema.safeParse(printed)
    if (!parsed.success) throw new Error(`${rule} gives a ${block} this build cannot read`)
    return parsed.data
  }
  if (block === 'coreCp') {
    const { cp } = read(coreCpSchema)
    if (cp !== COMMAND_PHASE_CP) throw new Error(`${rule} gains ${cp} CP a Command phase; battles gain ${COMMAND_PHASE_CP}`)
  } else if (block === 'secondaryChoice') {
    const { fixed } = read(secondaryChoiceSchema)
    if (fixed !== FIXED_SECONDARIES) throw new Error(`${rule} picks ${fixed} Fixed Missions; battles pick ${FIXED_SECONDARIES}`)
  } else {
    const swap = swapOf(read(tacticalSwapSchema))
    if (swap !== NEW_ORDERS_PLAYED) throw new Error(`${rule} swaps a tactical mission for ${swap}; New Orders is ${NEW_ORDERS_PLAYED}`)
  }
}

export function compactVsDataRelease(directory: string, file: string) {
  const manifest = readVsDataManifest(directory)!
  const read = (name: string): unknown => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'))
  const identity = identitySchema.parse(read(manifest.identity.path)).entries
  const { units, conditions } = compactUnits(manifest, read, identity, vsDataDefinitions(vsDataConstructionOf(directory)))
  const released = manifest.categories
    .filter((category) => SUMMARY_CATEGORIES.has(category.name))
    .flatMap((category) => category.records)
    .map((entry) => read(entry.path))
  const records = [
    // A record without a summary of its own reads as having none, as any other gap does.
    ...released
      .filter(hasSummary)
      .map((record) => recordSchema.parse(record))
      .filter((record) => record.rulesVersion.update === manifest.rulesVersion.update),
    ...conditions.map(({ kind, id, summary, source }) =>
      recordSchema.parse({ kind, id, rulesVersion: manifest.rulesVersion, ...(source ? { source } : {}), data: { summary } }),
    ),
  ]
  for (const record of records) {
    refuseUncreditedSources(record)
    refuseUnplayedCoreRule(record)
  }
  const wanted = new Set(
    records.flatMap((record) => [
      vsDataKey(record),
      ...(record.data.summarySpans ?? []).flatMap((span) => (span.target ? [vsDataKey(span.target)] : [])),
      ...summaryBlocks(record.data.summary)
        .flatMap((block) => ('paragraph' in block ? block.paragraph : block.items.flat()))
        .flatMap((run) => (run.target ? [vsDataKey(run.target)] : [])),
    ]),
  )
  // A record published once for several units names them, so each keeps the shared abilities it is one of.
  for (const entry of identity)
    if (entry.kind === 'ability' && entry.id.startsWith('shared.') && !entry.retired)
      for (const reference of entry.references ?? [])
        if (reference.kind === 'unit' && units[reference.id])
          units[reference.id]!.shared = [...(units[reference.id]!.shared ?? []), entry.id]
  const setups = new Map(
    manifest.categories
      .filter((category) => category.name === MISSION_OBJECTIVES)
      .flatMap((category) => category.records)
      .flatMap((entry) => {
        if (entry.kind !== 'mission-objective-setup') return []
        try {
          const parsed = objectiveSetupRecordSchema.safeParse(read(entry.path))
          return [
            [
              entry.id,
              parsed.success &&
              parsed.data.id === entry.id &&
              parsed.data.rulesVersion.edition === manifest.rulesVersion.edition &&
              parsed.data.rulesVersion.update === manifest.rulesVersion.update
                ? parsed.data
                : null,
            ] as const,
          ]
        } catch (error) {
          if (!(error instanceof SyntaxError)) throw error
          return [[entry.id, null] as const]
        }
      }),
  )
  const missionPacks = manifest.categories
    .filter((category) => category.name === MISSION_PACKS)
    .flatMap((category) => category.records)
    .map((entry) => packRecordSchema.parse(read(entry.path)))
    .filter((record) => record.rulesVersion.update === manifest.rulesVersion.update)
    .map(({ data: pack }) => {
      refuseUnplayedBattleLength(pack)
      const setup = setups.get(pack.id)
      if (setup === undefined) return pack
      if (setup === null) return { ...pack, hasObjectiveSetups: true as const }
      const layouts = pack.layouts.map((layout) => {
        const entry = setup.data.layouts[layout.id]
        if (!entry) return layout
        const { page, ...roles } = entry
        return { ...layout, objectiveSetup: { ...roles, source: { ...setup.source, page } } }
      })
      return { ...pack, hasObjectiveSetups: true as const, layouts }
    })
  const names = namesOf(
    manifest,
    read,
    identity,
    missionPacks.flatMap((pack) => pack.dispositions),
  )
  for (const id of new Set([...Object.keys(units), ...Object.keys(names.units)])) wanted.add(vsDataKey({ kind: 'unit', id }))
  const current = identity.filter((entry) => !entry.retired)
  const entries = current.filter((entry) => wanted.has(vsDataKey(entry)))
  // A record VS Data retires into exactly one successor the release keeps reads as that successor where a summary is looked
  // up (`summariesByKey`), and where a BSData profile its `bsdata.*` alias names joins an ability (`bsdataRecords`): its
  // key, id and aliases redirect there in a map of their own, never among the entries. A name an active record holds is
  // never redirected.
  const keptKeys = new Set(entries.map((entry) => vsDataKey(entry)))
  const active = new Set(entries.flatMap((entry) => [vsDataKey(entry), ...(entry.aliases ?? [])]))
  const redirects: Record<string, string> = {}
  // One retired into several successors reads, on a unit's datasheet, as the successor referencing that unit
  // (`unitRedirects`); a unit two of them reference reads as neither.
  const unitRedirects: Record<string, Record<string, string>> = {}
  const currentByKey = new Map(current.map((entry) => [vsDataKey(entry), entry]))
  for (const entry of identity) {
    const replacedBy = entry.retired === undefined ? undefined : retiredSchema.safeParse(entry.retired).data?.replacedBy
    // A name redirects once, to the first record retired under it.
    const redirected = [vsDataKey(entry), entry.id, ...(entry.aliases ?? [])].filter(
      (name) => !active.has(name) && !(name in redirects) && !(name in unitRedirects),
    )
    const successor = replacedBy?.length === 1 ? vsDataKey({ kind: entry.kind, id: replacedBy[0]! }) : undefined
    if (successor && keptKeys.has(successor)) {
      for (const name of redirected) redirects[name] = successor
      continue
    }
    const byUnit = replacedBy && replacedBy.length > 1 ? successorsByUnit(entry.kind, replacedBy, currentByKey, keptKeys) : {}
    if (!Object.keys(byUnit).length) continue
    for (const name of redirected) unitRedirects[name] = byUnit
  }
  // A BSData profile only a record retired with no successor names is a rule the rules version no longer prints. The
  // loader withheld it from BSData's tree; with no tree read, nothing reads the list any more.
  const named = new Set(current.flatMap((entry) => entry.aliases ?? []))
  const retiredAbilities = [
    ...new Set(
      identity.flatMap((entry) =>
        entry.kind === 'ability' && retiredSchema.safeParse(entry.retired).data?.replacedBy.length === 0
          ? (entry.aliases ?? []).flatMap((alias) =>
              alias.startsWith('bsdata.') && !named.has(alias) ? [alias.slice('bsdata.'.length).replaceAll('.', '-')] : [],
            )
          : [],
      ),
    ),
  ].toSorted()
  const absent = absentAbilitiesOf(current)
  // Every category names the app data build it was converted from; a release built from several names the latest.
  const builds = manifest.categories.flatMap((category) =>
    category.sources.flatMap(({ revision }) => Number(/^data build (\d+)$/.exec(revision ?? '')?.[1]) || []),
  )
  const compact: VsDataSummariesFile = {
    release: manifest.release,
    rulesVersion: manifest.rulesVersion,
    ...(builds.length ? { dataBuild: Math.max(...builds) } : {}),
    entries: Object.fromEntries(entries.map((entry) => [vsDataKey(entry), entry.aliases ?? []])),
    ...(Object.keys(redirects).length ? { redirects } : {}),
    ...(Object.keys(unitRedirects).length ? { unitRedirects } : {}),
    stratagems: records.flatMap((record) => stratagemOf(record, current)),
    missionPacks,
    missionActions: current.flatMap((entry) => (entry.kind === 'mission-action' && entry.name ? [{ id: entry.id, name: entry.name }] : [])),
    terrain: manifest.categories
      .filter((category) => category.name === TERRAIN)
      .flatMap((category) => category.records)
      .map((entry) => terrainRecordSchema.parse(read(entry.path)))
      .filter((record) => record.rulesVersion.update === manifest.rulesVersion.update)
      .map((record) => record.data),
    detachments: detachmentsOf(manifest, read, current),
    ...(absent.profiles.length ? { absentAbilities: absent.profiles } : {}),
    ...(absent.names.length ? { absentAbilityNames: absent.names } : {}),
    ...(absent.detachments.length ? { absentDetachmentRules: absent.detachments } : {}),
    ...(retiredAbilities.length ? { retiredAbilities } : {}),
    units,
    names,
    factions: Object.fromEntries(
      current.flatMap((entry) => (entry.kind === 'faction' && entry.name ? [[entry.name, entry.id] as const] : [])),
    ),
    coreRules: coreRulesOf(manifest, read, current),
    keywords: Object.fromEntries(
      current.flatMap((entry) => (KEYWORD_KINDS.has(entry.kind) && entry.name ? [[vsDataKey(entry), entry.name] as const] : [])),
    ),
    attributions: [
      ...new Map(
        records.flatMap(({ attribution }) =>
          attribution
            ? [
                [
                  `${attribution.credit} ${attribution.licence}`,
                  { credit: attribution.credit, url: attribution.url, licence: attribution.licence },
                ],
              ]
            : [],
        ),
      ).values(),
    ],
    // Each summary keeps the official source and publications it was checked against, and whether it has none yet.
    records: records.map(({ kind, id, source, data }) => ({
      kind,
      id,
      summary: data.summary,
      spans: data.summarySpans ?? [],
      questions: (data.interpretation ?? []).map(({ question }) => question),
      ...(data.parts ? { parts: data.parts } : {}),
      ...(source ? { source } : {}),
      ...(data.citations?.length ? { citations: data.citations } : {}),
      ...(data.provisional ? { provisional: true as const } : {}),
    })),
  }
  const effects: VsDataEffectsFile = {
    release: manifest.release,
    rulesVersion: manifest.rulesVersion,
    effects: effectsOf(released, manifest.rulesVersion.update, identity),
  }
  fs.rmSync(directory, { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(compact)}\n`)
  fs.writeFileSync(vsDataEffectsPath(file), `${JSON.stringify(effects)}\n`)
}

/** The categories list building and datasheets read, kept whole rather than compacted. */
const CONSTRUCTION_CATEGORIES = new Set(['rosters', 'points', 'profiles'])

/**
 * Writes `file` with the roster definitions, datasheet profiles, Enhancements and points snapshots of a verified release's
 * own rules version, the units its identity marks absent or retired there, and the one unit each retired unit is replaced by.
 */
export function writeVsDataConstruction(directory: string, file: string) {
  fs.writeFileSync(file, JSON.stringify(vsDataConstructionOf(directory)))
}

/** What `writeVsDataConstruction` writes of a verified release. */
function vsDataConstructionOf(directory: string): VsDataConstruction {
  const manifest = readVsDataManifest(directory)!
  const read = (name: string): unknown => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'))
  const identity = identitySchema.parse(read(manifest.identity.path))
  const names = new Map(identity.entries.map((entry) => [`${entry.kind}:${entry.id}`, entry.name]))
  const records = manifest.categories
    .filter((category) => CONSTRUCTION_CATEGORIES.has(category.name))
    .flatMap((category) => category.records)
    .map((entry) => constructionRecordSchema.parse(read(entry.path)))
    .filter((record) => record.rulesVersion.update === manifest.rulesVersion.update)
  const definitions: VsDataConstruction['definitions'] = {}
  for (const record of records.filter((candidate) => candidate.kind !== 'points-snapshot'))
    (definitions[record.kind] ??= {})[record.id] = { name: names.get(`${record.kind}:${record.id}`) ?? record.id, data: record.data }
  // A unit ability names the wargear it is the rule of on its record where the release states it, else only by its
  // identity entry referencing that wargear, as releases before VS Data's wargear `rules` do.
  const abilityWargear = new Map<string, string[]>()
  const unitAbilities = new Set<string>()
  const provisionalAbilities = new Set<string>()
  const detachmentRules = new Map<string, string>()
  const armyRules: string[] = []
  // An Enhancement is a rule summary whose typed `enhancement` facts say who may take it.
  for (const entry of manifest.categories.find((category) => category.name === 'rules-reference')?.records ?? []) {
    if (entry.kind !== 'ability') continue
    const raw = read(entry.path)
    const ruled = ruleSchema.safeParse(raw)
    if (ruled.success && ruled.data.rulesVersion.update === manifest.rulesVersion.update) {
      const { ruleType, detachment, provisional } = ruled.data.data
      // A provisional unit ability, copied without an official source, may be a choice VS Data does not state yet, so only
      // an app-printed one counts as the unit's own, but for a Crucible datasheet's (below); one tied to wargear is held
      // with it through the wargear's `rules`.
      if (ruleType === 'unit-ability') (provisional ? provisionalAbilities : unitAbilities).add(ruled.data.id)
      // A Detachment's rule names its Detachment as a Stratagem does (vs-data#233).
      if (ruleType === 'detachment-rule' && detachment) detachmentRules.set(ruled.data.id, detachment.id)
      if (ruleType === 'army-rule') armyRules.push(ruled.data.id)
    }
    const stated = abilityWargearSchema.safeParse(raw)
    if (stated.success && stated.data.rulesVersion.update === manifest.rulesVersion.update && stated.data.data.wargear)
      abilityWargear.set(
        stated.data.id,
        stated.data.data.wargear.map(({ id }) => id),
      )
    const record = enhancementRecordSchema.safeParse(raw)
    if (!record.success || record.data.rulesVersion.update !== manifest.rulesVersion.update) continue
    const { detachment, facts } = record.data.data
    // Only the roster definition says a Detachment gives the Enhancement on its own (`automatic`); its rule facts don't.
    const automatic = definitions.enhancement?.[record.data.id]?.data.automatic === true
    ;(definitions.enhancement ??= {})[record.data.id] = {
      name: names.get(`ability:${record.data.id}`) ?? record.data.id,
      data: { ...facts.fields.enhancement, ...(automatic ? { automatic } : {}), detachment: detachment.id },
    }
  }
  // A piece of wargear gives the rules its record names and every current unit ability that names it, the one set VS
  // Data's roster definitions call the rules it gives.
  for (const entry of identity.entries) {
    if (entry.kind !== 'ability' || entry.absent || entry.retired !== undefined) continue
    const named =
      abilityWargear.get(entry.id) ?? (entry.references ?? []).flatMap((reference) => (reference.kind === 'wargear' ? [reference.id] : []))
    for (const wargear of named) {
      const definition = definitions.wargear?.[wargear]
      if (!definition) continue
      const rules = Array.isArray(definition.data.rules) ? (definition.data.rules as string[]) : []
      definition.data = { ...definition.data, rules: [...new Set([...rules, entry.id])].toSorted() }
    }
  }
  // A unit's own abilities are the unit abilities whose identity entries reference it (vs-data#223), and the army rules
  // its datasheet prints those army rules whose entries reference it (vs-data#359). A Crucible datasheet's abilities are
  // all provisional, as only the Crucible book prints them, so one that names no wargear is its own too.
  const printedArmyRules = new Set(armyRules)
  for (const entry of identity.entries) {
    if (entry.kind !== 'ability' || entry.absent || entry.retired !== undefined) continue
    const crucibleOnly =
      provisionalAbilities.has(entry.id) &&
      !abilityWargear.get(entry.id)?.length &&
      !entry.references?.some((reference) => reference.kind === 'wargear')
    const field = unitAbilities.has(entry.id) || crucibleOnly ? 'abilities' : printedArmyRules.has(entry.id) ? 'armyRules' : null
    if (!field) continue
    for (const reference of entry.references ?? []) {
      const unit = reference.kind === 'unit' ? definitions.unit?.[reference.id] : undefined
      if (unit && (!crucibleOnly || unit.data.crucible)) unit.data = { ...unit.data, [field]: addSorted(unit.data[field], entry.id) }
    }
  }
  for (const [rule, id] of detachmentRules) {
    const detachment = definitions.detachment?.[id]
    if (detachment) detachment.data = { ...detachment.data, rules: addSorted(detachment.data.rules, rule) }
  }
  // An army rule names no faction but by its id, which VS Data files under the faction's, as `necrons.reanimation-protocols`.
  for (const rule of armyRules) {
    const faction = definitions.faction?.[rule.slice(0, rule.indexOf('.'))]
    if (faction) faction.data = { ...faction.data, armyRules: addSorted(faction.data.armyRules, rule) }
  }
  const construction: VsDataConstruction = {
    release: manifest.release,
    rulesVersion: manifest.rulesVersion,
    definitions,
    unavailable: identity.entries
      .filter((entry) => entry.kind === 'unit' && (entry.absent || entry.retired !== undefined))
      .map((entry) => entry.id)
      .toSorted(),
    replacements: Object.fromEntries(
      identity.entries.flatMap((entry) => {
        const replacedBy = entry.kind === 'unit' ? retiredSchema.safeParse(entry.retired).data?.replacedBy : undefined
        return replacedBy?.length === 1 ? [[entry.id, replacedBy[0]!]] : []
      }),
    ),
    points: records.filter((record) => record.kind === 'points-snapshot').map((record) => record.data),
  }
  return vsDataConstructionSchema.parse(construction)
}

const retiredSchema = z.object({ replacedBy: z.array(z.string()) })

/**
 * Each unit exactly one successor of a retired record references, by unit id, where the release keeps that successor,
 * as `unitRedirects` keeps them. A successor left out still makes its units shared, so they never join the other one.
 */
function successorsByUnit(
  kind: string,
  replacedBy: readonly string[],
  current: ReadonlyMap<string, IdentityEntry>,
  kept: ReadonlySet<string>,
) {
  const byUnit: Record<string, string> = {}
  const shared = new Set<string>()
  for (const id of replacedBy) {
    const successor = vsDataKey({ kind, id })
    for (const reference of current.get(successor)?.references ?? []) {
      if (reference.kind !== 'unit') continue
      if (byUnit[reference.id] && byUnit[reference.id] !== successor) shared.add(reference.id)
      byUnit[reference.id] = successor
    }
  }
  for (const [unit, successor] of Object.entries(byUnit)) if (shared.has(unit) || !kept.has(successor)) delete byUnit[unit]
  return byUnit
}
const constructionRecordSchema = refSchema.extend({
  rulesVersion: z.object({ update: z.string() }),
  data: z.record(z.string(), z.unknown()),
})
const addSorted = (held: unknown, id: string) => [...new Set([...(Array.isArray(held) ? (held as string[]) : []), id])].toSorted()
const ruleSchema = refSchema.extend({
  rulesVersion: z.object({ update: z.string() }),
  data: z.object({ ruleType: z.string().optional(), detachment: refSchema.optional(), provisional: z.boolean().optional() }),
})
const abilityWargearSchema = refSchema.extend({
  rulesVersion: z.object({ update: z.string() }),
  data: z.object({ wargear: z.array(refSchema).optional() }),
})
const enhancementRecordSchema = refSchema.extend({
  rulesVersion: z.object({ update: z.string() }),
  data: z.object({
    detachment: z.object({ id: z.string() }),
    facts: z.object({ fields: z.object({ enhancement: z.record(z.string(), z.unknown()) }) }),
  }),
})
