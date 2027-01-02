import { scoutsTransportSchema } from '../core/scoutsTransport'
import { compactOptionIdentities } from './vsDataOptionIdentity'
import { COMMAND_PHASE_CP, PAINTED_ARMY_POINTS } from '../core/battle'
import { BONUS_CP_PER_ROUND } from '../core/battleCp'
import { FIXED_SECONDARIES } from '../core/battleFormat'
import { NEW_ORDERS } from '../core/battleStratagems'
import { BATTLE_ROUNDS } from '../core/battlePhases'
import { TACTICAL_HAND_SIZE } from '../core/battleSecondaries'
import { ARRIVAL_ROUNDS, STRATEGIC_RESERVES_PERCENT } from '../core/battleUnits'
import { KEYWORD_RECORD_KINDS } from '../core/datasheet'
import { summaryBlocks } from '../core/summaryMarkdown'
import {
  type PatrolRuleData,
  type VsDataConstruction,
  type VsDataDefinitions,
  vsDataConstructionSchema,
  vsDataDefinitions,
  vsDataReleaseAtLeast,
  vsDataRecordsSchema,
} from '../core/vsDataConstruction'
import { abilityKey } from '../shared/vsDataAbilities'
import { statedOption, vsOptionStatements } from '../shared/vsDataOptionLimits'
import { servedOptions } from '../shared/vsDataServedOptions'
import { STATE_NO_EFFECT, stratagemTargetSchema } from '../shared/vsDataEffects'
import { combatMetadataSchema } from '../shared/vsDataOptionIdentity'
import {
  ATTACK_ROLL,
  ATTACK_SKILL,
  BEST_SAVE,
  DOUBLE_STRENGTH_RATIO,
  GROUPED_ATTACK_DICE,
  INDIRECT_SHOOTING,
  PLUNGING_FIRE,
  snapShootingProfileSchema,
  woundTarget,
} from '../core/combat'
import { UNNUMBERED_BLAST_DICE } from '../core/combatKeywords'
import { adjustedCharacteristic } from '../core/combatRules'
import {
  EFFECT_BLOCKS,
  readCoreStratagems,
  selectors,
  triggeredBattleShockBlock,
  untriggeringBattleShockBlock,
  type VsDataEffectsFile,
  vsDataEffectBlocksSchema,
  vsDataEffectsPath,
  stratagemTargetRemaindersSchema,
} from '../shared/vsDataEffectBlocks'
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
  vsDataSharedBySchema,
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
    sharedBy: vsDataSharedBySchema.optional().catch(undefined),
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
  fields: z.object({ stratagem: z.object({ limit: z.string().optional() }).optional(), detail: z.unknown().optional() }),
})
const battleRound = z.int().min(1).max(BATTLE_ROUNDS)
const excludedRoundsSchema = z.object({ restrictions: z.object({ notInBattleRound: z.array(battleRound).max(BATTLE_ROUNDS) }) })
const startingReservesDetailSchema = z.object({ select: z.object({ excludeKeywords: selectors }) })
const minimumRoundSchema = z.object({ restrictions: z.array(z.object({ fromBattleRound: battleRound })) })
const reserveDepartureRoundSchema = z.object({ trigger: z.object({ earliestBattleRound: battleRound }) })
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

/**
 * False for a record VS Data holds back as `{ "unresolved": … }` and for one, such as a mission card, complete without
 * its own text.
 */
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

export function readVsDataManifest(directory: string): VsDataManifest | null {
  const file = path.join(directory, MANIFEST)
  if (!fs.existsSync(file)) return null
  const parsed = manifestSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')))
  return parsed.success ? parsed.data : null
}

/**
 * Checks what the release's own `verify` does: exactly the files the manifest lists, each with its SHA-256, records at
 * the paths their kind and ID give, and categories and records in order.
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

function verifiedRulesVersion(directory: string) {
  const errors = vsDataReleaseErrors(directory)
  if (errors.length) throw new Error(`VS Data release failed verification:\n${errors.join('\n')}`)
  return readVsDataManifest(directory)!.rulesVersion
}

const unplayedRelease = (rulesVersion: VsDataRulesVersion) =>
  new Error(`VS Data release describes ${describe(rulesVersion)}, which no rules version plays`)

/** A release describing an MFM no rules version here plays would show summaries on cards printing other rules. */
export function checkVsDataRelease(directory: string, editions: readonly { id: string; name: string }[]) {
  const rulesVersion = verifiedRulesVersion(directory)
  const edition = vsDataEdition(rulesVersion, editions)
  if (!edition) throw unplayedRelease(rulesVersion)
  return edition
}

/**
 * A release for an MFM no rules version plays any more keeps the saved picks holding its VS IDs readable; null where
 * one plays the release, and refused where no tag (`rules-<line>-v<version>`) names it or a rules version names its
 * line.
 */
export function retiredVsDataLine(directory: string, editions: readonly { id: string; name: string }[], release: string) {
  const rulesVersion = verifiedRulesVersion(directory)
  if (vsDataEdition(rulesVersion, editions)) return null
  const line = /^rules-([a-z0-9]+(?:-[a-z0-9]+)*)-v\d+\.\d+\.\d+$/.exec(release)?.[1]
  if (!line || editions.some((edition) => edition.id === line)) throw unplayedRelease(rulesVersion)
  return line
}

