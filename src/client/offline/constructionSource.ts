import { catalogueEditionId } from '../../core/catalogueEdition'
import { jsonByteLength } from '../../core/json'
import { unpackRuntimeData } from '../../contracts/runtimeData'
import { treelessCatalogue, type LoadedCatalogue } from '../../shared/catalogueIndex'
import type { LoadedRules } from '../../shared/rules'
import { buildsRulesVersion } from '../../shared/vsDataPicks'
import {
  isConstructionData,
  MAX_CONSTRUCTION_PART_BYTES,
  MAX_OFFLINE_BYTES,
  MAX_REFERENCE_PART_BYTES,
  type OfflineConstructionBase,
  type OfflineConstructionCatalogue,
  type OfflineConstructionData,
  type OfflineConstructionRules,
  type OfflineConstructionVs,
  type OfflineConstructionImportNames,
  type OfflineConstructionSource,
  type OfflineReferenceVersion,
  type DownloadedTextFacts,
  textFactsByKey,
} from '../../contracts/offlineReference'
import { restoreRuntimeData } from '../../contracts/sharedRuntimeData'
import type { RuntimeData } from '../../contracts/runtimeData'
import { constructionReads, type ConstructionReadData, type ConstructionReadName, type ConstructionReadResult } from './constructionReads'

const sharedSources = new WeakMap<OfflineConstructionBase | OfflineConstructionSource, OfflineConstructionSource>()

/**
 * Given the whole download, the current rules also read a pick saved in an earlier rules version by that version's part
 * (`loadConstructionData`).
 */
export function buildConstruction(saved: OfflineConstructionSource, data?: OfflineConstructionData) {
  const vsProfiles = saved.vsProfiles ? unpackRuntimeData<NonNullable<LoadedCatalogue['vsProfiles']>>(saved.vsProfiles) : undefined
  const current = data?.editions?.find((entry): entry is OfflineConstructionBase => 'base' in entry)?.edition.id
  const vsRoster = saved.vsRoster ? savedRoster(saved.vsRoster, saved.edition?.id ?? current) : undefined
  const vsLoaded = {
    ...(saved.keywords ? { keywords: saved.keywords } : {}),
    ...(saved.baseSizes ? { baseSizes: saved.baseSizes } : {}),
    ...(saved.vsPoints ? { vsPoints: unpackRuntimeData<NonNullable<LoadedCatalogue['vsPoints']>>(saved.vsPoints) } : {}),
    ...(vsProfiles ? { vsProfiles } : {}),
    ...(saved.edition ? { edition: saved.edition } : {}),
  }
  // By the plain book IDs or their version's own, as the service reads both.
  const savedIn =
    data && (!saved.edition || saved.edition.id === current)
      ? { vsRosterIn: (rulesVersion: string) => savedVersionRoster(data, rulesVersion) }
      : {}
  // A download saved while the catalogue still read BSData's tree carries its files too, which nothing reads any more.
  const catalogue = treelessCatalogue({ ...vsLoaded, ...(vsRoster ? { vsRoster } : {}), ...savedIn }, saved.revision)
  const rules = unpackRuntimeData<LoadedRules>(saved.rules)
  // The rules part leaves the frozen entry names out, as their own part carries them.
  const entryNames = saved.importEntryNames && unpackRuntimeData<ReadonlyMap<string, readonly string[]>>(saved.importEntryNames)
  return {
    revision: saved.revision,
    catalogue,
    rules: entryNames && rules.importNames ? { ...rules, importNames: { ...rules.importNames, entryNames } } : rules,
  }
}

type SavedRoster = NonNullable<LoadedCatalogue['vsRoster']> & { downloadedFacts?: DownloadedTextFacts }

/** MFM 1.7 offline downloads before VS Data v0.1.20 omitted Walker from the two Knight faction records. */
function restoreKnightArmyRules(construction: SavedRoster['construction']) {
  if (!construction?.release.startsWith('0.1.') || Number(construction.release.split('.')[2]) >= 20) return construction
  const factions = construction.definitions.faction
  if (!factions) return construction
  const walker = 'shared.super-heavy-walker'
  const restored = Object.fromEntries(
    ['imperial-knights', 'chaos-knights'].flatMap((id) => {
      const faction = factions[id]
      if (!faction) return []
      const data = faction.data as { armyRules?: string[] }
      if (data.armyRules?.includes(walker)) return []
      return [[id, { ...faction, data: { ...data, armyRules: [...(data.armyRules ?? []), walker] } }]]
    }),
  )
  return Object.keys(restored).length
    ? { ...construction, definitions: { ...construction.definitions, faction: { ...factions, ...restored } } }
    : construction
}

