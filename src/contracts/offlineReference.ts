import type { RuntimeData } from './runtimeData'
import type { TextFacts, VsRecordFacts } from '../core/textFacts'
import { catalogueEditionSchema, type CatalogueEdition } from '../core/catalogueEdition'
import { catalogueReferencePolicySchema } from '../core/catalogueReferencePolicy'
import { restoreReferenceText, shareReferenceText } from './sharedReferenceText'

/**
 * A BSData source file as a download carries it; only a release from before the tree went reads
 * one.
 */
type CatalogueFile = Record<string, unknown>

/**
 * A device on a release from before the tree went builds its index from these, and reads the same
 * empty tree the service did.
 */
export const TREELESS_FILES: readonly CatalogueFile[] = [
  { gameSystem: { id: 'vs-only', name: 'VS only', costTypes: [{ id: 'pts', name: 'pts' }] } },
]

export type OfflineConstructionSource = {
  edition?: CatalogueEdition
  datacardExcludedCatalogueIds?: string[]
  /**
   * 2 marks a rules version downloaded with no tree (`TREELESS_FILES`), so a release that would
   * misread such a part refuses it and asks the service.
   */
  version: 1 | 2
  revision: string
  files: CatalogueFile[]
  /** A download saved before VS Data named them has none. */
  keywords?: string[]
  /** By BSData entry id; a download saved before VS Data typed bases has none. */
  baseSizes?: Record<string, string>
  /**
   * Always empty, and read by nothing: only an earlier release requires it (`constructionPart`).
   */
  mfm?: RuntimeData
  /** By BSData ID; a download saved before VS Data priced lists has none. */
  vsPoints?: RuntimeData
  /**
   * Record facts are as `downloadedRoster` holds them, or a record map in an older download; one
   * saved before VS Data checked lists has none.
   */
  vsRoster?: RuntimeData
  /** A download saved before datasheets printed them has none. */
  vsProfiles?: RuntimeData
  rules: RuntimeData
  /**
   * By ID for every rules version, which imports read New Recruit's lists by; a download saved
   * before this part existed names entries from its catalogue.
   */
  importEntryNames?: RuntimeData
}

/** Many texts share one VS Data record's facts, so each distinct facts is held once. */
export type DownloadedTextFacts = { facts: TextFacts[]; keys: [string, number][] }

export function downloadedTextFacts(facts: ReadonlyMap<string, TextFacts>): DownloadedTextFacts {
  const at = new Map<string, number>()
  const keys = [...facts].map(([key, value]): [string, number] => {
    const json = JSON.stringify(value)
    if (!at.has(json)) at.set(json, at.size)
    return [key, at.get(json)!]
  })
  return { facts: [...at.keys()].map((json) => JSON.parse(json) as TextFacts), keys }
}

export function textFactsByKey(saved: DownloadedTextFacts | ReadonlyMap<string, TextFacts>): ReadonlyMap<string, TextFacts> {
  return saved instanceof Map
    ? saved
    : new Map((saved as DownloadedTextFacts).keys.map(([key, at]) => [key, (saved as DownloadedTextFacts).facts[at]!]))
}

/**
 * The distinct facts go under their own field, so a reader from before them sees a download without
 * record facts rather than misreading them as a record map.
 */
export function downloadedRoster<R extends { facts?: VsRecordFacts }>(roster: R) {
  if (!roster.facts) return roster
  const { facts, ...rest } = roster
  return { ...rest, downloadedFacts: downloadedTextFacts(new Map(Object.entries(facts))) }
}

/**
 * Drops each summary's source and citations, which no screen shows and which would take parts past
 * their size limit; a summary is known by its questions beside its blocks or parts.
 */
export function offlineSummaries<T>(value: T): T {
  if (Array.isArray(value)) return value.map(offlineSummaries) as T
  if (!value || typeof value !== 'object') return value
  const held = value as Record<string, unknown>
  if (Array.isArray(held.questions) && ('blocks' in held || 'parts' in held)) {
    const { source: _source, citations: _citations, ...summary } = held
    return summary as T
  }
  return Object.fromEntries(Object.entries(held).map(([key, field]) => [key, offlineSummaries(field)])) as T
}

