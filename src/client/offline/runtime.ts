import { searchDatasheetEntries } from '../../core/datasheetSearch'
import {
  joinSlices,
  MAX_REFERENCE_PART_BYTES,
  partAssets,
  referencePart,
  type OfflineAssets,
  type OfflineReferenceData,
  type OfflineReferenceVersion,
} from '../../contracts/offlineReference'
import { ownSearchLists, prepareReferenceSearch, searchAll, type GlobalSearchIndex } from '../../core/referenceSearch'
import type { QueryClient } from '@tanstack/react-query'
import type { savedRosterSummaries, myBattles, factionIndex } from '../functions'
type FactionIndex = NonNullable<Awaited<ReturnType<typeof factionIndex>>>
import type { FactionDatasheet } from '../../contracts/catalogue'
import { readPart } from './referenceStore'
import { readSavedQuery } from './referenceReader'
import { battlesKey, factionDatasheetsKey, factionIndexKey, meKey, savedRosterSummariesKey } from '../queries/queryKeys'

declare global {
  interface Window {
    PraetoriumOffline?: OfflineReferenceData
    PraetoriumOfflineAssets?: OfflineAssets
    /** The download this page restored; the native shell may have injected an earlier release's in its place. */
    PraetoriumReferenceCache?: OfflineReferenceData | { version?: unknown }
    PraetoriumOfflineStart?: string
  }
}

/** The saved offline application's download, when this page is that application. */
export function offlineData() {
  return typeof window === 'undefined' ? undefined : window.PraetoriumOffline
}

export function offlineAssets() {
  return typeof window === 'undefined' ? undefined : window.PraetoriumOfflineAssets
}

/** The download in use, if any. */
export function referenceData(): OfflineReferenceData | undefined {
  if (typeof window === 'undefined') return undefined
  const cached = window.PraetoriumReferenceCache
  return offlineData() ?? (cached?.version === 2 ? (cached as OfflineReferenceData) : undefined)
}

/** The longest anything waits for the saved download, once in a page's life, as where the page can't look for one. */
const RESTORE_WAIT_MS = 3_000
let looked!: () => void
const lookedForSaved = new Promise<void>((resolve) => (looked = resolve))
let waited: Promise<void> | undefined

/** Says that this page has looked for the download its device saved, and uses it if there was one. */
export const savedReferenceLookedFor = () => looked()

/** Resolves once `referenceData` can say whether this device holds a download, which a page looks for after its first paint. */
export function referenceRestored() {
  if (referenceData()) return Promise.resolve()
  waited ??= Promise.race([lookedForSaved, new Promise<void>((resolve) => setTimeout(resolve, RESTORE_WAIT_MS))])
  return waited
}

let published: string | null = null
const referenceListeners = new Set<() => void>()

/** Records what the service last published, which decides whether the download still matches it. */
export function setPublishedReference(manifest: Pick<OfflineReferenceVersion, 'revision'> | null) {
  published = manifest?.revision ?? null
  referenceChanged()
}

/** Tells subscribers that the download in use, what the service publishes, or the decoded search changed. */
export function referenceChanged() {
  for (const listener of referenceListeners) listener()
}

export function subscribeReference(listener: () => void) {
  referenceListeners.add(listener)
  return () => void referenceListeners.delete(listener)
}

/**
 * The downloaded reference when it answers exactly as the service would: the saved offline application,
 * or a download whose revision the service still publishes.
 */
export function currentReference() {
  const saved = referenceData()
  return saved && (offlineData() || saved.download.revision === published) ? saved : undefined
}

/** Whether a part the device has not stored may be read from the service instead. */
export const partsReachable = () => navigator.onLine && !offlineData()

type Loaded = { done?: true; value?: unknown; read: Promise<unknown> }

/** Keeps the entries read last, least recently read first, so pages reading them again do not decode them again. */
function remember(entries: Map<string, Loaded>, id: string, read: () => Promise<unknown>, limit: number) {
  let entry = entries.get(id)
  if (entry) entries.delete(id)
  else {
    const loading: Loaded = { read: read() }
    loading.read.then(
      (value) => Object.assign(loading, { done: true, value }),
      () => {
        if (entries.get(id) === loading) entries.delete(id)
      },
    )
    entry = loading
  }
  entries.set(id, entry)
  for (const oldest of entries.keys()) {
    if (entries.size <= limit) break
    entries.delete(oldest)
  }
  return entry
}

/** Decoded parts by address. Pages read a handful at a time, so only these stay decoded. */
const decoded = new Map<string, Loaded>()
export const MAX_DECODED_PARTS = 6

/** Decodes a whole part of the download in the page, which only the search index needs. */
export const loadPart = (asset: string) =>
  remember(decoded, asset, () => readPart(asset, MAX_REFERENCE_PART_BYTES, partsReachable()), MAX_DECODED_PARTS).read