/** The limit is read only from versioned facts. */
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
  const detail = facts.data?.fields.detail
  // VS Data types Rapid Ingress's exclusion and Outflanking Armour's minimum in their respective detail records.
  const excluded = excludedRoundsSchema.safeParse(detail).data?.restrictions.notInBattleRound ?? []
  const minimum = minimumRoundSchema.safeParse(detail).data?.restrictions[0]?.fromBattleRound ?? 1
  const excludedRounds = Array.from({ length: BATTLE_ROUNDS }, (_, index) => index + 1).filter(
    (round) => round < minimum || excluded.includes(round),
  )
  const parsed = vsDataStratagemSchema.safeParse({
    id,
    name,
    detachment,
    cp: data.cp,
    phases: stratagem.data.phases,
    turn: stratagem.data.turn,
    ...(stratagem.data.windows ? { windows: stratagem.data.windows } : {}),
    ...(excludedRounds.length ? { excludedRounds } : {}),
    type: stratagem.data.type ?? null,
    limit: (facts.success && facts.data.fields.stratagem?.limit) || null,
  })
  return parsed.success && (core || detachment) ? [parsed.data] : []
}

/**
 * The release's own join, with options worded and undisplayed fields dropped, then each other unit the identity aliases
 * to a BSData entry, as a Crucible datasheet has only its abilities.
 */
function servedUnits(release: OpenRelease, definitions: VsDataDefinitions) {
  const { units: joined, conditions, sharedAbilities } = joinUnits(release)
  const names = { model: (id: string) => release.nameOf('model', id), wargear: (id: string) => release.nameOf('wargear', id) }
  const units: Record<string, VsDataUnit> = {}
  for (const [id, { sizes, models, defaultModels, ...profiles }] of Object.entries(joined)) {
    // Limits are worded as agents read them (`vsOptionStatements`), and each shared one is still said in full for a
    // client older than `sharedLimits`.
    const records = definitions.optionsOf(id)
    const { options: statements, shared } = vsOptionStatements(definitions, id)
    const { bases, transport } = profiles
    const capacityAbility = transport && definitions.get('transport-profile', id)?.data.capacityAbility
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
      // A base in an unknown form is shown as none, which leaves the whole unit to its fallback.
      ...(bases ? { bases: bases.map((base) => ({ ...base, size: vsDataBaseSizeSchema.safeParse(base.size).data ?? null })) } : {}),
      ...(transport
        ? { transport: vsDataUnitSchema.shape.transport.unwrap().parse({ ...transport, ...(capacityAbility ? { capacityAbility } : {}) }) }
        : {}),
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

/** Then each one the identity marks absent from that build, which has no roster record. */
function detachmentsOf(release: OpenRelease, identity: readonly Entry[]): VsDataDetachment[] {
  const names = new Map(identity.flatMap((entry) => (entry.kind === 'detachment' && entry.name ? [[entry.id, entry.name] as const] : [])))
  const absent = identity.flatMap((entry) =>
    entry.kind === 'detachment' && entry.absent && entry.name
      ? [{ id: entry.id, name: entry.name, ...detachmentDataSchema.parse({ absent: true }) }]
      : [],
  )
  const listed = release.records(['rosters'], 'detachment').flatMap((record) => {
    const name = names.get(record.id)
    const lists = detachmentDataSchema.safeParse(record.data)
    return name && lists.success ? [{ id: record.id, name, ...lists.data }] : []
  })
  return [...listed, ...absent]
}

/**
 * By BSData ids: the profile's alias, or the `abilityKey` where there is none, as several absent rows sharing one alias
 * keep none.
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
 * Effect blocks by `kind:id`, naming rules by their printed names, which is how Praetorium finds them; a record in the
 * unversioned format has no typed blocks.
 */
const COMPANION_FIELDS = [
  'optionIdentity',
  'combatMetadata',
  'combatAttackerScopes',
  'weaponUpgradeTargets',
  'grantIdentities',
  'stratagemTargetRemainders',
] as const
const RECORD_FIELDS = new Set(['detail', 'stratagem', 'enhancement', 'award', 'combatDurationDefaults', ...COMPANION_FIELDS])
const CORE_RULE_FIELDS = new Set([
  'tacticalSwap',
  'tacticalDraw',
  'reservesLimit',
  'reservesArrival',
  'effectDurationDefault',
  'scoutsTransport',
])
const keywordSchema = z.string().min(1)
/**
 * A weapon ability's critical hits on an unmodified roll beyond a distance, as each Conversion variant states them in its
 * `detail`.
 */
const beyondDistanceCriticalSchema = z.object({
  kind: z.literal('weapon-keyword'),
  effect: z.literal('critical-hit'),
  condition: z.object({ distanceInches: z.int().min(1), operator: z.literal('more-than') }),
  trigger: z.object({ roll: z.literal('hit'), unmodifiedAtLeast: z.int().min(2).max(6), successfulRequired: z.boolean() }),
})
/**
 * Stated only in a record's `detail`, which compaction otherwise drops: the Army Faction its rule holds under, in
 * either of two shapes, the Faction keyword it gives units in place of their own, as Cults of the Dark Gods, and a
 * Conversion variant's distance and roll (`conversion`).
 */
function detailConditionsOf(detail: unknown) {
  if (!detail || typeof detail !== 'object') return {}
  const fields = detail as Record<string, unknown>
  const condition = fields.condition && typeof fields.condition === 'object' ? (fields.condition as Record<string, unknown>) : {}
  const armyFaction = keywordSchema.safeParse(fields.armyFaction ?? condition.armyFaction)
  const replaced = z.record(keywordSchema, z.unknown()).safeParse(fields.replace)
  const keyword = keywordSchema.safeParse(fields.replacementFactionKeyword)
  const critical = beyondDistanceCriticalSchema.safeParse(detail)
  return {
    ...(armyFaction.success ? { armyFaction: armyFaction.data } : {}),
    ...(replaced.success && keyword.success && Object.keys(replaced.data).length
      ? { factionReplacement: { units: Object.keys(replaced.data), keyword: keyword.data } }
      : {}),
    ...(critical.success
      ? {
          conversion: {
            beyondInches: critical.data.condition.distanceInches,
            criticalHit: critical.data.trigger.unmodifiedAtLeast,
            successfulRequired: critical.data.trigger.successfulRequired,
          },
        }
      : {}),
  }
}
const carriesSchema = z.object({ kind: z.literal('carries'), wargear: z.array(z.string()) })
/** Names the wargear of each `carries` condition beside its IDs, for a choice no loadout settles. */
function withWargearNames(value: unknown, nameOf: (id: string) => string | undefined): unknown {
  if (Array.isArray(value)) return value.map((item) => withWargearNames(item, nameOf))
  if (!value || typeof value !== 'object') return value
  const carries = carriesSchema.safeParse(value)
  if (carries.success) return { ...value, names: carries.data.wargear.map((id) => nameOf(id) ?? id) }
  return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, withWargearNames(held, nameOf)]))
}

