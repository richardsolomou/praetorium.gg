import { catalogueEditionId } from '../../core/catalogueEdition'
import { datacardExclusions } from '../../core/catalogueReferencePolicy'
import { buildIndex, editionCatalogueFiles } from '../../core/catalogue'
import { jsonByteLength } from '../../core/json'
import { unpackRuntimeData } from '../../contracts/runtimeData'
import { catalogueFromIndex, holdsNoBook, treelessCatalogue, type LoadedCatalogue } from '../../shared/catalogueIndex'
import type { VsLoaded } from '../../shared/vsLoaded'
import type { LoadedRules } from '../../shared/rules'
import { vsCurrentOf } from '../../shared/vsCurrent'
import { noDatacards } from '../../shared/datacards'
import { buildsRulesVersion } from '../../shared/vsDataPicks'
import type { TextFacts } from '../../core/textFacts'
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
 * A rules version's construction data built from its source. The current rules', given the whole download, also read a
 * pick saved in an earlier rules version by that version's part, once it is loaded (`loadConstructionData`).
 */
export function buildConstruction(saved: OfflineConstructionSource, data?: OfflineConstructionData) {
  const vsProfiles = saved.vsProfiles ? unpackRuntimeData<NonNullable<LoadedCatalogue['vsProfiles']>>(saved.vsProfiles) : undefined
  const vsRoster = saved.vsRoster
    ? savedRoster(
        saved.vsRoster,
        saved.edition?.id ?? data?.editions?.find((entry): entry is OfflineConstructionBase => 'base' in entry)?.edition.id,
      )
    : undefined
  const vsLoaded = {
    ...(saved.keywords ? { keywords: saved.keywords } : {}),
    ...(saved.baseSizes ? { baseSizes: saved.baseSizes } : {}),
    ...(saved.vsPoints ? { vsPoints: unpackRuntimeData<NonNullable<LoadedCatalogue['vsPoints']>>(saved.vsPoints) } : {}),
    ...(vsProfiles ? { vsProfiles } : {}),
    ...(saved.edition ? { edition: saved.edition } : {}),
  }
  const savedIn = data && !saved.edition ? { vsRosterIn: (rulesVersion: string) => savedVersionRoster(data, rulesVersion) } : {}
  const datacardExcludedCatalogueIds = datacardExclusions(saved.datacardExcludedCatalogueIds, saved.edition)
  // A rules version with no tree is downloaded with no book (`TREELESS_FILES`), and built from VS Data alone, as the
  // service builds it, its books carrying the rules version's own IDs.
  const catalogue = holdsNoBook(saved.files)
    ? {
        ...treelessCatalogue({ ...vsLoaded, ...(vsRoster ? { vsRoster } : {}), ...savedIn }, saved.revision),
        datacardExcludedCatalogueIds,
      }
    : treeCatalogue(saved, vsLoaded, vsRoster, datacardExcludedCatalogueIds, savedIn)
  const rules = unpackRuntimeData<LoadedRules>(saved.rules)
  // The rules part leaves the frozen entry names out, as their own part carries them.
  const entryNames = saved.importEntryNames && unpackRuntimeData<ReadonlyMap<string, readonly string[]>>(saved.importEntryNames)
  return {
    revision: saved.revision,
    catalogue,
    rules: entryNames && rules.importNames ? { ...rules, importNames: { ...rules.importNames, entryNames } } : rules,
  }
}

/** A rules version downloaded with its BSData tree, its index built from the tree's files. */
function treeCatalogue(
  saved: OfflineConstructionSource,
  vsLoaded: VsLoaded,
  vsRoster: LoadedCatalogue['vsRoster'],
  datacardExcludedCatalogueIds: ReadonlySet<string>,
  savedIn: Pick<VsLoaded, 'vsRosterIn'>,
): LoadedCatalogue {
  const files = saved.edition ? editionCatalogueFiles(saved.files, saved.edition) : saved.files
  // A download carries no card now, only the empty part a tab on an earlier release requires; one saved before carries its own.
  const datacards = saved.datacards ? unpackRuntimeData<LoadedCatalogue['datacards']>(saved.datacards) : noDatacards()
  const definitionFacts = saved.definitionFacts
    ? textFactsByKey(unpackRuntimeData<DownloadedTextFacts | ReadonlyMap<string, TextFacts>>(saved.definitionFacts))
    : undefined
  // A download saved before roster definitions carried attachments has none, and its lists read the catalogue's alone.
  const index = {
    // Every download since 25 Nov 2026 holds the cards' facts among the definitions' (`downloadedDefinitionFacts`).
    ...buildIndex(files, saved.revision, { get: (key) => definitionFacts?.get(key) }),
    ...(vsRoster?.attachments ? { attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts } : {}),
  }
  return {
    ...catalogueFromIndex(index, files, datacards, vsRoster),
    ...vsLoaded,
    datacardExcludedCatalogueIds,
    // The rules version by VS Data's own IDs, base or not, as each one offered has its release; a download whose base
    // carries none is refused before it is built (`OutdatedDownload`).
    ...(vsRoster?.construction && vsRoster.rulesVersion ? { vs: vsCurrentOf(vsRoster, vsRoster.rulesVersion) } : {}),
    ...savedIn,
  }
}