/** A part already decoded, without reading storage. */
export const decodedPart = (asset: string) => decoded.get(asset)?.value

/** Saved queries read last, by part and key. */
const queries = new Map<string, Loaded>()
export const MAX_SAVED_QUERIES = 64

/** A read of one rules version's VS Data units that the download holds no part of its own for. */
const unheldUnits = (saved: OfflineReferenceData, key: readonly unknown[]) =>
  key[0] === 'rule-units' && typeof key[1] === 'string' && !partAssets(saved.download.reference.parts, `rule-units:${key[1]}`)

/**
 * The key a download holds a units read under. It holds the current rules version's VS Data units under no version, as
 * the service answers both alike, while a list on that version's qualified IDs asks by the version. Its faction index
 * names that version, so a download saved before a newer one reports that version's units unavailable.
 */
const heldUnitsKey = (key: readonly unknown[], index: FactionIndex | undefined) =>
  index?.factions.some((faction) => faction.edition?.default && faction.edition.id === key[1]) ? ['rule-units', null, ...key.slice(2)] : key

/** The parts holding a query: one, or each slice of one a download splits (`isSlicedQuery`), which a read joins. */
const queryAssets = (saved: OfflineReferenceData, key: readonly unknown[]) => {
  const part = referencePart(key)
  return part === null ? [saved.download.reference.core] : partAssets(saved.download.reference.parts, part)
}

/** A read of one part of the units, which the download holds whole, asks its reader for that part of them alone. */
const loadQuery = (assets: readonly string[], key: readonly unknown[]) => {
  const part = key[0] === 'rule-units' && typeof key[2] === 'string' ? key[2] : undefined
  const read = (asset: string) => readSavedQuery(asset, part ? key.slice(0, 2) : key, partsReachable(), part)
  return remember(
    queries,
    `${assets.join(' ')} ${JSON.stringify(key)}`,
    () => (assets.length === 1 ? read(assets[0]!) : Promise.all(assets.map(read)).then(joinSlices)),
    MAX_SAVED_QUERIES,
  )
}

/** One saved query's data once read; otherwise undefined, and it starts reading for the next render. */
export function savedQuery<T>(saved: OfflineReferenceData | undefined, key: readonly unknown[]): T | undefined {
  if (!saved) return undefined
  const held = unheldUnits(saved, key) ? heldUnitsKey(key, savedQuery<FactionIndex>(saved, factionIndexKey())) : key
  const assets = queryAssets(saved, held)
  if (!assets) return undefined
  const query = loadQuery(assets, held)
  if (!query.done) query.read.catch(() => {})
  return query.value as T | undefined
}

/** One saved query's data; undefined when the download lacks it or its part is unreadable. */
export async function loadSavedQuery<T>(saved: OfflineReferenceData | undefined, key: readonly unknown[]): Promise<T | undefined> {
  if (!saved) return undefined
  const held = unheldUnits(saved, key) ? heldUnitsKey(key, await loadSavedQuery<FactionIndex>(saved, factionIndexKey())) : key
  const assets = queryAssets(saved, held)
  return assets ? ((await loadQuery(assets, held).read.catch(() => undefined)) as T | undefined) : undefined
}

/** `revalidate`, when given, takes the service's answer while an older download's answers the read at once. */
export async function referenceRead<T>(
  key: readonly unknown[],
  online: () => Promise<T>,
  current?: T,
  revalidate?: (fresh: Promise<T>) => void,
  previousKey?: readonly unknown[],
): Promise<T> {
  if (typeof window !== 'undefined' && !navigator.onLine && current !== undefined && !previousKey) return current
  const saved = referenceData()
  // An older request may finish after a download has installed the current geometry.
  const refreshedEntry = async () => {
    let newest = referenceData()
    while (newest !== saved) {
      const value = await loadSavedQuery<T>(newest, key)
      const active = referenceData()
      if (active === newest) return value
      newest = active
    }
    return undefined
  }
  const request = previousKey
    ? () =>
        online().then(
          async (answer) => {
            const refreshed = await refreshedEntry()
            return refreshed === undefined ? answer : refreshed
          },
          async (error) => {
            const refreshed = await refreshedEntry()
            if (refreshed !== undefined) return refreshed
            throw error
          },
        )
    : online
  if (!saved) return request()
  const exact = await loadSavedQuery<T>(saved, key)
  const offline = !navigator.onLine || Boolean(offlineData())
  const found =
    exact === undefined && previousKey && !(offline && current !== undefined) ? await loadSavedQuery<T>(saved, previousKey) : exact
  // A refresh may replace the download while an older part is still decoding.
  if (previousKey && referenceData() !== saved) return referenceRead(key, online, current, revalidate, previousKey)
  if (exact !== undefined && currentReference()) return exact
  if (navigator.onLine && !offlineData()) {
    if (found !== undefined && current === undefined && revalidate) {
      revalidate(request())
      return found
    }
    return request().catch((error) => {
      if (current !== undefined) return current
      if (found !== undefined) return found
      throw error
    })
  }
  if (previousKey && exact === undefined && current !== undefined) return current
  if (found === undefined && navigator.onLine) return request()
  if (found === undefined && current !== undefined) return current
  if (found === undefined) throw new Error('This reference is unavailable in the saved download. Connect and refresh the reference.')
  return found
}