const RULE_NAMING_OPTIONS = new Set(['picks', 'extraUses', 'overrides', 'restricts'])
const optionsMembersSchema = z.record(z.string(), z.unknown())
const namingRulesSchema = z.array(z.looseObject({ rule: refSchema }))
/** Such a When, with its `after`, is one an untriggered Battle-shock entry may take. */
const typedWhenSchema = z.object({ when: z.object({ at: z.string().min(1), after: z.string().min(1).optional() }) })
const targetedSchema = z.object({ target: z.record(z.string(), z.unknown()) })
const timedStratagemEffectSchema = z.object({
  kind: z.enum(['core-stratagem', 'stratagem']),
  effect: z.object({ duration: z.enum(['end-of-phase', 'end-of-turn']) }),
})
const stratagemDetailEffectsSchema = z.object({
  effect: z.unknown().optional(),
  effects: z.unknown().optional(),
  target: z
    .object({ side: z.literal('friendly') })
    .optional()
    .catch(undefined),
})
const stratagemEffectListSchema = z
  .array(z.object({ kind: z.string().optional(), duration: z.unknown().optional(), effect: z.unknown().optional() }))
  .min(1)
const effectDurationSchema = z
  .enum(['phase', 'end-of-phase', 'turn', 'end-of-turn'])
  .transform((value) => (value === 'phase' || value === 'end-of-phase' ? 'phase' : 'turn'))
const effectWithDurationSchema = z.object({ duration: effectDurationSchema })
const targetSideSchema = z.enum(['friendly', 'enemy'])
const targetAlternativeSchema = z.object({ side: targetSideSchema.optional(), more: z.literal(true).optional().catch(undefined) })

const snapShootingDetailSchema = z.object({
  selection: z.object({ rangeInches: snapShootingProfileSchema.shape.range, maxTargets: z.literal(1) }),
  hit: z.object({
    requiresNaturalRoll: snapShootingProfileSchema.shape.hitsOn,
    ignoresBallisticSkill: z.literal(true),
    ignoresModifiers: z.literal(true),
    reRollAllowed: z.literal(false),
    canBeCritical: z.literal(false),
  }),
})
const snapShootingInvocation = z.object({
  effect: z.object({ action: z.literal('shoot'), mode: z.literal('snap-shooting') }),
})

/** Read the mode and its reference together. Other references on the card identify its timing and target restrictions. */
function compactSnapShooting(
  key: string,
  fields: Readonly<Record<string, unknown>>,
  references: readonly z.infer<typeof refSchema>[] | undefined,
) {
  if (key === 'core-rule:snap-shooting') {
    const read = snapShootingDetailSchema.safeParse(fields.detail)
    if (read.success) return { snapShootingProfile: { hitsOn: read.data.hit.requiresNaturalRoll, range: read.data.selection.rangeInches } }
  }
  // Releases predating the reaction block still use the legacy Overwatch reading when compacted again.
  if (key !== 'ability:core.fire-overwatch' || fields.extraAttacks === undefined) return {}
  return {
    snapShootingRule:
      snapShootingInvocation.safeParse(fields.detail).success &&
      references?.some(({ kind, id }) => kind === 'core-rule' && id === 'snap-shooting')
        ? 'core-rule:snap-shooting'
        : null,
  }
}

function stratagemCombatDuration(detail: unknown, hasStratagemTarget: boolean, knowsTargetSide: boolean) {
  const stated = hasStratagemTarget ? stratagemDetailEffectsSchema.safeParse(detail).data : undefined
  if (stated?.effects === undefined) {
    const single = timedStratagemEffectSchema.safeParse(detail).data?.effect.duration
    return effectDurationSchema.safeParse(single).data
  }
  // Focus fire treats a lasting effect with no target side as a defence of the selected unit.
  if (!knowsTargetSide && !stated.target) return undefined
  const effects = stratagemEffectListSchema.safeParse(stated.effects).data
  if (!effects) return undefined
  const durations = effects.map((effect) => {
    const own = effectWithDurationSchema.safeParse(effect).data?.duration
    // An extension carries the repeated effect inside it, as Bastion of Faith does for its second unit.
    if (effect.kind !== 'extend-to-second-unit') return own
    const repeated = effectWithDurationSchema.safeParse(effect.effect).data?.duration
    return effect.duration === undefined || repeated === own ? repeated : undefined
  })
  const common = durations[0]
  // A card-wide duration applies to every combat choice. Without a per-choice link, even an untimed effect prevents that promotion.
  if (!common || !durations.every((value) => value === common)) return undefined
  if (stated.effect !== undefined && effectWithDurationSchema.safeParse(stated.effect).data?.duration !== common) return undefined
  return common
}

/** Match the addresses before removing selection requirements from the carry decision. */
function selectionOnlyRemainders(target: Record<string, unknown> | undefined, remainders: unknown) {
  const branches = stratagemTargetSchema.safeParse(target).data
  const scopes = stratagemTargetRemaindersSchema.safeParse(remainders).data
  const alternatives = target?.oneOf !== undefined
  if (!branches || !scopes || (alternatives && branches.length !== 2)) return false
  const incomplete = branches.flatMap((branch, branchIndex) =>
    branch.flatMap(({ more }, member) =>
      more ? [{ alternative: alternatives ? branchIndex : undefined, member: branch.length > 1 ? member : undefined }] : [],
    ),
  )
  return (
    branches.flat().every(({ side, count, triggering }) => side === 'friendly' && (count !== undefined || triggering === true)) &&
    incomplete.length === scopes.length &&
    incomplete.every(
      ({ alternative, member }) =>
        scopes.filter((entry) => entry.alternative === alternative && entry.member === member && entry.scope === 'selection-only')
          .length === 1,
    )
  )
}

