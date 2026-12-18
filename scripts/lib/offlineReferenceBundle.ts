import path from 'node:path'
import { MISSION_SUMMARIES, RULE_OUTLINE, RULE_SUMMARIES } from '../../src/contracts/rules'
import { publishedSearchIndex } from '../../src/server/globalSearch'
import { downloadedDefinitionFacts } from '../../src/server/definitionTexts'
import { downloadedTextFacts, offlineSummaries } from '../../src/contracts/offlineReference'
import { hash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { writeFile } from 'node:fs/promises'
import type { CatalogueFile } from '../../src/core/catalogue'
import { packRuntimeData, type RuntimeData } from '../../src/contracts/runtimeData'
import { shareRuntimeData } from '../../src/contracts/sharedRuntimeData'
import { referenceCatalogue } from '../../src/server/canonicalCatalogue'
import { detachmentsOffering } from '../../src/shared/factionReferences'
import { detachmentReference } from '../../src/shared/detachmentReference'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import type { LoadedRules } from '../../src/shared/rules'
import {
  referenceDatasheetBySlug,
  referenceFactionDatasheets,
  referenceRuleIndex,
  referenceRuleSection,
} from '../../src/server/referenceCatalogue'
import { gameReferencesFor } from '../../src/shared/gameReferences'
import { readCatalogueComposition } from '../../src/server/catalogueComposition'
import { editionCatalogueId, type CatalogueEdition } from '../../src/core/catalogueEdition'
import { catalogueEditionLoaders } from '../../src/server/catalogueEditions'
import { routeSlug } from '../../src/core/slug'
import { groupBy } from '../../src/core/collections'
import { terrainMatchupIds, TERRAIN_GEOMETRY_VERSION } from '../../src/contracts/terrainReference'
import { loadCatalogueHistory } from '../../src/server/catalogueHistory'
import { recentReferenceChanges } from '../../src/server/catalogueChangeLog'
import { loadSnapshotWithRules } from './catalogueSnapshotLoad'
import {
  encodeReferencePart,
  MAX_CONSTRUCTION_PART_BYTES,
  MAX_REFERENCE_PART_BYTES,
  referencePart,
  type OfflineConstructionBase,
  type OfflineConstructionImportNames,
  type OfflineConstructionSource,
  type OfflineReferenceVersion,
  type ReferenceQuery,
} from '../../src/contracts/offlineReference'
import { loadCatalogueTranslations } from '../../src/server/catalogueTranslations'
import { legacyImportIds } from '../../src/server/legacyNames'
import { readVsDataRelease, vsDataSummariesSteps } from '../../src/server/vsDataSummaries'
import { spellingGroups } from '../../src/shared/importNames'
import { completeSteps } from '../../src/shared/steps'
import { vsDecidedRoster } from '../../src/shared/vsDataShell'
import { type FactionContent, type LoadedDatacards, noDatacards } from '../../src/shared/datacards'
import { printedCapacityForVsGap } from '../../src/shared/catalogue'
import { datacardOf } from '../../src/shared/datasheetJoin'
import type { CatalogueRuntime } from '../../src/server/catalogueRuntime'

export function constructionFilesForEdition(files: CatalogueFile[], edition?: CatalogueEdition): CatalogueFile[] {
  if (!edition) return files
  const byId = new Map(files.map((file) => [(file.catalogue ?? file.gameSystem)!.id, file]))
  const required = new Set(edition.catalogueIds)
  for (const id of required) {
    const file = byId.get(id)
    if (!file) throw new Error(`Offline construction is missing catalogue ${id}`)
    if (file.catalogue?.gameSystemId) required.add(file.catalogue.gameSystemId)
    for (const link of file.catalogue?.catalogueLinks ?? []) required.add(link.targetId)
  }
  return files.filter((file) => required.has((file.catalogue ?? file.gameSystem)!.id))
}

/** Gzips one part of the offline download, named by its content, refusing one a device should not decode at once. */
export function encodeOfflinePart(value: unknown, limit = MAX_REFERENCE_PART_BYTES) {
  const json = Buffer.from(encodeReferencePart(value))
  if (json.length > limit) throw new Error(`An offline part exceeds its size limit (${json.length} of ${limit} bytes)`)
  const compressed = gzipSync(json, { level: 9 })
  // Gzip's OS byte varies by build platform; deployed assets use the Unix marker.
  compressed[9] = 3
  return { revision: hash('sha256', json), compressed }
}

/** An edition's construction data with what it shares with the current rules replaced by references to it. */
export function sharedEdition(source: OfflineConstructionSource, base: OfflineConstructionSource): OfflineConstructionSource {
  const ids = base.files.map((file) => (file.catalogue ?? file.gameSystem)!.id)
  return {
    ...source,
    files: source.files.map((file) => {
      const index = ids.indexOf((file.catalogue ?? file.gameSystem)!.id)
      return (
        index < 0 ? file : shareRuntimeData(file as unknown as RuntimeData, base.files[index] as unknown as RuntimeData, [String(index)])
      ) as CatalogueFile
    }),
    definitionFacts: shareRuntimeData(source.definitionFacts!, base.definitionFacts!),
    ...(source.datacards && base.datacards ? { datacards: shareRuntimeData(source.datacards, base.datacards) } : {}),
    mfm: shareRuntimeData(source.mfm, base.mfm),
    ...(source.vsPoints && base.vsPoints ? { vsPoints: shareRuntimeData(source.vsPoints, base.vsPoints) } : {}),
    ...(source.vsRoster && base.vsRoster ? { vsRoster: shareRuntimeData(source.vsRoster, base.vsRoster) } : {}),
    ...(source.vsProfiles && base.vsProfiles ? { vsProfiles: shareRuntimeData(source.vsProfiles, base.vsProfiles) } : {}),
    rules: shareRuntimeData(source.rules, base.rules),
  }
}

/**
 * The Game Datacards cards a device still reads: those `printedCapacityForVsGap` joins for a transport whose capacity VS
 * Data records as a gap. Each faction file keeps only the cards that read could join, under every name it holds them by,
 * so the device's join finds the same card the service's does. Nothing else of the files travels.
 */
export function deviceDatacards(loaded: LoadedCatalogue): LoadedDatacards {
  const read = new Set<string>()
  for (const [catalogueId, entryIds] of loaded.index.datasheets)
    for (const entryId of entryIds)
      if (printedCapacityForVsGap(loaded, catalogueId, entryId)) read.add(JSON.stringify(datacardOf(loaded, catalogueId, entryId)!.details))
  const kept = new Map<FactionContent, FactionContent | null>()
  const keep = (content: FactionContent) => {
    const cards = [...content.datasheetDetails].filter(([, details]) => read.has(JSON.stringify(details)))
    if (!cards.length) return null
    return {
      name: content.name,
      datasheets: new Set(cards.map(([name]) => name)),
      datasheetDetails: new Map(cards),
      detachments: new Set<string>(),
      enhancements: new Map(),
      armyRules: [],
      factionAbilityNames: new Set<string>(),
      restrictions: [],
      restrictionLists: [],
    }
  }
  const factions = new Map<string, FactionContent>()
  for (const [slug, content] of loaded.datacards.factions) {
    if (!kept.has(content)) kept.set(content, keep(content))
    const trimmed = kept.get(content)
    if (trimmed) factions.set(slug, trimmed)
  }
  return { ...noDatacards(), factions }
}

/** The catalogue and rules the service reads a faction ID in, as `catalogueEditionLoaders` resolves them. */
type DetachmentSources = {
  catalogueFor: (catalogueId: string) => LoadedCatalogue | null | undefined
  rulesFor: (catalogueId: string) => LoadedRules | null | undefined
}

/**
 * The Detachment details a download holds under a faction ID: each of its Detachments as the service answers it for that
 * ID, whichever faction's reference page publishes it, since the builder and the print pack read a list's Detachments under
 * the list's own ID. A Detachment the service has no details for has none here.
 */
export function heldDetachmentDetails(
  versions: DetachmentSources,
  faction: { id: string; detachments: readonly { slug: string }[] },
): ReferenceQuery[] {
  const catalogue = versions.catalogueFor(faction.id)
  const rules = versions.rulesFor(faction.id)
  if (!catalogue || !rules) return []
  return faction.detachments.flatMap(({ slug }) => {
    const data = detachmentReference(catalogue, rules, faction.id, slug)
    return data ? [{ key: ['detachment-detail', faction.id, slug], data }] : []
  })
}

/**
 * What a download holds for a battle faction no offered faction carries (not in `offered`), as a plain ID the current
 * rules version offers under its own: the service answers it, so the download holds its answer too, with its Detachments'
 * details, which a list saved on that plain ID opens by it.
 */
export function unofferedFactionQueries<F extends { id: string; detachments: readonly { slug: string }[] }>(
  factions: readonly F[],
  offered: ReadonlySet<string>,
  versions: DetachmentSources,
  answer: (faction: F) => unknown,
): ReferenceQuery[] {
  return factions.flatMap((faction) =>
    offered.has(faction.id) ? [] : [{ key: ['faction', faction.id], data: answer(faction) }, ...heldDetachmentDetails(versions, faction)],
  )
}

export async function writeReferenceBundle(outDir: string, directory: string, runtime?: CatalogueRuntime) {
  const { catalogue, rules } = loadSnapshotWithRules(directory)
  const versions = catalogueEditionLoaders(
    directory,
    () => catalogue,
    () => rules,
    runtime ?? null,
  )
  const canonical = versions.canonicalCatalogue(
    runtime
      ? null
      : referenceCatalogue(
          directory,
          () => catalogue,
          () => rules,
        ),
  )
  if (!canonical) throw new Error('Offline reference canonical catalogue is unavailable')
  const sources = { catalogue: () => catalogue, rules: () => rules, canonicalCatalogue: () => canonical }
  const history = loadCatalogueHistory(directory) ?? []
  const historyCanonical = (slug: string) => versions.pageCanonical(slug, versions.canonicalFor(slug), () => canonical)
  const queries: ReferenceQuery[] = []
  const put = (key: readonly unknown[], data: unknown) => {
    if (data == null) throw new Error(`Offline reference is incomplete: ${key.join('/')}`)
    queries.push({ key, data: offlineSummaries(data) })
  }
  const versioned = versions.factions()!
  const factions = versioned.factions.map((faction) => ({
    ...faction,
    icon: rules.factionIcons.get(routeSlug(faction.displayName)) ?? null,
  }))
  put(['faction-index'], {
    revision: versioned.revision,
    factions,
  })
  put(['combat-units'], versions.combatUnits())
  const referenceFactions = [...factions]
  const queued = new Set(factions.map((faction) => faction.id))
  const queueReference = (catalogueId: string) => {
    const faction = versions.factionFor(catalogueId)
    if (!faction || queued.has(faction.id)) return
    queued.add(faction.id)
    referenceFactions.push({
      ...faction,
      icon: rules.factionIcons.get(routeSlug(faction.displayName)) ?? null,
    })
  }
  for (const faction of referenceFactions) {
    const selectedCatalogue = versions.catalogueFor(faction.id)!
    const selectedRules = versions.rulesFor(faction.id)
    if (!selectedRules) throw new Error(`Offline reference rules are unavailable for ${faction.id}`)
    const selectedCanonical = versions.canonicalFor(faction.id) ?? canonical
    const selectedSources = { catalogue: () => selectedCatalogue, rules: () => selectedRules, canonicalCatalogue: () => selectedCanonical }
    put(['faction', faction.id], faction)
    put(['faction', faction.slug], faction)
    if (faction.isDefault) put(['faction', routeSlug(faction.displayName)], faction)
    const units = await referenceFactionDatasheets(selectedCatalogue, { catalogueId: faction.id, query: '' })
    put(['faction-datasheets', faction.id, ''], units)
    for (const unit of units) {
      const sheet = referenceDatasheetBySlug(selectedSources, { catalogueId: faction.id, slug: unit.slug })
      put(['datasheet-slug', faction.id, unit.slug], sheet)
      const changes = { kind: 'datasheet' as const, faction: faction.slug, slug: sheet?.slug ?? unit.slug }
      put(
        ['reference-changes', changes.kind, changes.faction, changes.slug],
        recentReferenceChanges(history, historyCanonical(faction.slug), changes),
      )
      for (const relationship of [...(sheet?.attachments ?? []), ...(sheet?.leaders ?? []), ...(sheet?.supporters ?? [])])
        if (relationship.route) queueReference(relationship.route.catalogueId)
    }
    const held = heldDetachmentDetails(versions, faction)
    for (const { key, data } of held) put(key, data)
    for (const detachment of faction.detachments) {
      if (detachment.referenceRoute) queueReference(detachment.referenceRoute.catalogueId)
      // The faction's own reference page lists each Detachment it publishes, so each needs its details.
      if (detachment.referenceRoute?.catalogueId === faction.slug && !held.some(({ key }) => key[2] === detachment.slug))
        throw new Error(`Offline reference is incomplete: detachment-detail/${faction.id}/${detachment.slug}`)
    }
  }
  for (const { key, data } of unofferedFactionQueries(versions.battleFactions(), queued, versions, (faction) => ({
    ...faction,
    icon: rules.factionIcons.get(routeSlug(faction.displayName)) ?? null,
  })))
    put(key, data)
  const summaries = completeSteps(vsDataSummariesSteps(directory, canonical.ruleDocuments))
  put(['rule-summary-credits'], summaries?.attributions() ?? [])
  put(['rule-ability-summaries'], summaries?.abilities() ?? {})
  for (const [key, summary] of Object.entries(summaries?.coreRules() ?? {})) put(['rule-core-summary', key], summary)
  for (const [at, edition] of (summaries?.editions ?? []).entries()) put(['rule-units', at ? edition : null], summaries!.unitsIn(edition))
  for (const file of summaries ? [MISSION_SUMMARIES, RULE_SUMMARIES] : []) {
    const answer = summaries!.summariesIn(file)
    if (Object.keys(answer.records).length) put(['rule-summary-records', file], answer)
  }
  // Pasted army text in another language is read on the device too, so the names it may state travel with the download:
  // every name BSData gave an entry of the current rules version, frozen, which New Recruit's translations are keyed by,
  // and the catalogue's for one added since. Translated descriptions stay behind, as do entries BSData names with a
  // notice of several sentences, and an earlier rules version's names, which would take the part past its size limit.
  const stateable = new Set([
    ...[legacyImportIds.datasheetNames, legacyImportIds.detachmentNames, legacyImportIds.entryNames]
      .flatMap((frozen) => [...frozen].flatMap(([key, names]) => (key.includes('~') ? [] : names)))
      .filter((name) => !/[.!?]\s/.test(name)),
    ...[...catalogue.index.definitions.values()].flatMap((definition) =>
      definition.name && !/[.!?]\s/.test(definition.name) ? [definition.name] : [],
    ),
    ...[...catalogue.detachments.values()].flatMap((detachments) => detachments.options.map((option) => option.name)),
    ...catalogue.factions.map((faction) => faction.name.split(' - ').at(-1)!),
    ...(rules.dispositions?.values() ?? []),
    // The official app's names are all names, but its English can differ from the catalogue's, as "Imperium’s Sword".
    ...spellingGroups(readVsDataRelease(directory)?.names).flat(),
  ])
  put(
    ['import-translations'],
    [...loadCatalogueTranslations(directory)].filter(([english]) => stateable.has(english)),
  )
  const ruleIndex = referenceRuleIndex(sources)
  put(['rule-index'], ruleIndex)
  for (const document of ruleIndex!.documents)
    for (const section of document.sections)
      put(
        ['rule-section', RULE_OUTLINE, document.slug, section.slug],
        referenceRuleSection(sources, { documentId: document.slug, sectionId: section.slug }),
      )
  const references = gameReferencesFor(rules)
  put(['game-references'], references)
  for (const disposition of references.dispositions)
    put(['disposition-detachments', disposition.id], detachmentsOffering(factions, disposition.id))
  const matchups = new Map<string, string[]>()
  for (const pack of references.packs)
    for (const mission of pack.missions)
      for (const pair of mission.matchups) {
        if (!pair[0] || !pair[1]) continue
        const ids = terrainMatchupIds([pair[0].id, pair[1].id])
        matchups.set(JSON.stringify(ids), ids)
      }
  for (const ids of matchups.values())
    put(['terrain-references', TERRAIN_GEOMETRY_VERSION, ...ids], {
      layouts: rules.terrainLayouts.filter((layout) => ids.includes(layout.matchupId)),
      templates: rules.terrainTemplates,
    })
  put(['deployments'], rules.deployments)
  const constructionFor = (selectedCatalogue: typeof catalogue, selectedRules: typeof rules) => ({
    version: 1 as const,
    revision: selectedCatalogue.index.revision,
    ...(selectedCatalogue.edition ? { edition: selectedCatalogue.edition } : {}),
    ...(selectedCatalogue.datacardExcludedCatalogueIds
      ? {
          datacardExcludedCatalogueIds: [...selectedCatalogue.datacardExcludedCatalogueIds].map((id) => id.split('~').at(-1)!),
        }
      : {}),
    files: constructionFilesForEdition(
      selectedCatalogue
        .definitions!.files.toSorted((left, right) => (path.basename(left.path) < path.basename(right.path) ? -1 : 1))
        .map(({ file }) => file),
      selectedCatalogue.edition,
    ),
    definitionFacts: packRuntimeData(downloadedTextFacts(downloadedDefinitionFacts(selectedCatalogue))),
    // The facts above hold every card text's too, so the cards' own facts would only repeat them.
    datacards: packRuntimeData(deviceDatacards(selectedCatalogue)),
    ...(selectedCatalogue.keywords ? { keywords: [...selectedCatalogue.keywords] } : {}),
    ...(selectedCatalogue.baseSizes ? { baseSizes: { ...selectedCatalogue.baseSizes } } : {}),
    // No catalogue reads the field manual fork any more; the empty part stays, as a device checks that a download has one.
    mfm: packRuntimeData(null),
    ...(selectedCatalogue.vsPoints ? { vsPoints: packRuntimeData(selectedCatalogue.vsPoints) } : {}),
    // A device reads the shells already decided, so it never decides one itself.
    ...(selectedCatalogue.vsRoster ? { vsRoster: packRuntimeData(vsDecidedRoster(selectedCatalogue)) } : {}),
    ...(selectedCatalogue.vsProfiles ? { vsProfiles: packRuntimeData(selectedCatalogue.vsProfiles) } : {}),
    // The frozen entry names would take the rules part past its size limit, so they travel in their own part.
    rules: packRuntimeData({
      ...selectedRules,
      ...(selectedRules.importNames ? { importNames: { ...selectedRules.importNames, entryNames: new Map() } } : {}),
      terrainLayouts: [],
      terrainTemplates: [],
    }),
  })
  const write = async (kind: 'reference' | 'construction', value: unknown, limit?: number) => {
    const part = encodeOfflinePart(value, limit)
    const asset = `/assets/${kind}-${part.revision}.bin`
    await writeFile(path.join(outDir, 'assets', path.basename(asset)), part.compressed)
    return asset
  }
  const grouped = groupBy(queries, (query) => referencePart(query.key))
  const parts: Record<string, string> = {}
  for (const [name, entries] of grouped) if (name) parts[name] = await write('reference', entries)
  const reference = {
    core: await write('reference', grouped.get(null) ?? []),
    search: await write('reference', publishedSearchIndex(versions.searchIndex()!)),
    parts,
  }
  const base = constructionFor(catalogue, rules)
  // Editions share against the whole base; VS Data's part of it is written apart from the catalogue's.
  const { rules: baseRules, vsRoster, vsPoints, vsProfiles, ...baseCatalogue } = base
  const baseEditions: OfflineConstructionBase[] = []
  const editions: Record<string, string> = {}
  for (const { edition, base: current } of readCatalogueComposition(directory)?.editions ?? []) {
    const id = editionCatalogueId(edition.id, edition.catalogueIds[0]!)
    const selectedCatalogue = versions.catalogueFor(id)
    const selectedRules = versions.rulesFor(id)
    if (!selectedCatalogue || !selectedRules) throw new Error(`Offline construction data is unavailable for ${id}`)
    if (current) baseEditions.push({ base: true, version: 1, edition, revision: selectedCatalogue.index.revision })
    else
      editions[edition.id] = await write(
        'construction',
        sharedEdition(constructionFor(selectedCatalogue, selectedRules), base),
        MAX_CONSTRUCTION_PART_BYTES,
      )
  }
  const construction = {
    catalogue: await write('construction', { ...baseCatalogue, editions: baseEditions }, MAX_CONSTRUCTION_PART_BYTES),
    rules: await write('construction', { revision: base.revision, rules: baseRules }),
    vs: await write(
      'construction',
      { ...(vsRoster ? { vsRoster } : {}), ...(vsPoints ? { vsPoints } : {}), ...(vsProfiles ? { vsProfiles } : {}) },
      MAX_CONSTRUCTION_PART_BYTES,
    ),
    importNames: await write(
      'construction',
      { importEntryNames: packRuntimeData(legacyImportIds.entryNames) } satisfies OfflineConstructionImportNames,
      MAX_CONSTRUCTION_PART_BYTES,
    ),
    editions,
  }
  const manifest: OfflineReferenceVersion = {
    revision: hash('sha256', JSON.stringify({ reference, construction })),
    reference,
    construction,
  }
  await writeFile(path.join(outDir, 'offline-reference-version.json'), JSON.stringify(manifest))
}
