import { COMMAND_PHASE_CP, FIXED_SECONDARIES, NEW_ORDERS, PAINTED_ARMY_POINTS } from '../core/battle'
import { BATTLE_ROUNDS } from '../core/battlePhases'
import { KEYWORD_RECORD_KINDS } from '../core/datasheet'
import { summaryBlocks } from '../core/summaryMarkdown'
import {
  type PatrolRuleData,
  type VsDataConstruction,
  type VsDataDefinitions,
  vsDataConstructionSchema,
  vsDataDefinitions,
  vsDataRecordsSchema,
} from '../core/vsDataConstruction'
import { abilityKey } from '../shared/vsDataAbilities'
import { statedOption, vsOptionStatements } from '../shared/vsDataOptionLimits'
import { servedOptions } from '../shared/vsDataServedOptions'
import {
  EFFECT_BLOCKS,
  STATE_NO_EFFECT,
  triggeredBattleShockBlock,
  untriggeringBattleShockBlock,
  type VsDataEffectsFile,
  vsDataEffectBlocksSchema,
  vsDataEffectsPath,
} from '../shared/vsDataEffects'
import { hash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Entry } from 'vs-data/identity'
import { joinConstruction, joinNames, joinRedirects, joinUnits, openRelease, type OpenRelease } from 'vs-data/join'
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
  type VsDataUnit,
  vsDataEdition,
  vsDataKey,
  type VsDataRulesVersion,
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
    offers: z.array(refSchema).optional(),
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
const COMBAT_PATROLS = 'combat-patrols'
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
  { kind, id, data }: z.infer<typeof refSchema> & { data: Omit<z.infer<typeof recordSchema>['data'], 'summary'> },
  identity: readonly { kind: string; id: string; name?: string }[],
): VsDataStratagem[] {
  const stratagem = typedStratagemSchema.safeParse(data.stratagem)
  if (!data.ruleType || !STRATAGEM_RULE_TYPES.has(data.ruleType) || data.cp === undefined || !stratagem.success) return []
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

/**
 * Each unit as a datasheet shows it: the release's own join, with its options worded and no field a datasheet does not
 * show, then each other unit the identity aliases to a BSData entry, as a Crucible datasheet has only its abilities, so a
 * datasheet finds its unit and that unit's abilities.
 */
function servedUnits(release: OpenRelease, definitions: VsDataDefinitions) {
  const { units: joined, conditions, sharedAbilities } = joinUnits(release)
  const names = { model: (id: string) => release.nameOf('model', id), wargear: (id: string) => release.nameOf('wargear', id) }
  const units: Record<string, VsDataUnit> = {}
  for (const [id, { sizes, models, defaultModels, ...profiles }] of Object.entries(joined)) {
    // Each option words its limits as agents read them (`vsOptionStatements`), which the served caps alone leave out, and
    // still says each limit it shares in full, for a client older than `sharedLimits`.
    const records = definitions.optionsOf(id)
    const { options: statements, shared } = vsOptionStatements(definitions, id)
    const { bases, transport } = profiles
    units[id] = {
      sizes,
      models,
      options: servedOptions(records, definitions.get('unit', id)?.data, names).map((option, at) => {
        const statement = statements.get(records[at]!.id)
        return statement ? { ...option, ...statedOption(statement, true) } : option
      }),
      ...(defaultModels ? { defaultModels } : {}),
      ...(shared.length ? { sharedLimits: shared } : {}),
      ...profiles,
      // A base in a form this reader does not know is shown as none, as one no official source prints is, which leaves the
      // whole unit to its fallback.
      ...(bases ? { bases: bases.map((base) => ({ ...base, size: vsDataBaseSizeSchema.safeParse(base.size).data ?? null })) } : {}),
      ...(transport ? { transport: vsDataUnitSchema.shape.transport.unwrap().parse(transport) } : {}),
    }
  }
  for (const { kind, id, retired, aliases } of release.identity.entries)
    if (kind === 'unit' && !retired && aliases?.some((alias) => alias.startsWith('bsdata.')))
      units[id] ??= { sizes: [], models: [], options: [] }
  for (const [id, shared] of Object.entries(sharedAbilities)) if (units[id]) units[id].shared = shared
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
function coreRulesOf(release: OpenRelease, identity: readonly Entry[]): VsDataCoreRule[] {
  const names = new Map(identity.flatMap((entry) => (entry.kind === 'core-rule' && entry.name ? [[entry.id, entry.name] as const] : [])))
  return release.records(['rules-reference'], 'core-rule').flatMap((record) => {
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
function detachmentsOf(release: OpenRelease, identity: readonly Entry[]): VsDataDetachment[] {
  const names = new Map(identity.flatMap((entry) => (entry.kind === 'detachment' && entry.name ? [[entry.id, entry.name] as const] : [])))
  const absent = identity.flatMap((entry) =>
    entry.kind === 'detachment' && entry.absent && entry.name
      ? [{ name: entry.name, ...detachmentDataSchema.parse({ absent: true }) }]
      : [],
  )
  const listed = release.records(['rosters'], 'detachment').flatMap((record) => {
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
function absentAbilitiesOf(identity: readonly Entry[]) {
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

/** The members of an options block that name another rule, each entry by its reference. */
const RULE_NAMING_OPTIONS = new Set(['picks', 'extraUses', 'overrides', 'restricts'])
const optionsMembersSchema = z.record(z.string(), z.unknown())
const namingRulesSchema = z.array(z.looseObject({ rule: refSchema }))
/** A Stratagem's facts whose When VS Data types, its `after` too where it has one, as one an untriggered Battle-shock entry may take. */
const typedWhenSchema = z.object({ when: z.object({ at: z.string().min(1), after: z.string().min(1).optional() }) })
const targetedSchema = z.object({ target: z.record(z.string(), z.unknown()) })
function effectsOf(released: readonly unknown[], update: string, identity: readonly Entry[]) {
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
    const acts = EFFECT_BLOCKS.some((block) => !STATE_NO_EFFECT.has(block) && blocks[block] !== undefined)
    // Whom a Stratagem can be used on, which its effects leave to it, so one without a combat block is offered to no other
    // unit. A target on the enemy's side says nothing of the player's own units.
    const target = acts && !blocks.combat ? targetedSchema.safeParse(facts.data.fields.stratagem).data?.target : undefined
    if (target && !('unresolved' in target) && target.side !== 'enemy') blocks.stratagemTarget = target
    if (!Object.keys(blocks).length) continue
    const references = z.array(refSchema).optional().parse(blocks.references)
    if (references) blocks.references = [...new Set(references.flatMap((reference) => names.get(vsDataKey(reference)) ?? []))]
    // A pick, an extra use, an override or a restriction names the rule whose options it is about as a reference does, so
    // a reader matches it to that rule by name; one the identity names no rule for keeps its key, which matches none.
    const options = optionsMembersSchema.safeParse(blocks.options)
    if (options.success)
      blocks.options = Object.fromEntries(
        Object.entries(options.data).map(([member, value]) => {
          const entries = RULE_NAMING_OPTIONS.has(member) ? namingRulesSchema.safeParse(value) : null
          return [
            member,
            entries?.success
              ? entries.data.map((entry) => ({ ...entry, rule: names.get(vsDataKey(entry.rule)) ?? vsDataKey(entry.rule) }))
              : value,
          ]
        }),
      )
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
  const release = openVsDataRelease(directory)
  const { manifest, read } = release
  const identity = release.identity.entries
  const { units, conditions } = servedUnits(release, vsDataDefinitions(vsDataConstructionOf(release)))
  const released = manifest.categories
    .filter((category) => SUMMARY_CATEGORIES.has(category.name))
    .flatMap((category) => category.records)
    .map((entry) => read(entry.path))
  const patrolRules = release.records([COMBAT_PATROLS], 'patrol-rule')
  const records = [
    // A record without a summary of its own reads as having none, as any other gap does.
    ...[...released, ...patrolRules]
      .filter(hasSummary)
      .map((record) => recordSchema.parse(record))
      .filter((record) => record.rulesVersion.update === manifest.rulesVersion.update),
    ...conditions.map(({ kind, id, summary, source }) =>
      recordSchema.parse({ kind, id, rulesVersion: manifest.rulesVersion, source, data: { summary } }),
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
  // A spelling ending in a full stop, as some Kill Team models' Spanish and Italian names, reads as the card's sentence.
  const names = joinNames(release, { keep: (spelling) => !spelling.endsWith('.') })
  for (const id of new Set([...Object.keys(units), ...Object.keys(names.units)])) wanted.add(vsDataKey({ kind: 'unit', id }))
  const current = identity.filter((entry) => !entry.retired)
  const entries = current.filter((entry) => wanted.has(vsDataKey(entry)))
  // A record VS Data retires into exactly one successor the release keeps reads as that successor where a summary is looked
  // up (`summariesByKey`), and where a BSData profile its `bsdata.*` alias names joins an ability (`bsdataRecords`): its
  // key, id and aliases redirect there in a map of their own, never among the entries. A name an active record holds is
  // never redirected.
  // One retired into several successors reads, on a unit's datasheet, as the successor referencing that unit
  // (`unitRedirects`); a unit two of them reference reads as neither.
  const { redirects, unitRedirects } = joinRedirects(release, { keep: (entry) => wanted.has(vsDataKey(entry)) })
  // A BSData profile only a record retired with no successor names is a rule the rules version no longer prints. The
  // loader withheld it from BSData's tree; with no tree read, nothing reads the list any more.
  const named = new Set(current.flatMap((entry) => entry.aliases ?? []))
  const retiredAbilities = [
    ...new Set(
      identity.flatMap((entry) =>
        entry.kind === 'ability' && entry.retired?.replacedBy.length === 0
          ? (entry.aliases ?? []).flatMap((alias) =>
              alias.startsWith('bsdata.') && !named.has(alias) ? [alias.slice('bsdata.'.length).replaceAll('.', '-')] : [],
            )
          : [],
      ),
    ),
  ].toSorted()
  const absent = absentAbilitiesOf(current)
  const offers = records.flatMap(({ kind, id, data }) =>
    kind === 'ability' && data.offers ? [[id, data.offers.map((offered) => offered.id)] as const] : [],
  )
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
    stratagems: records.flatMap((record) => (record.kind === 'ability' ? stratagemOf(record, current) : [])),
    missionPacks,
    missionActions: current.flatMap((entry) => (entry.kind === 'mission-action' && entry.name ? [{ id: entry.id, name: entry.name }] : [])),
    terrain: manifest.categories
      .filter((category) => category.name === TERRAIN)
      .flatMap((category) => category.records)
      .map((entry) => terrainRecordSchema.parse(read(entry.path)))
      .filter((record) => record.rulesVersion.update === manifest.rulesVersion.update)
      .map((record) => record.data),
    detachments: detachmentsOf(release, current),
    ...(absent.profiles.length ? { absentAbilities: absent.profiles } : {}),
    ...(absent.names.length ? { absentAbilityNames: absent.names } : {}),
    ...(absent.detachments.length ? { absentDetachmentRules: absent.detachments } : {}),
    ...(retiredAbilities.length ? { retiredAbilities } : {}),
    ...(offers.length ? { offers: Object.fromEntries(offers) } : {}),
    units,
    names,
    factions: Object.fromEntries(
      current.flatMap((entry) => (entry.kind === 'faction' && entry.name ? [[entry.name, entry.id] as const] : [])),
    ),
    coreRules: coreRulesOf(release, current),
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

/**
 * Writes `file` with the roster definitions, datasheet profiles, Enhancements, Combat Patrols and points snapshots of a
 * verified release's own rules version, the units its identity marks absent or retired there, and the one unit each retired
 * unit is replaced by.
 */
export function writeVsDataConstruction(directory: string, file: string) {
  fs.writeFileSync(file, JSON.stringify(vsDataConstructionOf(openVsDataRelease(directory))))
}

/** What `writeVsDataConstruction` writes of a verified release. */
function vsDataConstructionOf(release: OpenRelease): VsDataConstruction {
  const construction = vsDataConstructionSchema.parse(joinConstruction(release))
  // The package's join leaves patrols out. A release without any adds no kind, so the prices revision hashed from its file
  // stays as it was.
  const patrols = release.records([COMBAT_PATROLS], 'combat-patrol')
  if (patrols.length) {
    const rulesOf = patrolRuleReader(release)
    construction.definitions['combat-patrol'] = vsDataRecordsSchema.parse(
      Object.fromEntries(patrols.map(({ id, data }) => [id, { name: release.nameOf('combat-patrol', id), data: rulesOf(data) }])),
    )
  }
  return construction
}

/** What a rule's record says beyond its words, which are not read here, as VS Data can hold a summary back. */
const patrolRuleRecordSchema = z.object({
  data: recordSchema.shape.data.pick({ ruleType: true, cp: true, detachment: true, stratagem: true, facts: true }),
})
const patrolRuleRefs = z.array(z.object({ kind: z.enum(['ability', 'patrol-rule']), id: z.string() }))

/**
 * A patrol's data with each rule it and its units name given its name, its type and a Stratagem's cost and timing
 * (`PatrolRuleData`), so a list and a battle read a patrol's rules off its definition; the words stay in the summaries.
 */
function patrolRuleReader(release: OpenRelease) {
  const paths = new Map(
    release.manifest.categories.flatMap(({ records }) => records.map((entry) => [vsDataKey(entry), entry.path] as const)),
  )
  const named = (refs: unknown): PatrolRuleData[] =>
    patrolRuleRefs.parse(refs).map((ref) => {
      const file = paths.get(vsDataKey(ref))
      const record = file === undefined ? undefined : patrolRuleRecordSchema.parse(release.read(file))
      const [stratagem] = record ? stratagemOf({ ...ref, data: record.data }, release.identity.entries) : []
      return {
        ...ref,
        name: release.nameOf(ref.kind, ref.id),
        ...(record?.data.ruleType ? { ruleType: record.data.ruleType } : {}),
        ...(stratagem ? { stratagem } : {}),
      }
    })
  return (data: Record<string, unknown>) => ({
    ...data,
    ...(data.rules ? { rules: named(data.rules) } : {}),
    units: z
      .array(z.record(z.string(), z.unknown()))
      .parse(data.units)
      .map((unit) => (unit.abilities ? { ...unit, abilities: named(unit.abilities) } : unit)),
  })
}

/** A verified release's unpacked directory, open for the `vs-data` package's joins. */
const openVsDataRelease = (directory: string) =>
  openRelease((name) => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8')) as unknown)