function combatTimingOf(target: Record<string, unknown> | undefined, detail: unknown, hasAddressedEffects: boolean, remainders: unknown) {
  const parsed = target?.oneOf
    ? z.array(targetAlternativeSchema).min(1).safeParse(target.oneOf).data
    : z.array(targetAlternativeSchema).safeParse([target]).data
  const sides = parsed?.map(({ side }) => side) ?? []
  // A choice that may select an enemy cannot be assumed to cover attacks from every enemy.
  const selectionOnly = hasAddressedEffects && remainders !== undefined && selectionOnlyRemainders(target, remainders)
  const side = sides.includes('enemy')
    ? 'enemy'
    : selectionOnly || (sides.length && sides.every((value) => value === 'friendly'))
      ? 'friendly'
      : undefined
  const duration = stratagemCombatDuration(detail, target !== undefined, side !== undefined)
  return {
    ...(side ? { target: side } : {}),
    // A card can name a friendly unit here and leave the affected enemy in the untyped part of its target.
    ...(hasAddressedEffects && (remainders !== undefined || parsed?.some(({ more }) => more)) ? { targetIncomplete: true } : {}),
    ...(selectionOnly ? { targetSelectionOnly: true } : {}),
    ...(duration ? { duration } : {}),
  }
}
const damagedDetailSchema = z.object({
  duration: z.literal('while-threshold-met'),
  modifier: z.object({
    appliesTo: z.literal('attacks-by-this-model'),
    operation: z.literal('subtract'),
    statistic: z.literal('hit-roll'),
    value: z.int().positive(),
  }),
})

const effectRecordSchema = refSchema.extend({
  rulesVersion: z.object({ update: z.string() }),
  data: z.object({ facts: z.unknown().optional(), ruleType: z.unknown().optional() }),
})
const effectDurationDefaultSchema = z.strictObject({ preferTriggerPeriod: z.literal(true), otherwise: z.literal('phase') })
const combatDurationDefaultsSchema = z.strictObject({
  rule: z.strictObject({ kind: z.literal('core-rule'), id: refSchema.shape.id }),
  effects: z
    .array(
      z.strictObject({
        reading: z.int().nonnegative(),
        branch: z.enum(['shown', 'fallback']).optional(),
        choice: z.int().nonnegative(),
        index: z.int().nonnegative(),
      }),
    )
    .min(1),
})

/** Use the linked rule's phase fallback only at the addresses VS Data marks as lacking an endpoint. */
function withDurationDefault(fields: Record<string, unknown>, source: Entry | undefined, phaseDefaults: ReadonlyMap<string, 'phase'>) {
  const defaults = combatDurationDefaultsSchema.safeParse(fields.combatDurationDefaults).data
  if (!defaults || !source?.references?.some((ref) => vsDataKey(ref) === vsDataKey(defaults.rule))) return fields.combatMetadata
  const phase = phaseDefaults.get(vsDataKey(defaults.rule))
  if (!phase) return fields.combatMetadata
  const metadata = combatMetadataSchema.safeParse(fields.combatMetadata).data
  if (!metadata) return fields.combatMetadata
  for (const { reading, branch, choice, index } of defaults.effects) {
    const row = metadata.find((entry) => entry.reading === reading && entry.branch === branch && entry.choice === choice)
    const effect = row?.effects?.find((entry) => entry.index === index)
    if (effect && typeof effect.lasts === 'object') effect.lasts = phase
  }
  return metadata
}