export type OfflineConstructionBase = { base: true; version: 1; revision: string; edition: CatalogueEdition }
export type OfflineConstructionData = OfflineConstructionSource & {
  shared?: true
  editions?: (OfflineConstructionSource | OfflineConstructionBase)[]
}
/** Apart from its rules, which battles read alone, and from VS Data's, its own part. */
export type OfflineConstructionCatalogue = Omit<OfflineConstructionSource, 'rules'> & { editions: OfflineConstructionBase[] }
/** Apart so neither it nor the catalogue's nears a part's limit. */
export type OfflineConstructionVs = Pick<OfflineConstructionSource, 'vsRoster' | 'vsPoints' | 'vsProfiles'>
export type OfflineConstructionRules = Pick<OfflineConstructionSource, 'revision' | 'rules'>
/** Apart from the rules so neither part nears its limit. */
export type OfflineConstructionImportNames = Pick<OfflineConstructionSource, 'importEntryNames'>

/**
 * Separate gzip JSON parts, so a device decodes only what a page reads; a download published before
 * VS Data or the import names had their own part keeps the first in the catalogue's and has none of
 * the second.
 */
export type OfflineReferenceVersion = {
  revision: string
  reference: { core: string; search: string; parts: Record<string, string> }
  construction: { catalogue: string; rules: string; vs?: string; importNames?: string; editions: Record<string, string> }
}
export type OfflineAppVersion = { revision: string; css: string; script: string }

/**
 * The published version whose parts the device stores, and the other rules versions it keeps once
 * needed.
 */
export type OfflineReferenceData = {
  version: 2
  savedAt: number
  appRevision: string
  download: OfflineReferenceVersion
  editions: string[]
}
/**
 * Kept apart from the download's record so the native shell never injects them. The page draws its own logo now, but a
 * new page can still package the app script of the release before, which shows this one.
 */
export type OfflineAssets = { css: string; logo: string }

export type ReferenceQuery = { key: readonly unknown[]; data: unknown }

export const MAX_OFFLINE_BYTES = 100_000_000
/** Bounds what one page read decodes. */
export const MAX_REFERENCE_PART_BYTES = 5_000_000
/** Pages decode these only for offline roster work. */
export const MAX_CONSTRUCTION_PART_BYTES = 48_000_000
const MAX_PARTS = 2_000

const OWN_PARTS = new Set(['faction', 'combat-units', 'collection-units', 'reference-changes', 'import-translations'])

/** Null for the core most pages read. */
export function referencePart(key: readonly unknown[]): string | null {
  if (key[0] === 'faction-datasheets' || key[0] === 'datasheet-slug' || key[0] === 'detachment-detail')
    return typeof key[1] === 'string' ? `faction:${key[1]}` : null
  if (key[0] === 'terrain-references') return `terrain:${key.slice(2).join(',')}`
  if (key[0] === 'rule-summary-records') return typeof key[1] === 'string' ? `rule-summaries:${key[1]}` : null
  if (key[0] === 'rule-units') return `rule-units:${typeof key[1] === 'string' ? key[1] : 'current'}`
  return OWN_PARTS.has(String(key[0])) ? String(key[0]) : null
}

/**
 * Half a part's limit, so the answer can grow by more slices rather than fail the build at the
 * limit.
 */
export const QUERY_SLICE_BYTES = 2_500_000

/**
 * A rules version's VS Data units outgrew one part's limit; a release from before the split finds
 * no part of the name it reads and asks the service.
 */
export const isSlicedQuery = (key: readonly unknown[]) => key[0] === 'rule-units'

type RecordsAnswer = Record<string, Record<string, unknown>>

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** Each slice holds an in-order run of every field's entries, which `joinSlices` restores. */
export function sliceAnswer(value: RecordsAnswer, count: number): RecordsAnswer[] {
  return Array.from({ length: count }, (_, at) =>
    Object.fromEntries(
      Object.entries(value).map(([field, held]) => {
        const entries = Object.entries(held)
        const size = Math.ceil(entries.length / count)
        return [field, Object.fromEntries(entries.slice(at * size, (at + 1) * size))]
      }),
    ),
  )
}

/** Undefined when any slice is missing. */
export function joinSlices(slices: readonly unknown[]): RecordsAnswer | undefined {
  if (!slices.length || !slices.every(isRecord)) return undefined
  const [first, ...rest] = slices as RecordsAnswer[]
  return Object.fromEntries(
    Object.keys(first!).map((field) => [field, Object.assign({}, ...[first!, ...rest].map((slice) => slice[field]))]),
  )
}