/**
 * Record facts are pooled by key (`downloadedRoster`) except in older downloads, and one published before releases
 * named their rules version reads as the version it was built for.
 */
function savedRoster(packed: RuntimeData, rulesVersion: string | undefined): NonNullable<LoadedCatalogue['vsRoster']> {
  const { downloadedFacts, ...roster } = unpackRuntimeData<SavedRoster>(packed)
  const facts = downloadedFacts ? Object.fromEntries(textFactsByKey(downloadedFacts)) : roster.facts
  const warCry = facts?.['ability:orks.war-cry']
  const [major, minor] = roster.construction?.release.split('.').map(Number) ?? []
  // Pre-v1.13.0 offline downloads relied on the reader to suppress War Cry when the unit holds Waaagh!.
  const needsWarCryLink = major === 0 || (major === 1 && minor !== undefined && minor < 13)
  const restored = {
    ...roster,
    construction: restoreKnightArmyRules(roster.construction),
    facts:
      needsWarCryLink && warCry?.reminder?.timings.length && !warCry.partOf
        ? { ...facts, 'ability:orks.war-cry': { ...warCry, partOf: 'orks.waaagh' } }
        : facts,
  }
  return restored.rulesVersion || !rulesVersion ? restored : { ...restored, rulesVersion }
}

const savedRosters = new WeakMap<object, LoadedCatalogue['vsRoster'] | null>()

/** Only the part's roster data is restored, as a pick read there needs nothing else of it. */
function savedVersionRoster(data: OfflineConstructionData, rulesVersion: string) {
  const part = data.editions?.find((candidate) => candidate.edition?.id === rulesVersion)
  if (!part || 'base' in part || !part.vsRoster || !data.vsRoster) return null
  if (!savedRosters.has(part)) {
    const budget = { remaining: MAX_OFFLINE_BYTES - jsonByteLength(part) }
    const restored = data.shared ? restoreRuntimeData(part.vsRoster, data.vsRoster, budget) : part.vsRoster
    savedRosters.set(part, savedRoster(restored, rulesVersion))
  }
  return savedRosters.get(part) ?? null
}

/** Such as one retired after a battle fielded it. */
export function retiredFromDownload(data: OfflineConstructionData, catalogueId: string) {
  const edition = catalogueEditionId(catalogueId)
  return Boolean(edition && !data.editions?.some((candidate) => candidate.edition?.id === edition))
}

/** Restored from shared data once per selection. */
export function constructionSource(source: OfflineConstructionData | undefined, catalogueId?: string) {
  const edition = catalogueId ? catalogueEditionId(catalogueId) : null
  if (!source) return undefined
  const selected = edition ? source.editions?.find((candidate) => candidate.edition?.id === edition) : source
  if (!selected || (!('base' in selected) && !(edition && source.shared))) return selected
  let complete = sharedSources.get(selected)
  if (!complete) {
    const { editions: _editions, shared: _shared, ...base } = source
    if ('base' in selected) complete = { ...base, edition: selected.edition, revision: selected.revision }
    else {
      const budget = { remaining: MAX_OFFLINE_BYTES - jsonByteLength(selected) }
      if (budget.remaining < 0) throw new Error('Construction source exceeds its size limit')
      complete = {
        ...selected,
        files: restoreRuntimeData(
          selected.files as unknown as RuntimeData,
          source.files as unknown as RuntimeData,
          budget,
        ) as unknown as OfflineConstructionSource['files'],
        ...(selected.vsPoints && source.vsPoints ? { vsPoints: restoreRuntimeData(selected.vsPoints, source.vsPoints, budget) } : {}),
        ...(selected.vsRoster && source.vsRoster ? { vsRoster: restoreRuntimeData(selected.vsRoster, source.vsRoster, budget) } : {}),
        ...(selected.vsProfiles && source.vsProfiles
          ? { vsProfiles: restoreRuntimeData(selected.vsProfiles, source.vsProfiles, budget) }
          : {}),
        rules: restoreRuntimeData(selected.rules, source.rules, budget),
        // One frozen map names every rules version's entries, keyed `<rules version>~<ID>` where they differ.
        ...(source.importEntryNames ? { importEntryNames: source.importEntryNames } : {}),
      }
    }
    sharedSources.set(selected, complete)
  }
  return complete
}