function effectsOf(released: readonly unknown[], update: string, identity: readonly Entry[], release: string) {
  const names = new Map(identity.flatMap((entry) => (entry.name ? [[vsDataKey(entry), entry.name] as const] : [])))
  const identityByRecord = new Map(identity.map((entry) => [vsDataKey(entry), entry]))
  const typedRecords = released.flatMap((record) => {
    const parsed = effectRecordSchema.safeParse(record).data
    if (parsed?.rulesVersion.update !== update) return []
    const facts = effectFactsSchema.safeParse(parsed.data.facts).data
    return facts ? [{ key: vsDataKey(parsed), kind: parsed.kind, ruleType: parsed.data.ruleType, fields: facts.fields }] : []
  })
  const phaseDefaults = new Map(
    typedRecords.flatMap(({ key, kind, fields }) => {
      const entry = identityByRecord.get(key)
      if (kind !== 'core-rule' || !entry || entry.absent || entry.retired || fields.effectDurationDefault === undefined) return []
      const read = effectDurationDefaultSchema.safeParse(fields.effectDurationDefault).data
      return read ? [[key, read.otherwise] as const] : []
    }),
  )
  const effects: VsDataEffectsFile['effects'] = {}
  const referenceRecords = new Map<string, string[]>()
  for (const { key, kind, ruleType, fields } of typedRecords) {
    const blocks: Record<string, unknown> = Object.fromEntries(
      EFFECT_BLOCKS.flatMap((block) => (block in fields ? [[block, fields[block]]] : [])),
    )
    // An unknown field is kept as a marker, so a rule that also states, say, a reserves block is not read as acting
    // only outside a fight (`actsOutsideCombat`); the skipped fields type the record itself, never an effect.
    const unread = Object.keys(fields).filter(
      (field) =>
        !RECORD_FIELDS.has(field) &&
        !(kind === 'core-rule' && CORE_RULE_FIELDS.has(field)) &&
        !(EFFECT_BLOCKS as readonly string[]).includes(field),
    )
    if (unread.length) blocks.unread = unread
    Object.assign(blocks, detailConditionsOf(fields.detail))
    if (key === 'core-rule:scouts' && fields.scoutsTransport !== undefined)
      blocks.scoutsTransport = scoutsTransportSchema.parse(fields.scoutsTransport)
    if (key === 'core-rule:placing-units-in-strategic-reserves') {
      const exclusions = startingReservesDetailSchema.safeParse(fields.detail).data?.select.excludeKeywords
      // The rule uses the plural for the FORTIFICATION keyword on datasheets.
      if (exclusions)
        blocks.startingReserveExclusions = exclusions.map((keyword) => (keyword === 'FORTIFICATIONS' ? 'FORTIFICATION' : keyword))
    }
    if (blocks.reserves && typeof blocks.reserves === 'object' && 'enters' in blocks.reserves)
      blocks.reserveDepartureFromRound = reserveDepartureRoundSchema.safeParse(fields.detail).data?.trigger.earliestBattleRound ?? null
    const acts = EFFECT_BLOCKS.some((block) => !STATE_NO_EFFECT.has(block) && blocks[block] !== undefined)
    // Reserve prompts need the card's target even when it also carries a combat block.
    const target = targetedSchema.safeParse(fields.stratagem).data?.target
    if (acts && blocks.reserves && fields.stratagem !== undefined)
      blocks.stratagemTarget = target && target.side !== 'enemy' ? target : { unresolved: 'No typed friendly reserve target' }
    else if (acts && !blocks.combat && target && !('unresolved' in target) && target.side !== 'enemy') blocks.stratagemTarget = target
    if (blocks.combat || blocks.stratagemTarget) {
      const metadata = combatMetadataSchema.safeParse(fields.combatMetadata).data
      const hasAddressedEffects =
        fields.combatAttackerScopes !== undefined || metadata?.some((choice) => Boolean(choice.effects?.length)) === true
      const timing = combatTimingOf(target, fields.detail, hasAddressedEffects, fields.stratagemTargetRemainders)
      if (Object.keys(timing).length) blocks.stratagemCombat = timing
    }
    // Keep compound targets even when the card's action, such as a redirect, has no executable reading.
    if (!acts && !blocks.combat && target?.allOf && vsDataReleaseAtLeast(release, 21) && stratagemTargetSchema.safeParse(target).success)
      blocks.stratagemTarget = target
    if (key === 'core-ability:damaged' && vsDataReleaseAtLeast(release, 17)) {
      const damaged = damagedDetailSchema.safeParse(fields.detail).data
      if (damaged) blocks.damagedHitModifier = -damaged.modifier.value
    }
    const references = z.array(refSchema).optional().parse(blocks.references)
    Object.assign(blocks, compactSnapShooting(key, fields, references))
    for (const field of COMPANION_FIELDS) if (field in fields) blocks[field] = fields[field]
    if (
      kind === 'ability' &&
      (ruleType === 'stratagem' || ruleType === 'core-stratagem') &&
      blocks.combatMetadata !== undefined &&
      fields.combatDurationDefaults !== undefined
    )
      blocks.combatMetadata = withDurationDefault(fields, identityByRecord.get(key), phaseDefaults)
    if (!Object.keys(blocks).length) continue
    if (references) {
      const records = references.map(vsDataKey)
      referenceRecords.set(key, records)
      blocks.references = [...new Set(records.flatMap((record) => names.get(record) ?? []))]
    }
    // Older readers validate options strictly. Keep the names there and put the matching
    // kind:id keys beside the block, in the same order as its entries.
    const options = optionsMembersSchema.safeParse(blocks.options)
    if (options.success) {
      const optionRuleRecords: Record<string, string[]> = {}
      blocks.options = Object.fromEntries(
        Object.entries(options.data).map(([member, value]) => {
          const entries = RULE_NAMING_OPTIONS.has(member) ? namingRulesSchema.safeParse(value) : null
          if (!entries?.success) return [member, value]
          const records = entries.data.map(({ rule }) => vsDataKey(rule))
          optionRuleRecords[member] = records
          return [member, entries.data.map((entry, index) => ({ ...entry, rule: names.get(records[index]!) ?? records[index]! }))]
        }),
      )
      if (Object.keys(optionRuleRecords).length) blocks.optionRuleRecords = optionRuleRecords
    }
    // Offline readers from before the model links validate the embarking block as a closed object.
    const embarking = vsDataEffectBlocksSchema.shape.embarking.safeParse(blocks.embarking).data
    if (embarking && 'with' in embarking && embarking.with === 'own-unit' && embarking.modelIds) {
      const { modelIds, ...legacyEmbarking } = embarking
      blocks.embarking = legacyEmbarking
      blocks.embarkingModelIds = modelIds
    }
    const coreStratagems = readCoreStratagems(blocks.coreStratagems)
    if (coreStratagems.length && Array.isArray(blocks.coreStratagems)) {
      if (coreStratagems.length < blocks.coreStratagems.length) blocks.unread = [...unread, 'coreStratagems']
      // Older clients parse this whole array strictly. A new entry must not hide an old one.
      const extended = coreStratagems.filter((entry) => entry.target === 'friendly' || entry.sharedLimit)
      const original = coreStratagems.filter((entry) => !extended.includes(entry))
      if (original.length < blocks.coreStratagems.length) {
        if (original.length) blocks.coreStratagems = original
        else delete blocks.coreStratagems
      }
      if (extended.length) blocks.extendedCoreStratagems = extended
    }
    if (blocks.combat) blocks.combat = withWargearNames(blocks.combat, (id) => names.get(vsDataKey({ kind: 'wargear', id })))
    // A Battle-shock entry may leave out its trigger only on a Stratagem whose When VS Data types; a test for the unit
    // the When names needs the event, its `after`, that names it.
    const when = typedWhenSchema.safeParse(fields.stratagem)
    const battleShockBlock = !when.success
      ? triggeredBattleShockBlock
      : when.data.when.after === undefined
        ? untriggeringBattleShockBlock
        : vsDataEffectBlocksSchema.shape.battleShock
    // An unreadable block is held back as VS Data holds back its own, except an attachment block giving an unknown
    // role, which stops the release: holding it back would drop a host or misread its role.
    for (const block of EFFECT_BLOCKS) {
      if (!(block in blocks)) continue
      const read = (block === 'battleShock' ? battleShockBlock : vsDataEffectBlocksSchema.shape[block]).safeParse(blocks[block])
      if (read.success) continue
      if (block === 'attachment' && typeof blocks[block] === 'object' && blocks[block] !== null && 'role' in blocks[block])
        throw new Error(
          `${key}: its attachment block gives a role Praetorium cannot place (${read.error.issues.map((issue) => issue.message).join('; ')})`,
        )
      if (block === 'options') delete blocks.optionRuleRecords
      blocks[block] = { unresolved: `Praetorium cannot read this ${block} block` }
    }
    effects[key] = blocks
  }
  compactOptionIdentities(effects, referenceRecords)
  return effects
}

