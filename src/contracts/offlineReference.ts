import type { RuntimeData } from './runtimeData'
import type { TextFacts, VsRecordFacts } from '../core/textFacts'
import type { CatalogueFile } from '../core/catalogue'
import { catalogueEditionSchema, type CatalogueEdition } from '../core/catalogueEdition'
import { catalogueReferencePolicySchema } from '../core/catalogueReferencePolicy'
import { restoreReferenceText, shareReferenceText } from './sharedReferenceText'

export type OfflineConstructionSource = {
  edition?: CatalogueEdition
  datacardExcludedCatalogueIds?: string[]
  version: 1
  revision: string
  files: CatalogueFile[]
  /**
   * What the rules read from the texts `files` hold as tokens (`DownloadedTextFacts`, or a map of every key's facts in a
   * download saved before keys shared them); a download saved before they were tokens has words instead.
   */
  definitionFacts?: RuntimeData
  datacards: RuntimeData
  /** The rules version's weapon and core abilities by name; a download saved before VS Data named them has none. */
  keywords?: string[]
  /** Each datasheet's VS Data base size text by BSData entry id; a download saved before VS Data typed bases has none. */
  baseSizes?: Record<string, string>
  mfm: RuntimeData
  /** The rules version's VS Data prices by BSData ID; a download saved before VS Data priced lists has none. */
  vsPoints?: RuntimeData
  /**
   * The rules version's VS Data roster definitions, their record facts as `downloadedRoster` holds them, or as a record
   * map in a download saved before; a download saved before VS Data checked lists has none.
   */
  vsRoster?: RuntimeData
  /** The rules version's VS Data stat lines; a download saved before datasheets printed them has none. */
  vsProfiles?: RuntimeData
  rules: RuntimeData
  /**
   * The names BSData gave every entry a list can name, frozen by ID for every rules version, which imports read New
   * Recruit's lists by; a download saved before they had their own part has none, and imports name entries from its catalogue.
   */
  importEntryNames?: RuntimeData
}

/** Each distinct facts once, and every text key by the facts it reads, as many texts share one VS Data record's. */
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
 * VS Data roster definitions with the facts of their rule records each distinct once, as many records read alike (the
 * same save or weapon grant on several datasheets). They go under their own field, so a reader from before them sees a
 * download without record facts rather than misreading them as a record map. Downloads in this shape carry
 * `OFFLINE_REFERENCE_FORMAT`, which such a reader refuses, and every reader still takes both shapes, which devices hold.
 */
export function downloadedRoster<R extends { facts?: VsRecordFacts }>(roster: R) {
  if (!roster.facts) return roster
  const { facts, ...rest } = roster
  return { ...rest, downloadedFacts: downloadedTextFacts(new Map(Object.entries(facts))) }
}

/**
 * A reference answer as a device holds it: every VS Data summary in it without the official source and citations it was
 * checked against, which no screen shows and which would take the download's parts past their size limit. The server
 * keeps them for the reference API. A summary is known by its shape, its questions beside its blocks or parts.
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
/** The current rules' construction data with the other rules versions a device loaded, each sharing its data. */
export type OfflineConstructionData = OfflineConstructionSource & {
  shared?: true
  editions?: (OfflineConstructionSource | OfflineConstructionBase)[]
}
/** The current rules' construction data apart from its rules, which battles read alone, and from VS Data's, its own part. */
export type OfflineConstructionCatalogue = Omit<OfflineConstructionSource, 'rules'> & { editions: OfflineConstructionBase[] }
/** The current rules' VS Data construction data, apart so neither it nor the catalogue's nears a part's limit. */
export type OfflineConstructionVs = Pick<OfflineConstructionSource, 'vsRoster' | 'vsPoints' | 'vsProfiles'>
export type OfflineConstructionRules = Pick<OfflineConstructionSource, 'revision' | 'rules'>
/** The frozen entry names imports read, apart from the rules so neither part nears its limit. */
export type OfflineConstructionImportNames = Pick<OfflineConstructionSource, 'importEntryNames'>

/**
 * The published download as separate gzip JSON parts, so a device stores them compressed and decodes only the parts a
 * page reads. Reference queries outside the core are in `parts` by `referencePart`; construction data has the current
 * rules' catalogue, rules, VS Data and import names apart, and each other rules version on its own, sharing the current
 * rules' data. A download published before VS Data had its own part keeps it in the catalogue's, and one published before
 * the import names had theirs has none.
 */