/** Null when the download holds neither the part nor numbered slices of it. */
export function partAssets(parts: Readonly<Record<string, string>>, part: string): string[] | null {
  if (Object.hasOwn(parts, part)) return [parts[part]!]
  const slices: string[] = []
  while (Object.hasOwn(parts, `${part}/${slices.length}`)) slices.push(parts[`${part}/${slices.length}`]!)
  return slices.length ? slices : null
}

export const encodeReferencePart = (value: unknown) => JSON.stringify(shareReferenceText(value))

export function decodeReferencePart(json: string): unknown {
  const { value, texts } = JSON.parse(json) as { value: unknown; texts: unknown }
  return restoreReferenceText(value, texts, json.length)
}

export const queryIndex = (part: unknown) => new Map((part as ReferenceQuery[]).map((entry) => [JSON.stringify(entry.key), entry.data]))

const ASSET = /^\/(?:assets|catalogue-assets\/[a-f0-9]{64})\/(?:reference|construction)-[a-f0-9]{64}\.bin$/
const directoryOf = (asset: string) => asset.slice(0, asset.lastIndexOf('/'))

export function referenceAssets(version: OfflineReferenceVersion) {
  return [
    version.reference.core,
    version.reference.search,
    ...Object.values(version.reference.parts),
    version.construction.catalogue,
    version.construction.rules,
    ...(version.construction.vs ? [version.construction.vs] : []),
    ...(version.construction.importNames ? [version.construction.importNames] : []),
    ...Object.values(version.construction.editions),
  ]
}

const isAssetMap = (value: unknown, limit: number): value is Record<string, string> =>
  Boolean(value) &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value as object).length <= limit &&
  Object.values(value as object).every((asset) => typeof asset === 'string')

export function isOfflineReferenceVersion(value: unknown): value is OfflineReferenceVersion {
  const version = value as OfflineReferenceVersion | null
  if (
    typeof version?.revision !== 'string' ||
    !/^[a-f0-9]{64}$/.test(version.revision) ||
    !version.reference ||
    typeof version.reference !== 'object' ||
    !version.construction ||
    typeof version.construction !== 'object' ||
    !isAssetMap(version.reference.parts, MAX_PARTS) ||
    !isAssetMap(version.construction.editions, 16)
  )
    return false
  const assets = referenceAssets(version)
  return assets.every((asset) => typeof asset === 'string' && ASSET.test(asset) && directoryOf(asset) === directoryOf(assets[0]!))
}

export function isOfflineReferenceData(value: unknown): value is OfflineReferenceData {
  const data = value as OfflineReferenceData | null
  return (
    data?.version === 2 &&
    Number.isFinite(data.savedAt) &&
    typeof data.appRevision === 'string' &&
    isOfflineReferenceVersion(data.download) &&
    Array.isArray(data.editions) &&
    data.editions.every((id) => typeof id === 'string' && Object.hasOwn(data.download.construction.editions, id))
  )
}

export function isConstructionData(construction: OfflineConstructionData): boolean {
  return (
    isConstructionSource(construction) &&
    (construction.shared === undefined || (construction as { shared?: unknown }).shared === true) &&
    (construction.editions === undefined ||
      (Array.isArray(construction.editions) &&
        construction.editions.length <= 16 &&
        new Set(construction.editions.map((source) => source?.edition?.id)).size === construction.editions.length &&
        construction.editions.every(
          (edition) =>
            edition !== null &&
            typeof edition === 'object' &&
            ('base' in edition
              ? (edition as { base: unknown }).base === true &&
                edition.version === 1 &&
                typeof edition.revision === 'string' &&
                edition.revision.length > 0
              : isConstructionSource(edition)) &&
            catalogueEditionSchema.safeParse(edition.edition).success,
        )))
  )
}

function isConstructionSource(data: OfflineConstructionSource) {
  return (
    (data?.version === 1 || data?.version === 2) &&
    typeof data.revision === 'string' &&
    data.revision.length > 0 &&
    Array.isArray(data.files) &&
    data.files.length <= 1_000 &&
    data.files.every((file) => typeof file === 'object' && file !== null) &&
    data.rules !== undefined &&
    (data.keywords === undefined || (Array.isArray(data.keywords) && data.keywords.every((name) => typeof name === 'string'))) &&
    (data.baseSizes === undefined ||
      (typeof data.baseSizes === 'object' && Object.values(data.baseSizes).every((size) => typeof size === 'string'))) &&
    (data.datacardExcludedCatalogueIds === undefined || catalogueReferencePolicySchema.safeParse(data).success)
  )
}