/**
 * Reduces a verified release to the one file Praetorium reads, so the snapshot does not carry thousands of record
 * files; the unpacked release is removed.
 */
const UNCREDITED = /battle\s*base|bsdata|wahapedia/i

/** No release can bring a credit for a source Praetorium never credits to a page or the API. */
function refuseUncreditedSources(record: z.infer<typeof recordSchema>) {
  const texts = [record.source, ...(record.data.citations ?? []), record.attribution].flatMap((held) =>
    Object.values(held ?? {}).filter((value): value is string => typeof value === 'string'),
  )
  const named = texts.find((text) => UNCREDITED.test(text))
  if (named) throw new Error(`VS Data record ${vsDataKey(record)} credits ${named}, a source Praetorium never credits`)
}

/**
 * A battle's length and bonus are not read per pack, so a pack printing others would silently be played by Praetorium's
 * numbers.
 */
function refuseUnplayedBattleLength(pack: VsDataMissionPack) {
  if (pack.battleRounds && pack.battleRounds.count !== BATTLE_ROUNDS)
    throw new Error(`VS Data mission pack ${pack.id} lasts ${pack.battleRounds.count} battle rounds; battles play ${BATTLE_ROUNDS}`)
  if (pack.battleReady && pack.battleReady.vp !== PAINTED_ARMY_POINTS)
    throw new Error(`VS Data mission pack ${pack.id} pays ${pack.battleReady.vp} VP battle ready; battles pay ${PAINTED_ARMY_POINTS}`)
}

/** Keyed by the rule's VS Data ID. */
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
 * In the words `swapOf` gives a printed swap, so the two are equal only when every number is; a printed `at` is not
 * compared, as `NEW_ORDERS` holds no moment within the phase.
 */
const NEW_ORDERS_PLAYED = `${NEW_ORDERS.cp} CP, once a ${NEW_ORDERS.limit}, in the ${NEW_ORDERS.phases?.join(' or ') ?? 'any'} phase, discarding 1 and drawing 1`

type DetailPath = readonly (string | number)[]
type PlayedValue = string | number | boolean
type PlayedNumber = {
  field?: string
  detail: DetailPath
  played: PlayedValue
  readDetail?: (value: unknown) => unknown
}
type PlayedNumbers = { numbers: readonly PlayedNumber[]; detailSchema?: z.ZodType } & (
  | { block: string; schema: z.ZodType<Record<string, unknown>> }
  | { block?: never; schema?: never }
)

const detailChecks = (prefix: DetailPath, values: Readonly<Record<string, PlayedValue>>): PlayedNumber[] =>
  Object.entries(values).map(([field, played]) => ({ detail: [...prefix, field], played }))

const naturalRolls = (critical: 'critical-hit' | 'critical-wound') => [
  ...detailChecks(['rows', 0], { result: 'fail' }),
  ...detailChecks(['rows', 0, 'if'], { unmodifiedRoll: ATTACK_ROLL.failsOn }),
  ...detailChecks(['rows', 1], { result: critical }),
  ...detailChecks(['rows', 1, 'if'], { unmodifiedRoll: ATTACK_ROLL.criticalOn }),
]

const halfStrength = 1 / DOUBLE_STRENGTH_RATIO
const woundRows: readonly [number, Record<string, number>][] = [
  [woundTarget(2, 1), { minInclusive: DOUBLE_STRENGTH_RATIO }],
  [woundTarget(3, 2), { minExclusive: 1, maxExclusive: DOUBLE_STRENGTH_RATIO }],
  [woundTarget(1, 1), { equalTo: 1 }],
  [woundTarget(2, 3), { minExclusive: halfStrength, maxExclusive: 1 }],
  [woundTarget(1, 2), { maxInclusive: halfStrength }],
]

// A changed comparator changes a boundary even when the number itself is the same.
const woundTableDetail = z.object({
  requiredResult: z
    .array(z.object({ strengthToToughnessRatio: z.record(z.string(), z.unknown()).optional() }))
    .refine((rows) =>
      rows.every(({ strengthToToughnessRatio }, index) => {
        const ratio = woundRows[index]?.[1]
        return ratio !== undefined && Object.keys(strengthToToughnessRatio ?? {}).every((operator) => Object.hasOwn(ratio, operator))
      }),
    )
    .optional(),
})

// The release spells the group size in the key, so a new group size needs a reader update.
const blastDetail = z
  .looseObject({ perFive: z.record(z.string(), z.unknown()).optional() })
  .refine((detail) => Object.keys(detail).every((key) => key === 'perFive' || !key.startsWith('per')), { path: ['perFive'] })

const characteristicBound = (name: string, modifier: number) =>
  Number.parseInt(adjustedCharacteristic({ name, value: '2' }, modifier, []).value, 10)