export type OfflineReferenceVersion = {
  revision: string
  reference: { core: string; search: string; parts: Record<string, string> }
  construction: { catalogue: string; rules: string; vs?: string; importNames?: string; editions: Record<string, string> }
}
export type OfflineAppVersion = { revision: string; css: string; script: string }

/** What a device saved: the published version whose parts it stores, and the other rules versions it keeps once needed. */
export type OfflineReferenceData = {
  version: 2
  savedAt: number
  appRevision: string
  download: OfflineReferenceVersion
  editions: string[]
}
/** The styles and logo the saved offline application shows, kept apart from its record so the native shell never injects them. */
export type OfflineAssets = { css: string; logo: string }

export type ReferenceQuery = { key: readonly unknown[]; data: unknown }

export const MAX_OFFLINE_BYTES = 100_000_000
/** The most JSON one reference, search or rules part may hold, which bounds what one page read decodes. */
export const MAX_REFERENCE_PART_BYTES = 5_000_000
/** The most JSON a construction catalogue or other rules version may hold; pages decode them only for offline roster work. */
export const MAX_CONSTRUCTION_PART_BYTES = 48_000_000
const MAX_PARTS = 2_000

const OWN_PARTS = new Set(['faction', 'combat-units', 'reference-changes', 'import-translations'])

/** The part holding a reference query, or null for the core most pages read. */
export function referencePart(key: readonly unknown[]): string | null {
  if (key[0] === 'faction-datasheets' || key[0] === 'datasheet-slug' || key[0] === 'detachment-detail')
    return typeof key[1] === 'string' ? `faction:${key[1]}` : null
  if (key[0] === 'terrain-references') return `terrain:${key.slice(2).join(',')}`
  if (key[0] === 'rule-summary-records') return typeof key[1] === 'string' ? `rule-summaries:${key[1]}` : null
  if (key[0] === 'rule-units') return `rule-units:${typeof key[1] === 'string' ? key[1] : 'current'}`
  return OWN_PARTS.has(String(key[0])) ? String(key[0]) : null
}

/** Encodes a part's JSON with repeated prose stored once. */
export const encodeReferencePart = (value: unknown) => JSON.stringify(shareReferenceText(value))

export function decodeReferencePart(json: string): unknown {
  const { value, texts } = JSON.parse(json) as { value: unknown; texts: unknown }
  return restoreReferenceText(value, texts, json.length)
}

/** A decoded part's queries by their JSON key. */
export const queryIndex = (part: unknown) => new Map((part as ReferenceQuery[]).map((entry) => [JSON.stringify(entry.key), entry.data]))

/**
 * The download format, which a manifest's revision begins with. A reader refuses a manifest of any format it does not
 * read and keeps its last complete download, so a tab left open across a deploy that changes the format never applies
 * a download it would misread. Its reader still takes every earlier format a device may hold: those before formats
 * carry none. `f2-` holds VS Data record facts each distinct once (`downloadedRoster`).
 */
export const OFFLINE_REFERENCE_FORMAT = 'f2-'
const REVISION = /^(?:f2-)?[a-f0-9]{64}$/
const ASSET = /^\/(?:assets|catalogue-assets\/[a-f0-9]{64})\/(?:reference|construction)-[a-f0-9]{64}\.bin$/
const directoryOf = (asset: string) => asset.slice(0, asset.lastIndexOf('/'))

/** Every asset a published version names. */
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
    !REVISION.test(version.revision) ||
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

/** Construction data as a device assembles it: the current rules, and any other rules versions sharing their data. */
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
    data?.version === 1 &&
    typeof data.revision === 'string' &&
    data.revision.length > 0 &&
    Array.isArray(data.files) &&
    data.files.length <= 1_000 &&
    data.files.every((file) => typeof file === 'object' && file !== null) &&
    data.datacards !== undefined &&
    data.mfm !== undefined &&
    data.rules !== undefined &&
    (data.keywords === undefined || (Array.isArray(data.keywords) && data.keywords.every((name) => typeof name === 'string'))) &&
    (data.baseSizes === undefined ||
      (typeof data.baseSizes === 'object' && Object.values(data.baseSizes).every((size) => typeof size === 'string'))) &&
    (data.datacardExcludedCatalogueIds === undefined || catalogueReferencePolicySchema.safeParse(data).success)
  )
}
