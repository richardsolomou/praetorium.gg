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
    /** The native shell may have injected an earlier release's download in its place. */
    PraetoriumReferenceCache?: OfflineReferenceData | { version?: unknown }
    PraetoriumOfflineStart?: string
  }
}

/** Set only when this page is the saved offline application. */
export function offlineData() {
  return typeof window === 'undefined' ? undefined : window.PraetoriumOffline
}

export function offlineAssets() {
  return typeof window === 'undefined' ? undefined : window.PraetoriumOfflineAssets
}

export function referenceData(): OfflineReferenceData | undefined {
  if (typeof window === 'undefined') return undefined
  const cached = window.PraetoriumReferenceCache
  return offlineData() ?? (cached?.version === 2 ? (cached as OfflineReferenceData) : undefined)
}

const RESTORE_WAIT_MS = 3_000
let looked!: () => void
const lookedForSaved = new Promise<void>((resolve) => (looked = resolve))
let waited: Promise<void> | undefined

export const savedReferenceLookedFor = () => looked()

/**
 * Resolves once `referenceData` can say whether this device holds a download, which a page looks for after its first
 * paint.
 */
export function referenceRestored() {
  if (referenceData()) return Promise.resolve()
  waited ??= Promise.race([lookedForSaved, new Promise<void>((resolve) => setTimeout(resolve, RESTORE_WAIT_MS))])
  return waited
}

let published: string | null = null
const referenceListeners = new Set<() => void>()

/** Decides whether the download still matches the service. */
export function setPublishedReference(manifest: Pick<OfflineReferenceVersion, 'revision'> | null) {
  published = manifest?.revision ?? null
  referenceChanged()
}

/** Also called when what the service publishes, or the decoded search, changes. */
export function referenceChanged() {
  for (const listener of referenceListeners) listener()
}

export function subscribeReference(listener: () => void) {
  referenceListeners.add(listener)
  return () => void referenceListeners.delete(listener)
}

/**
 * Only when it answers exactly as the service would: the saved offline application, or a download whose revision is
 * still published.
 */
export function currentReference() {
  const saved = referenceData()
  return saved && (offlineData() || saved.download.revision === published) ? saved : undefined
}

export const partsReachable = () => navigator.onLine && !offlineData()

type Loaded = { done?: true; value?: unknown; read: Promise<unknown> }

/** Least recently read first, so re-setting an entry keeps it longest. */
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

/** Pages read a handful at a time, so only these stay decoded. */
const decoded = new Map<string, Loaded>()
export const MAX_DECODED_PARTS = 6

/** Only the search index needs a whole part in the page. */
export const loadPart = (asset: string) =>
  remember(decoded, asset, () => readPart(asset, MAX_REFERENCE_PART_BYTES, partsReachable()), MAX_DECODED_PARTS).read

/** Never reads storage. */
export const decodedPart = (asset: string) => decoded.get(asset)?.value

/** By part and key. */
const queries = new Map<string, Loaded>()
export const MAX_SAVED_QUERIES = 64

/** A rules version whose own VS Data units the download lacks. */
const unheldUnits = (saved: OfflineReferenceData, key: readonly unknown[]) =>
  key[0] === 'rule-units' && typeof key[1] === 'string' && !partAssets(saved.download.reference.parts, `rule-units:${key[1]}`)

/**
 * The current rules version's units are held under no version, while a list on its qualified IDs asks by the version.
 */
const heldUnitsKey = (key: readonly unknown[], index: FactionIndex | undefined) =>
  index?.factions.some((faction) => faction.edition?.default && faction.edition.id === key[1]) ? ['rule-units', null, ...key.slice(2)] : key

/** One part, or each slice of one a download splits (`isSlicedQuery`), which a read joins. */
const queryAssets = (saved: OfflineReferenceData, key: readonly unknown[]) => {
  const part = referencePart(key)
  return part === null ? [saved.download.reference.core] : partAssets(saved.download.reference.parts, part)
}

/** The download holds the units whole, so a read of one part asks its reader for that part alone. */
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

/** Undefined until read, starting the read for the next render. */
export function savedQuery<T>(saved: OfflineReferenceData | undefined, key: readonly unknown[]): T | undefined {
  if (!saved) return undefined
  const held = unheldUnits(saved, key) ? heldUnitsKey(key, savedQuery<FactionIndex>(saved, factionIndexKey())) : key
  const assets = queryAssets(saved, held)
  if (!assets) return undefined
  const query = loadQuery(assets, held)
  if (!query.done) query.read.catch(() => {})
  return query.value as T | undefined
}

/** Undefined when the download lacks it or its part is unreadable. */
export async function loadSavedQuery<T>(saved: OfflineReferenceData | undefined, key: readonly unknown[]): Promise<T | undefined> {
  if (!saved) return undefined
  const held = unheldUnits(saved, key) ? heldUnitsKey(key, await loadSavedQuery<FactionIndex>(saved, factionIndexKey())) : key
  const assets = queryAssets(saved, held)
  return assets ? ((await loadQuery(assets, held).read.catch(() => undefined)) as T | undefined) : undefined
}

/** `revalidate` takes the service's answer while an older download's answers the read at once. */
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

export function decodedSearch(saved = referenceData()) {
  return saved && (decodedPart(saved.download.reference.search) as GlobalSearchIndex | undefined)
}

const preparedSearch = new WeakSet<GlobalSearchIndex>()

/**
 * Called only once a player searches, and prepared a slice at a time while idle so the first search is as fast as the
 * rest.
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

/** Answers as the service does, once its index is decoded. */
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

/** Undefined until the parts are decoded; a query also needs the search index. */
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