/**
 * Readers take Legends and Crucible marks, legality and Detachment locks from VS Data's records alone, so a download
 * lacking them (any before MFM 1.7, 10 Dec 2026) answers no read and the next online launch replaces it.
 */
export class OutdatedDownload extends Error {}

/**
 * A base still in preview comes only from a preview deployment, which carries current releases, so its rules version is
 * read as it was saved.
 */
function readsVsData(data: OfflineConstructionData) {
  const base = data.editions?.find((entry): entry is OfflineConstructionBase => 'base' in entry)?.edition
  // Packed roster data keeps an object's fields as they are, so neither needs the roster data unpacked.
  const roster = data.vsRoster as { construction?: MarkedConstruction; rulesVersion?: unknown } | null | undefined
  if (!marksExactCopies(roster?.construction)) return false
  if (base?.status !== 'released') return true
  return buildsRulesVersion(typeof roster?.rulesVersion === 'string' ? roster.rulesVersion : base.id)
}

type MarkedConstruction = { definitions?: { unit?: Record<string, { data?: { exact?: unknown } } | undefined> } }

/**
 * Every VS Data release since `rules-mfm-1-7-v0.1.6` marks them, and the picker leaves out a copy marked not exact
 * (`isVsUnoffered`), so an older one would offer them all.
 */
function marksExactCopies(construction: MarkedConstruction | undefined) {
  return Object.values(construction?.definitions?.unit ?? {}).some((unit) => typeof unit?.data?.exact === 'boolean')
}

const assembled = new WeakMap<OfflineConstructionCatalogue, OfflineConstructionData>()

/** Once per download: the current rules' catalogue and rules, and the version's own part when it is another one. */
export async function loadConstructionData(
  parts: OfflineReferenceVersion['construction'],
  catalogueId: string | undefined,
  read: (asset: string, limit: number) => Promise<unknown>,
): Promise<OfflineConstructionData> {
  const [catalogue, { rules }, vs, importNames] = (await Promise.all([
    read(parts.catalogue, MAX_CONSTRUCTION_PART_BYTES),
    read(parts.rules, MAX_REFERENCE_PART_BYTES),
    parts.vs ? read(parts.vs, MAX_CONSTRUCTION_PART_BYTES) : {},
    // Without the frozen names imports still read a list, naming its entries from the catalogue.
    parts.importNames ? read(parts.importNames, MAX_CONSTRUCTION_PART_BYTES).catch(() => ({})) : {},
  ])) as [OfflineConstructionCatalogue, OfflineConstructionRules, OfflineConstructionVs, OfflineConstructionImportNames]
  let data = assembled.get(catalogue)
  if (!data)
    assembled.set(catalogue, (data = { ...catalogue, ...vs, ...importNames, rules, shared: true, editions: [...catalogue.editions] }))
  const edition = catalogueId ? catalogueEditionId(catalogueId) : null
  const asset = edition && parts.editions[edition]
  if (!isConstructionData(data)) throw new Error('The saved construction data is invalid')
  if (!readsVsData(data)) throw new OutdatedDownload('The saved construction data predates the current rules')
  const loaded = () => data.editions!.some((source) => source.edition?.id === edition)
  if (asset && !loaded()) {
    const part = (await read(asset, MAX_CONSTRUCTION_PART_BYTES)) as OfflineConstructionSource
    if (!isConstructionData({ ...data, editions: [...data.editions!, part] })) throw new Error('The saved construction data is invalid')
    // Another read of the same version may have added it meanwhile.
    if (!loaded()) data.editions!.push(part)
  }
  return data
}

export function runConstructionRead<K extends ConstructionReadName>(
  name: K,
  construction: Parameters<(typeof constructionReads)[K]>[0],
  data: ConstructionReadData<K>,
): ConstructionReadResult<K> {
  return (constructionReads[name] as (construction: unknown, data: unknown) => ConstructionReadResult<K>)(construction, data)
}