type SavedRoster = NonNullable<LoadedCatalogue['vsRoster']> & { downloadedFacts?: DownloadedTextFacts }

/**
 * A part's roster definitions with their record facts by record key, as the download pools them (`downloadedRoster`) or
 * a download saved before kept them. One published before each release named its rules version reads as the version it
 * was built for.
 */
function savedRoster(packed: RuntimeData, rulesVersion: string | undefined): NonNullable<LoadedCatalogue['vsRoster']> {
  const { downloadedFacts, ...roster } = unpackRuntimeData<SavedRoster>(packed)
  const restored = downloadedFacts ? { ...roster, facts: Object.fromEntries(textFactsByKey(downloadedFacts)) } : roster
  return restored.rulesVersion || !rulesVersion ? restored : { ...restored, rulesVersion }
}

const savedRosters = new WeakMap<object, LoadedCatalogue['vsRoster'] | null>()

/**
 * An earlier rules version's roster definitions and points from its part, where the download has loaded it: only the
 * part's roster data is restored, as a pick read there needs nothing else of it.
 */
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

/** Whether a catalogue ID names a rules version the download does not carry, such as one retired after a battle fielded it. */
export function retiredFromDownload(data: OfflineConstructionData, catalogueId: string) {
  const edition = catalogueEditionId(catalogueId)
  return Boolean(edition && !data.editions?.some((candidate) => candidate.edition?.id === edition))
}

/** The construction source for a catalogue's rules version, restored from shared data once per selection. */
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
        ...(selected.definitionFacts
          ? { definitionFacts: restoreRuntimeData(selected.definitionFacts, source.definitionFacts!, budget) }
          : {}),
        ...(selected.datacards && source.datacards ? { datacards: restoreRuntimeData(selected.datacards, source.datacards, budget) } : {}),
        mfm: restoreRuntimeData(selected.mfm, source.mfm, budget),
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
 * A download whose current rules this release doesn't read by VS Data: any whose roster data carries no release's
 * construction, its base in preview or not, any saved before MFM 1.7 (10 Dec 2026), which takes in every one saved before
 * VS Data named the Detachment that offers Deathwatch, and one saved before VS Data marked which copies are exact. Readers
 * take a datasheet's Legends or Crucible mark, whether a list may take it and its Detachment lock from VS Data's records
 * alone, so such a download answers no read: the service answers them online, offline the player is asked to download the
 * rules again, and the next online launch replaces it, as it does any download older than the one published.
 */
export class OutdatedDownload extends Error {}

/**
 * Whether the base rules version's VS Data carries its construction, marking which copies are exact, and, once released,
 * is a rules version this release builds lists of. A base still in preview comes only from a preview deployment, which
 * carries current releases, so its rules version is read as it was saved. Every download the device's store keeps marks
 * a base.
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
 * Whether a construction marks which of its units are exact copies, as every VS Data release since `rules-mfm-1-7-v0.1.6`
 * does: the picker leaves out a copy marked not exact (`isVsUnoffered`), so one saved before would offer them all.
 */
function marksExactCopies(construction: MarkedConstruction | undefined) {
  return Object.values(construction?.definitions?.unit ?? {}).some((unit) => typeof unit?.data?.exact === 'boolean')
}

const assembled = new WeakMap<OfflineConstructionCatalogue, OfflineConstructionData>()

/**
 * Loads the construction data a rules version needs from the download's parts, once per download: the current rules'
 * catalogue and rules, and the version's own part when it is another one. `read` decodes a part by its address.
 */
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