const bonusCp = (field: string): PlayedNumbers => ({ numbers: detailChecks([], { [field]: BONUS_CP_PER_ROUND }) })

const TACTICAL_DRAW: PlayedNumbers = {
  block: 'tacticalDraw',
  schema: z.strictObject({ draw: z.int().positive(), phase: z.literal('command'), at: z.enum(['phase-start', 'phase-end']) }),
  numbers: [{ field: 'draw', detail: ['commandStart', 'draw'], played: TACTICAL_HAND_SIZE }],
}

/** By VS Data record ID, with each number's path in releases that printed it only in `detail`. */
const PLAYED_NUMBERS = new Map<string, PlayedNumbers>([
  [
    'placing-units-in-strategic-reserves',
    {
      block: 'reservesLimit',
      schema: z.strictObject({ percent: z.int().min(1).max(100) }),
      numbers: [{ field: 'percent', detail: ['pointsCap', 'percentOfBattleSizeLimit'], played: STRATEGIC_RESERVES_PERCENT }],
    },
  ],
  [
    'arriving-from-strategic-reserves',
    {
      block: 'reservesArrival',
      schema: z.strictObject({ fromRound: z.int().positive(), destroyedAfterRound: z.int().positive() }),
      numbers: [
        { field: 'fromRound', detail: ['arrival', 'earliestBattleRound'], played: ARRIVAL_ROUNDS.first },
        { field: 'destroyedAfterRound', detail: ['lateDestruction', 'battleRound'], played: ARRIVAL_ROUNDS.last },
      ],
    },
  ],
  ['chapter-approved.tactical-secondary-missions', TACTICAL_DRAW],
  ['event-companion.tactical-missions', TACTICAL_DRAW],
  ['event-companion.tactical-missions.dominatus', TACTICAL_DRAW],
  ['event-companion.tactical-missions.doubles', TACTICAL_DRAW],
  ['event-companion.tactical-missions.teams', TACTICAL_DRAW],
  ['hit-rolls', { numbers: naturalRolls('critical-hit') }],
  [
    'wound-rolls',
    {
      detailSchema: woundTableDetail,
      numbers: [
        ...naturalRolls('critical-wound'),
        ...woundRows.flatMap(([atLeast, ratio], row) => [
          ...detailChecks(['requiredResult', row], { atLeast }),
          ...detailChecks(['requiredResult', row, 'strengthToToughnessRatio'], ratio),
        ]),
      ],
    },
  ],
  [
    'profiles.modifiers',
    {
      numbers: [
        ...detailChecks(['diceRolls', 'hitAndWound'], {
          maxNetModifier: ATTACK_ROLL.maxModifier,
          atOrBetterThan: ATTACK_ROLL.maxModifier + 1,
          atOrWorseThan: -ATTACK_ROLL.maxModifier - 1,
          becomes: -ATTACK_ROLL.maxModifier,
          becomesPositive: ATTACK_ROLL.maxModifier,
        }),
        ...detailChecks(['bounds'], {
          'A-min': characteristicBound('A', -100),
          'AP-worst': characteristicBound('AP', 100),
          'BS-forbiddenAtOrBetter': `${ATTACK_SKILL.best - 1}+`,
          'BS-forbiddenAtOrWorse': `${ATTACK_SKILL.worst + 1}+`,
          'D-min': characteristicBound('D', -100),
          'InSv-forbiddenAtOrBetter': `${BEST_SAVE - 1}+`,
          'M-minInches': characteristicBound('M', -100),
          'range-minInches': characteristicBound('Range', -100),
          'S-min': characteristicBound('S', -100),
          'Sv-forbiddenAtOrBetter': `${BEST_SAVE - 1}+`,
          'T-min': characteristicBound('T', -100),
          'WS-forbiddenAtOrBetter': `${ATTACK_SKILL.best - 1}+`,
          'WS-forbiddenAtOrWorse': `${ATTACK_SKILL.worst + 1}+`,
        }),
      ],
    },
  ],
  [
    'blast',
    {
      detailSchema: blastDetail,
      numbers: [
        // The divisor is encoded in the field name. The record has no separate number here.
        {
          detail: ['perFive'],
          played: GROUPED_ATTACK_DICE.perModels,
          readDetail: () => 5,
        },
        ...detailChecks(['perFive', 'base'], { addDice: UNNUMBERED_BLAST_DICE }),
        ...detailChecks([], { rounding: GROUPED_ATTACK_DICE.rounding }),
      ],
    },
  ],
  ['cleave', { numbers: detailChecks(['effect'], { perModels: GROUPED_ATTACK_DICE.perModels, rounding: GROUPED_ATTACK_DICE.rounding }) }],
  [
    'indirect-shooting',
    {
      numbers: [
        ...detailChecks(['whileShooting'], {
          coverForTargetOfIndirectFire: INDIRECT_SHOOTING.cover,
          hitRerollsAllowed: INDIRECT_SHOOTING.rerolls,
          unmodifiedHitRollFailureUpTo: INDIRECT_SHOOTING.hitsOn.unobserved - 1,
        }),
        ...detailChecks(['whileShooting', 'unmodifiedHitRollFailureWithStationaryObserver'], {
          upTo: INDIRECT_SHOOTING.hitsOn.spotted - 1,
        }),
      ],
    },
  ],
  [
    'plunging-fire',
    {
      // The simulator takes terrain eligibility from the player's Plunging Fire setting.
      numbers: [...detailChecks([], { attack: PLUNGING_FIRE.phase }), ...detailChecks(['effect'], { improveBy: PLUNGING_FIRE.improveBy })],
    },
  ],
  ['event-companion.gain-core-cp-08-02', bonusCp('maxExtraCpPerBattleRoundPerForce')],
  ['event-companion.generating-command-points', bonusCp('extraCPCap')],
  ['event-companion.generating-command-points.dominatus', bonusCp('extraCPCap')],
  ['event-companion.generating-command-points.teams', bonusCp('extraCPCap')],
])