type OwnLists = {
  owner: { id: string } | null | undefined
  rosters: Awaited<ReturnType<typeof savedRosterSummaries>> | undefined
  battles: { pages: Awaited<ReturnType<typeof myBattles>>[] } | undefined
}

/** The download's search index when decoded. */
export function decodedSearch(saved = referenceData()) {
  return saved && (decodedPart(saved.download.reference.search) as GlobalSearchIndex | undefined)
}

const preparedSearch = new WeakSet<GlobalSearchIndex>()

/**
 * Decodes the download's search index and prepares it while the page is idle, a slice at a time, so the first search
 * a player types is as fast as the rest. It is read only once a player searches, which is when this is called.
 */
export async function loadSearch(saved = referenceData()) {
  if (!saved) return undefined
  const search = (await loadPart(saved.download.reference.search)) as GlobalSearchIndex
  referenceChanged()
  if (!preparedSearch.has(search)) {
    preparedSearch.add(search)
    const steps = prepareReferenceSearch(search)
    const schedule = () => (window.requestIdleCallback ? window.requestIdleCallback(step, { timeout: 5_000 }) : setTimeout(step, 0))
    const step = () => {
      if (!steps.next().done) schedule()
    }
    schedule()
  }
  return search
}

export function offlineSearch(query: string, client?: QueryClient) {
  const saved = referenceData()
  const search = decodedSearch(saved)
  if (!saved || !search) return null
  const read = <T>(key: readonly unknown[]): T | undefined =>
    client?.getQueryData(key) ?? (window.PraetoriumAppSnapshot?.queries.find((entry) => entry.key[0] === key[0])?.data as T | undefined)
  return searchDownload(query, read<FactionIndex>(factionIndexKey()), {
    owner: read(meKey()),
    rosters: read(savedRosterSummariesKey()),
    battles: read(battlesKey()),
  })
}

/** Global search over the downloaded reference and the player's own loaded lists, as the service answers it, once its index is decoded. */
export function searchDownload(query: string, factionIndex: FactionIndex | undefined, own: OwnLists) {
  const saved = referenceData()
  const search = decodedSearch(saved)
  if (!saved || !search) return null
  const factions = factionIndex ?? savedQuery<FactionIndex>(saved, factionIndexKey())
  const lists = own.owner
    ? ownSearchLists(own.rosters ?? [], own.battles?.pages.flatMap((page) => page?.battles ?? []) ?? [], factions?.factions ?? [])
    : null
  return searchAll(query, search, lists)
}

const datasheetFields = new WeakMap<GlobalSearchIndex, Map<string, GlobalSearchIndex['datasheets'][number]['fields']>>()

function datasheetsIn(units: FactionDatasheet[], search: GlobalSearchIndex | undefined, catalogueId: string, query: string) {
  if (query.trim() && !search) return null
  let fields = search && datasheetFields.get(search)
  if (search && !fields) datasheetFields.set(search, (fields = new Map(search.datasheets.map((entry) => [entry.result.id, entry.fields]))))
  // A faction's list matches abilities by name only, as the server's does (`referenceFactionDatasheets`); site search also
  // reads what they do.
  return searchDatasheetEntries(units, query, (unit) => {
    const found = fields?.get(`datasheet:${catalogueId}:${unit.id}`)
    if (!found) return null
    const { abilityDescriptions: _, ...named } = found
    return named
  })
}

/** A faction's datasheets matching `query` when their parts are decoded; a query also needs the search index. */
export function offlineDatasheets(catalogueId: string, query: string) {
  const saved = referenceData()
  const units = savedQuery<FactionDatasheet[]>(saved, factionDatasheetsKey(catalogueId, ''))
  return units ? datasheetsIn(units, query.trim() ? decodedSearch(saved) : undefined, catalogueId, query) : null
}

export async function loadOfflineDatasheets(catalogueId: string, query: string) {
  const saved = referenceData()
  const units = await loadSavedQuery<FactionDatasheet[]>(saved, factionDatasheetsKey(catalogueId, ''))
  if (!units) return null
  return datasheetsIn(units, query.trim() ? await loadSearch(saved).catch(() => undefined) : undefined, catalogueId, query)
}