function refuseUnplayedNumbers(rule: string, fields: Record<string, unknown>, { block, schema, detailSchema, numbers }: PlayedNumbers) {
  const typed = block && fields[block] !== undefined ? schema.safeParse(fields[block]) : undefined
  if (typed && !typed.success) throw new Error(`${rule} gives a ${block} this build cannot read`)
  if (detailSchema && fields.detail !== undefined) {
    const detail = detailSchema.safeParse(fields.detail)
    if (!detail.success) {
      const location = ['detail', ...(detail.error.issues[0]?.path ?? [])].join('.')
      throw new Error(`${rule} gives a ${location} this build cannot read`)
    }
  }
  for (const number of numbers) {
    const fromBlock = typed?.success && number.field !== undefined
    const named = fromBlock ? `${block}.${number.field}` : `detail.${number.detail.join('.')}`
    const read =
      typed?.success && number.field !== undefined
        ? typed.data[number.field]
        : number.detail.reduce<unknown>(
            (held, key) => (held && typeof held === 'object' ? (held as Record<string, unknown>)[key] : undefined),
            fields.detail,
          )
    if (read === undefined) continue
    const printed = !fromBlock && number.readDetail ? number.readDetail(read) : read
    if (typeof printed !== typeof number.played) throw new Error(`${rule} gives a ${named} this build cannot read`)
    if (printed !== number.played) throw new Error(`${rule} gives ${named} ${String(printed)}; battles play ${number.played}`)
  }
}

/**
 * The engine plays these values independently of VS Data. A release without the typed block or detail can still be played
 * with the engine's existing rules. A release stating a different value would play incorrectly and is refused.
 */
function refuseUnplayedCoreRule(record: z.infer<typeof recordSchema>) {
  if (record.kind !== 'core-rule') return
  const block = PLAYED_BLOCKS.get(record.id)
  const numbers = PLAYED_NUMBERS.get(record.id)
  if ((!block && !numbers) || !z.object({ format: z.literal('vs-data-facts') }).safeParse(record.data.facts).success) return
  const rule = `VS Data core rule ${record.id}`
  const facts = playedFactsSchema.safeParse(record.data.facts)
  if (!facts.success)
    throw new Error(`${rule} gives vs-data-facts this build cannot read, so it cannot check its ${block ?? numbers?.block ?? 'detail'}`)
  if (numbers) refuseUnplayedNumbers(rule, facts.data.fields, numbers)
  const printed = block ? facts.data.fields[block] : undefined
  if (!block || printed === undefined) return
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
  // Some Kill Team models' Spanish and Italian names end in a full stop and would read as the card's sentence.
  const names = joinNames(release, { keep: (spelling) => !spelling.endsWith('.') })
  for (const id of new Set([...Object.keys(units), ...Object.keys(names.units)])) wanted.add(vsDataKey({ kind: 'unit', id }))
  const current = identity.filter((entry) => !entry.retired)
  const entries = current.filter((entry) => wanted.has(vsDataKey(entry)))
  // A record retired into exactly one kept successor redirects to it, in a map of its own and never over a name an
  // active record holds; one retired into several reads, on a unit's datasheet, as the only successor referencing that
  // unit.
  const { redirects, unitRedirects } = joinRedirects(release, { keep: (entry) => wanted.has(vsDataKey(entry)) })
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
  const sharedBy = new Map(
    records.flatMap(({ kind, id, data }) => (kind === 'ability' && data.sharedBy ? [[id, data.sharedBy] as const] : [])),
  )
  if (sharedBy.size) {
    for (const entry of current) {
      if (entry.kind !== 'ability' || entry.absent || !sharedBy.has(entry.id)) continue
      for (const ref of entry.references ?? []) {
        const unit = ref.kind === 'unit' ? units[ref.id] : undefined
        if (unit && !unit.shared?.includes(entry.id)) (unit.shared ??= []).push(entry.id)
      }
    }
  }
  // A release built from several app data builds names the latest.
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
    ...(sharedBy.size ? { sharedBy: Object.fromEntries(sharedBy) } : {}),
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
    effects: effectsOf(released, manifest.rulesVersion.update, identity, manifest.release),
  }
  fs.writeFileSync(file, `${JSON.stringify(compact)}\n`)
  fs.writeFileSync(vsDataEffectsPath(file), `${JSON.stringify(effects)}\n`)
}

export function writeVsDataConstruction(directory: string, file: string) {
  fs.writeFileSync(file, JSON.stringify(vsDataConstructionOf(openVsDataRelease(directory))))
}

function vsDataConstructionOf(release: OpenRelease): VsDataConstruction {
  const construction = vsDataConstructionSchema.parse(joinConstruction(release))
  // A release without patrols adds no kind, so the prices revision hashed from its file stays as it was.
  const patrols = release.records([COMBAT_PATROLS], 'combat-patrol')
  if (patrols.length) {
    const rulesOf = patrolRuleReader(release)
    construction.definitions['combat-patrol'] = vsDataRecordsSchema.parse(
      Object.fromEntries(patrols.map(({ id, data }) => [id, { name: release.nameOf('combat-patrol', id), data: rulesOf(data) }])),
    )
  }
  return construction
}

/** VS Data can hold a summary back, so its words are not read here. */
const patrolRuleRecordSchema = z.object({
  data: recordSchema.shape.data.pick({ ruleType: true, cp: true, detachment: true, stratagem: true, facts: true }),
})
const patrolRuleRefs = z.array(z.object({ kind: z.enum(['ability', 'patrol-rule']), id: z.string() }))

/**
 * Each rule gets its name, type and a Stratagem's cost and timing, so a list and a battle read a patrol's rules off its
 * definition; the words stay in the summaries.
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

const openVsDataRelease = (directory: string) =>
  openRelease((name) => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8')) as unknown)
