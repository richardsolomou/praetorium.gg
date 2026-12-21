import type { CanonicalDatasheet, CanonicalDetachment, UnitSummary } from '../contracts/catalogue'
import {
  datasheetWithSummaries,
  detachmentSummaries,
  detachmentWithSummaries,
  missionCardWithSummaries,
  type RuleSummaryFinder,
  withSummary,
} from './referenceSummaries'
import type { ReferenceDocument } from '../contracts/reference'
import type { TerrainLayout } from '../contracts/terrain'
import type { DatasheetRelationship } from '../core/datasheet'
import { publishedFacts } from '../core/sourceText'
import { byId, countBy, remember } from '../core/collections'
import { catalogueEditionId } from '../core/catalogueEdition'
import { joinKey, sameText } from '../core/text'
import { normalizedName } from '../core/name'
import { fuzzyNameScore } from '../core/datasheetSearch'
import { datasheetPageBySlug } from '../core/datasheetSlug'
import { unitsIn } from '../shared/cataloguePicker'
import { entryFactions, type LoadedCatalogue } from '../shared/catalogueIndex'
import { factionByVsName, factionDisplayName } from '../shared/factionNames'
import { dispositionMatchups, gameReferencesFor, matchupMission } from '../shared/gameReferences'
import { detachmentsOffering, type DispositionFaction } from '../shared/factionReferences'
import { holdsNoBsdataBooks, offeredDetachments } from '../shared/vsDataOffers'
import { isOfferedToLists } from '../shared/vsDataPicks'
import { isVsOnlyEntry, vsCostRows, vsUnitPrice } from '../shared/vsDataPoints'
import { vsDefinitionsOf, vsUnitIdOf } from '../shared/vsDataBuild'
import { vsCompositionOf } from '../shared/catalogue'
import { attachmentIndexFor } from '../shared/vsBookAttachments'
import { mfmCopyLabel } from '../shared/mfm'
import type { VsAttachment } from '../core/attach'
import { CRUCIBLE_UNITS_PER_ROSTER } from '../core/vsDataRoster'
import { terrainMatchupIds } from '../contracts/terrainReference'
import { datasheetRoute, publishedRevisions, referenceDocument, type ReferenceCorpus, versionRecords } from './referenceCorpus'
import type { LoadedRules } from '../shared/rules'

export type ReferenceFaction = { id: string; slug: string; name: string; datasheets: number; detachments: number }

export function referenceFactions(corpus: ReferenceCorpus): ReferenceFaction[] {
  const factions = new Map<string, ReferenceFaction>()
  for (const sheet of corpus.catalogue.datasheets) {
    const slug = sheet.referenceRoute?.catalogueId ?? sheet.catalogueId
    remember(factions, sheet.catalogueId, () => ({
      id: sheet.catalogueId,
      slug,
      name: sheet.faction,
      datasheets: 0,
      detachments: 0,
    })).datasheets += 1
  }
  for (const detachment of corpus.catalogue.detachments) {
    remember(factions, detachment.catalogueId, () => ({
      id: detachment.catalogueId,
      slug: detachment.factionSlug,
      name: detachment.faction,
      datasheets: 0,
      detachments: 0,
    })).detachments += 1
  }
  return [...factions.values()].toSorted((left, right) => left.name.localeCompare(right.name))
}

export function referenceIndex(corpus: ReferenceCorpus) {
  const kinds = Object.fromEntries(countBy(corpus.documents, (document) => document.kind))
  return {
    corpusRevision: corpus.revision,
    revisions: publishedRevisions(corpus.catalogue.revisions),
    kinds,
    factions: referenceFactions(corpus),
    missionPacks: corpus.documents.filter((document) => document.id.startsWith('mission-pack:')).map(documentSummary),
    ruleDocuments: corpus.catalogue.ruleDocuments.map((document) => ({
      id: document.id,
      slug: document.slug,
      title: document.title,
      sections: document.sections.length,
      url: `/rules/${document.slug}`,
    })),
  }
}

const documentSummary = (document: ReferenceDocument) => ({ id: document.id, title: document.title, url: document.url })

export type ReferenceUnitsQuery = { battleSize?: number; detachment?: string; nonMatchedPlay?: boolean; query?: string }

export function referenceUnits(
  corpus: ReferenceCorpus,
  loaded: LoadedCatalogue,
  faction: string,
  { battleSize, detachment, nonMatchedPlay = false, query }: ReferenceUnitsQuery = {},
  currentCatalogueIds: ReadonlySet<string> = new Set(),
) {
  const foundFaction = referenceFaction(corpus, faction)
  if (!foundFaction) return null
  const sheets = factionDatasheets(corpus, loaded, foundFaction.id, currentCatalogueIds)
  const selectedDetachment = detachment ? referenceDetachment(corpus, loaded, foundFaction.id, detachment, currentCatalogueIds) : null
  if (detachment && !selectedDetachment) return null
  const detachmentIds = selectedDetachment ? [selectedDetachment.id] : []
  const wanted = query?.trim().toLocaleLowerCase()
  // Roster planning lists only what a list may take; the simulator's `factionUnits` keeps every datasheet.
  const offered = factionUnits(loaded, foundFaction, { battleSize, detachmentIds, nonMatchedPlay }).filter((unit) =>
    isOfferedToLists(loaded, foundFaction.id, unit.id),
  )
  const offeredIds = new Set(offered.map((unit) => unit.id))
  const facts = new Map(
    offered.flatMap((unit) => {
      const vsOnly = sheets.get(unit.id) || !isVsOnlyEntry(unit.id) ? undefined : vsOnlyFacts(loaded, foundFaction.id, unit, offered)
      return vsOnly ? [[unit.id, vsOnly] as const] : []
    }),
  )
  const all = withVsOnlyLeaders(
    offered.map((unit) => unitReference(corpus, unit, sheets.get(unit.id), offeredIds, facts.get(unit.id))),
    facts,
  )
  const units = wanted ? queriedUnits(all, wanted) : all
  return {
    faction: foundFaction,
    battleSize: battleSize ?? null,
    nonMatchedPlay,
    query: wanted || null,
    detachment: selectedDetachment ? detachmentWithSummaries(corpus.summaries, selectedDetachment, corpus.bearers) : null,
    detachments: selectedDetachment
      ? null
      : factionDetachments(corpus, loaded, foundFaction.id, currentCatalogueIds).map((found) =>
          detachmentOverview(corpus.summaries, found),
        ),
    // Each unit's limit is read against an empty list, so the cap the Crucible datasheets share is stated once beside them,
    // and only when this answer lists one of them.
    crucibleUnitLimit: units.some((unit) => unit.nonMatchedPlay === 'crucible') ? CRUCIBLE_UNITS_PER_ROSTER : null,
    units,
    revisions: publishedRevisions(corpus.catalogue.revisions),
  }
}

/** The units whose name or keywords contain the query, or else those whose names are close to a mistyped one. */
function queriedUnits<T extends { name: string; keywords: readonly string[] }>(units: readonly T[], wanted: string) {
  const containing = units.filter((unit) => [unit.name, ...unit.keywords].some((value) => value.toLocaleLowerCase().includes(wanted)))
  if (containing.length) return containing
  return units
    .flatMap((unit) => {
      const score = fuzzyNameScore(wanted, unit.name)
      return score === null ? [] : [{ unit, score }]
    })
    .toSorted((left, right) => left.score - right.score)
    .map(({ unit }) => unit)
}

/** The units a faction's lists can take, as list_units offers them. */
export function factionUnits(
  loaded: LoadedCatalogue,
  faction: ReferenceFaction,
  options: { battleSize?: number; detachmentIds?: readonly string[]; nonMatchedPlay?: boolean } = {},
) {
  return unitsIn(loaded, faction.id, '', options)
}

/** The names of the detachments a faction's lists can take, including any its codex holds. */
export const factionDetachmentNames = (loaded: LoadedCatalogue, factionId: string) =>
  offeredDetachments(loaded, factionId).map((option) => option.name)

/**
 * The datasheet behind each unit a faction offers: its own, or else the copy filed under the
 * catalogue that owns the entry at the same rules version, as a chapter fields Intercessors and an
 * army fields an assassin from Agents of the Imperium. A shared library owns some entries and files
 * no pages, so several factions hold copies; the copy of the one faction the entry's Faction keyword
 * names wins, as an Armiger cites Imperial Knights. Another faction's copy stands in only when it is
 * the one copy at that version; otherwise the unit has no citation rather than a wrong one.
 */
export function factionDatasheets(
  corpus: ReferenceCorpus,
  loaded: LoadedCatalogue,
  factionId: string,
  currentCatalogueIds: ReadonlySet<string>,
) {
  const sameVersion = sameRulesVersion(factionId, currentCatalogueIds)
  const copies = new Map<string, CanonicalDatasheet[]>()
  const sheets = new Map<string, CanonicalDatasheet>()
  for (const sheet of versionRecords(corpus, factionId).datasheets) {
    if (sheet.catalogueId === factionId) sheets.set(sheet.id, sheet)
    else if (sameVersion(sheet.catalogueId)) remember(copies, sheet.id, () => []).push(sheet)
  }
  for (const [id, candidates] of copies) {
    if (sheets.has(id)) continue
    const owned = ownedCopies(loaded, factionId, id, candidates)
    const named = entryFactions(loaded, id)
    const keyworded = named.size === 1 ? candidates.filter((sheet) => named.has(catalogueFaction(loaded, sheet.catalogueId))) : []
    const chosen = owned.length ? owned : keyworded.length ? keyworded : candidates
    if (chosen.length === 1) sheets.set(id, chosen[0]!)
  }
  return sheets
}

/**
 * The page another faction holds under `slug`, at the rules version `factionId` reads, for any unit that faction doesn't
 * field: VS Data files Hell Talon under Chaos Space Marines alone, where BSData gave every Chaos army a page of it, so a
 * Death Guard address for it still finds it. Any faction's address for that slug finds the same page, as VS Data records
 * no faction relation that ties Death Guard to Chaos Space Marines; the address can only mean that page. Null unless
 * exactly one page answers.
 */
export function datasheetPageElsewhere(corpus: ReferenceCorpus, factionId: string, slug: string, currentCatalogueIds: ReadonlySet<string>) {
  const sameVersion = sameRulesVersion(factionId, currentCatalogueIds)
  const pages = versionRecords(corpus, factionId).datasheets.filter(
    (sheet) => sheet.catalogueId !== factionId && sameVersion(sheet.catalogueId) && datasheetRoute(sheet).slug === slug,
  )
  // Copies filed under several factions that all read on one page count as that page.
  return new Set(pages.map((sheet) => datasheetCitation(corpus, sheet).url)).size === 1 ? pages[0]! : null
}

/**
 * The copies filed under the book that owns an entry: the catalogue's that defines it, else, in a catalogue with no BSData
 * books, the books the frozen book map files under the VS Data faction of the unit the entry stands for.
 */
function ownedCopies(loaded: LoadedCatalogue, factionId: string, entryId: string, candidates: readonly CanonicalDatasheet[]) {
  const owner = loaded.index.catalogueOf.get(entryId)
  if (owner) return candidates.filter((sheet) => bookId(sheet.catalogueId) === bookId(owner))
  if (!holdsNoBsdataBooks(loaded)) return []
  const unit = vsUnitIdOf(loaded, factionId, entryId)
  const faction = unit ? vsDefinitionsOf(loaded)?.get('unit', unit)?.data.faction : undefined
  const books = loaded.vsRoster?.books ?? {}
  return faction ? candidates.filter((sheet) => books[bookId(sheet.catalogueId)] === faction) : []
}

/** A catalogue id without the rules version that may prefix it. */
const bookId = (catalogueId: string) => catalogueId.slice(catalogueId.indexOf('~') + 1)

const catalogueFaction = (loaded: LoadedCatalogue, catalogueId: string) =>
  factionDisplayName((loaded.index.catalogues.get(catalogueId) ?? loaded.index.catalogues.get(bookId(catalogueId)))?.name ?? '')

/** Whether a catalogue holds the rules version a faction reads: its edition's, or for a current faction the current ones. */
function sameRulesVersion(factionId: string, currentCatalogueIds: ReadonlySet<string>) {
  const edition = catalogueEditionId(factionId)
  return (catalogueId: string) => catalogueEditionId(catalogueId) === edition || (!edition && currentCatalogueIds.has(catalogueId))
}

/**
 * A faction by the id, URL slug, or display name an agent read from the reference, or by the VS Data faction it plays, as
 * "Asuryani" for Aeldari. A plain name takes current rules and ignores case, punctuation, and apostrophes, so "Tau Empire"
 * finds T’au Empire.
 */
export function referenceFaction(corpus: ReferenceCorpus, faction: string) {
  const wanted = faction.trim().toLocaleLowerCase()
  const key = joinKey(faction)
  const factions = referenceFactions(corpus)
  const current = (candidate: ReferenceFaction) => !candidate.name.includes(' · Preview') && !candidate.name.includes(' · Archived')
  const playing = factionByVsName(faction, corpus.factions ?? [])
  return (
    factions.find((candidate) => [candidate.id, candidate.slug, candidate.name].some((value) => value.toLocaleLowerCase() === wanted)) ??
    factions.find((candidate) => current(candidate) && joinKey(candidate.name.split(' · ')[0]!) === key) ??
    // A current rules version's book is listed under its book's ID in the current corpus.
    (playing
      ? (factions.find((candidate) => candidate.id === playing.id) ??
        factions.find((candidate) => current(candidate) && bookId(candidate.id) === bookId(playing.id)))
      : undefined)
  )
}

/**
 * A detachment the faction's lists can take, including one its codex holds, such as Gladius for a
 * chapter. Every rules version keeps its own copy under the same id: a versioned faction takes its
 * version's, and a current faction takes the codex's current one, which may itself be versioned.
 */
export function referenceDetachment(
  corpus: ReferenceCorpus,
  loaded: LoadedCatalogue,
  factionId: string,
  detachment: string,
  currentCatalogueIds: ReadonlySet<string>,
) {
  const wanted = detachment.trim().toLocaleLowerCase()
  const offered = new Set(offeredDetachments(loaded, factionId).map((option) => option.id))
  const named = versionRecords(corpus, factionId).detachments.filter((candidate) =>
    [candidate.id, candidate.slug, candidate.name].some((value) => value.toLocaleLowerCase() === wanted),
  )
  const sameVersion = sameRulesVersion(factionId, currentCatalogueIds)
  return (
    named.find((candidate) => candidate.catalogueId === factionId) ??
    named.find((candidate) => offered.has(candidate.id) && sameVersion(candidate.catalogueId))
  )
}

/** Every detachment a faction's lists can take, each in the rules version referenceDetachment would read. */
function factionDetachments(corpus: ReferenceCorpus, loaded: LoadedCatalogue, factionId: string, currentCatalogueIds: ReadonlySet<string>) {
  const sameVersion = sameRulesVersion(factionId, currentCatalogueIds)
  const { detachments } = versionRecords(corpus, factionId)
  return offeredDetachments(loaded, factionId).flatMap((option) => {
    const copies = detachments.filter((candidate) => candidate.id === option.id)
    const found =
      copies.find((candidate) => candidate.catalogueId === factionId) ?? copies.find((candidate) => sameVersion(candidate.catalogueId))
    return found ? [found] : []
  })
}

/**
 * What an agent compares detachments by before choosing one, each Enhancement with what it does as its page says;
 * list_units with that detachment gives the rest.
 */
function detachmentOverview(finder: RuleSummaryFinder, detachment: CanonicalDetachment) {
  const summaries = detachmentSummaries(finder, detachment).enhancements
  return {
    name: detachment.name,
    points: detachment.points,
    dispositions: detachment.dispositions,
    rules: detachment.rules.map((rule) => rule.name),
    enhancements: detachment.enhancements.map(({ name, points }, at) => withSummary({ name, points }, summaries[at] ?? null)),
    referenceId: `detachment:${detachment.factionSlug}:${detachment.slug}`,
  }
}

/** Where a datasheet is read: its canonical page and the id get_reference_record accepts. */
export function datasheetCitation(corpus: ReferenceCorpus, sheet: CanonicalDatasheet | undefined) {
  if (!sheet) return { url: null, referenceId: null }
  const route = datasheetRoute(sheet)
  const referenceId = `datasheet:${route.catalogueId}:${route.slug}`
  return {
    url: corpus.byId.get(referenceId)?.url ?? `/factions/${route.catalogueId}/datasheets/${route.slug}`,
    referenceId,
  }
}

/**
 * What list_units says of a unit only VS Data defines (`vs:<unit>`), which has no catalogue datasheet: its record's
 * keywords, model counts and cost rows, and the units it leads or supports and is led or supported by as the book's
 * attachment index reads VS Data's records, each named as this answer names the units a list may take.
 */
type VsOnlyFacts = Pick<CanonicalDatasheet, 'keywords' | 'composition' | 'costs'> & {
  canLead: string[]
  canSupport: string[]
  canBeLedBy: string[]
  canBeSupportedBy: string[]
  /** The ids of the units it leads and supports, which `withVsOnlyLeaders` names it on. */
  hosts: { leader: string[]; support: string[] }
}

function vsOnlyFacts(
  loaded: LoadedCatalogue,
  catalogueId: string,
  unit: UnitSummary,
  offered: readonly UnitSummary[],
): VsOnlyFacts | undefined {
  const definitions = vsDefinitionsOf(loaded)
  const unitId = vsUnitIdOf(loaded, catalogueId, unit.id)
  const record = unitId ? definitions?.get('unit', unitId) : undefined
  if (!definitions || !unitId || !record) return undefined
  // VS Data's spelling, a Faction keyword marked as the catalogue's datasheets mark one.
  const factionKeywords = new Set(record.data.factionKeywords ?? [])
  const keywords = (record.data.keywords ?? [])
    .map((keyword) => (factionKeywords.has(keyword) ? `Faction: ${keyword}` : keyword))
    .toSorted()
  const costs = (vsCostRows(loaded.vsPoints, catalogueId, unit.id, vsUnitPrice(definitions, unitId)) ?? []).map((row) =>
    row.copies ? { ...row, copies: mfmCopyLabel(row.copies) } : row,
  )
  const attachments = attachmentIndexFor(loaded, catalogueId).attachments ?? {}
  const vsUnits = new Map(offered.map((other) => [other.id, vsUnitIdOf(loaded, catalogueId, other.id)]))
  // The offered units a record names in a role. A name the record types stands only for its VS Data units (`hostUnits`),
  // as `admitsHost` reads it, so an allied army's Sanctifiers are not the list's own.
  const hostsOf = (attachment: VsAttachment | undefined, kind: 'leader' | 'support') => {
    if (!attachment || attachment.joins) return []
    const targets = [
      ...(attachment.kind === kind ? attachment.targets : []),
      ...(attachment.conditional ?? []).flatMap((entry) => (entry.kind === kind ? (entry.targets ?? []) : [])),
    ]
    return offered.filter((host) => {
      const own = vsUnits.get(host.id)
      return targets.some((target) => {
        const units = own ? attachment.hostUnits?.[normalizedName(target)] : undefined
        return sameText(target, host.name) && (!units || units.includes(own!))
      })
    })
  }
  const named = (units: readonly UnitSummary[]) => [...new Set(units.map((other) => other.name))]
  const joiners = (kind: 'leader' | 'support') =>
    named(offered.filter((other) => other.id !== unit.id && hostsOf(attachments[other.id], kind).some((host) => host.id === unit.id)))
  const leads = hostsOf(attachments[unit.id], 'leader')
  const supports = hostsOf(attachments[unit.id], 'support')
  return {
    keywords,
    composition: vsCompositionOf(loaded, catalogueId, unit.id) ?? [],
    costs,
    canLead: named(leads),
    canSupport: named(supports),
    canBeLedBy: joiners('leader'),
    canBeSupportedBy: joiners('support'),
    hosts: { leader: leads.map((host) => host.id), support: supports.map((host) => host.id) },
  }
}

/**
 * Each unit a `vs:` unit leads or supports names it among its leaders or supporters, as a catalogue datasheet's page
 * names only the catalogue's datasheets.
 */
function withVsOnlyLeaders<T extends { id: string; name: string; canBeLedBy: string[]; canBeSupportedBy: string[] }>(
  units: T[],
  facts: ReadonlyMap<string, VsOnlyFacts>,
): T[] {
  if (!facts.size) return units
  const joining = (host: T, kind: 'leader' | 'support') =>
    units.filter((joiner) => facts.get(joiner.id)?.hosts[kind].includes(host.id)).map((joiner) => joiner.name)
  return units.map((host) => {
    const leaders = joining(host, 'leader')
    const supporters = joining(host, 'support')
    return leaders.length || supporters.length
      ? {
          ...host,
          canBeLedBy: [...new Set([...host.canBeLedBy, ...leaders])],
          canBeSupportedBy: [...new Set([...host.canBeSupportedBy, ...supporters])],
        }
      : host
  })
}

function unitReference(
  corpus: ReferenceCorpus,
  unit: UnitSummary,
  sheet: CanonicalDatasheet | undefined,
  offered: ReadonlySet<string>,
  vsOnly?: VsOnlyFacts,
) {
  // A relationship names only a unit this list can take, so a Legends leader stays out of a matched play list, and so
  // does a target no datasheet the list may take answers to.
  const names = (relationships: readonly DatasheetRelationship[]) =>
    relationships
      .filter((relationship) => relationship.entryId !== null && offered.has(relationship.entryId))
      .map((relationship) => relationship.name)
  return {
    ...unit,
    keywords: vsOnly?.keywords ?? sheet?.keywords ?? [],
    // Composition is often withheld rules text, which would publish as empty strings.
    composition: (vsOnly?.composition ?? sheet?.composition ?? []).map(publishedFacts).filter(Boolean),
    // Most costs apply to any list, so a condition is named only where one applies.
    costs: (vsOnly?.costs ?? sheet?.costs ?? []).map(({ keyword, faction, detachment, allied, mix, ...cost }) => ({
      ...cost,
      ...(keyword ? { keyword } : {}),
      ...(faction ? { faction } : {}),
      ...(detachment ? { detachment } : {}),
      ...(allied ? { allied } : {}),
      ...(mix ? { mix } : {}),
    })),
    canLead: vsOnly?.canLead ?? names(sheet?.attachments.filter((relationship) => relationship.kind === 'leader') ?? []),
    canSupport: vsOnly?.canSupport ?? names(sheet?.attachments.filter((relationship) => relationship.kind === 'support') ?? []),
    canBeLedBy: vsOnly?.canBeLedBy ?? names(sheet?.leaders ?? []),
    canBeSupportedBy: vsOnly?.canBeSupportedBy ?? names(sheet?.supporters ?? []),
    // A unit only VS Data defines has no datasheet page to cite.
    ...datasheetCitation(corpus, sheet),
  }
}

export const referenceRecordCatalogueId = (id: string) => /^(?:datasheet|detachment|army-rule):([^:]+):/.exec(id)?.[1]

export function referenceRecord(
  corpus: ReferenceCorpus,
  rules: LoadedRules | null,
  id: string,
  factions: readonly DispositionFaction[] = [],
) {
  if (id.startsWith('datasheet:')) return datasheetRecord(corpus, id)
  const document = referenceDocument(corpus, id)
  if (!document) return null
  const references = rules ? gameReferencesFor(rules) : null
  const finder = corpus.summaries
  let data: unknown = document
  if (id.startsWith('detachment:')) {
    const [, factionSlug, slug] = id.split(':')
    const detachment = versionRecords(corpus, factionSlug ?? '').detachments.find(
      (candidate) => candidate.factionSlug === factionSlug && candidate.slug === slug,
    )
    data = detachment && detachmentWithSummaries(finder, detachment, corpus.bearers)
  } else if (id.startsWith('mission-pack:') && references) {
    const packId = id.slice('mission-pack:'.length)
    const pack = references.packs.find((candidate) => candidate.id === packId)
    const byDetachment = references.detachmentPacks.find((candidate) => candidate.id === packId)
    data = pack
      ? {
          ...pack,
          missions: pack.missions.map((mission) => missionWithSummaries(finder, mission)),
          twists: pack.twists.map((twist) => withSummary(twist, finder.mission('mission-twist', twist.id))),
          dispositions: references.dispositions,
          secondaries: references.secondaries.map(cardSummary),
        }
      : byDetachment && {
          ...byDetachment,
          primaries: byDetachment.primaries.map((primary) => missionCardWithSummaries(finder, primary)),
        }
  } else if (id.startsWith('mission:secondary:') && references) {
    const card = references.secondaries.find((candidate) => candidate.key === id.slice('mission:secondary:'.length))
    data = card && missionCardWithSummaries(finder, card)
  } else if (id.startsWith('mission:') && references) {
    const [, packId, missionId] = id.split(':')
    const primary = references.detachmentPacks
      .find((candidate) => candidate.id === packId)
      ?.primaries.find((candidate) => candidate.key === missionId)
    if (primary) return { document, data: missionCardWithSummaries(finder, primary) }
    const mission = references.packs.find((candidate) => candidate.id === packId)?.missions.find((candidate) => candidate.id === missionId)
    if (!mission) return null
    const setups = missionSetups(corpus, rules, mission.matchups)
    return {
      document: {
        ...document,
        ...objectiveProvenance(
          corpus,
          document,
          setups.flatMap((setup) => setup.terrain),
        ),
      },
      data: { ...missionWithSummaries(finder, mission), setups },
    }
  } else if (id.startsWith('disposition:') && references) {
    const disposition = references.dispositions.find((candidate) => candidate.id === id.slice('disposition:'.length))
    data = disposition ? dispositionRecord(corpus, references, disposition, factions) : null
  } else if (id.startsWith('deployment:') && rules) {
    const deployment = rules.deployments.find((candidate) => candidate.id === id.slice('deployment:'.length))
    const objectiveSets = deployment ? deploymentObjectiveSets(rules.terrainLayouts, deployment.id) : []
    data = deployment && (objectiveSets.length ? { ...deployment, objectiveSets } : deployment)
  } else if (id.startsWith('terrain:') && rules) {
    data = rules.terrainLayouts.find((candidate) => candidate.id === id.slice('terrain:'.length))
  }
  return data ? { document, data } : null
}

/** A datasheet record by its id, or by an id it had before its page's slug gained or lost an id suffix. */
function datasheetRecord(corpus: ReferenceCorpus, id: string) {
  const [, catalogueId, slug = ''] = id.split(':')
  const pages = versionRecords(corpus, catalogueId ?? '').datasheets.flatMap((sheet) => {
    const route = datasheetRoute(sheet)
    return route.catalogueId === catalogueId ? [{ id: sheet.id, slug: route.slug, sheet }] : []
  })
  const page = datasheetPageBySlug(pages, slug)
  const document = page && corpus.byId.get(`datasheet:${catalogueId}:${page.slug}`)
  return document ? { document, data: datasheetWithSummaries(corpus.summaries, page.sheet) } : null
}

/** A primary mission with its card's summaries, as the matchup page shows them. */
const missionWithSummaries = <T extends { card: Parameters<typeof missionCardWithSummaries>[1] | null }>(
  finder: ReferenceCorpus['summaries'],
  mission: T,
): T => (mission.card ? { ...mission, card: missionCardWithSummaries(finder, mission.card) } : mission)

const cardSummary = (card: GameReferences['secondaries'][number]) => ({ id: card.key, name: card.name })
type GameReferences = ReturnType<typeof gameReferencesFor>

function missionSetups(corpus: ReferenceCorpus, rules: LoadedRules | null, matchups: GameReferencePack['missions'][number]['matchups']) {
  if (!rules) return []
  return matchups.flatMap(([you, opponent]) =>
    you && opponent ? [{ you, opponent, ...matchupSetup(corpus, rules, you.id, opponent.id) }] : [],
  )
}

function deploymentObjectiveSets(layouts: readonly TerrainLayout[], deploymentId: string) {
  return layouts.flatMap(({ id, matchupId, variant, deploymentId: deployment, objectives, objectiveSource }) =>
    deployment === deploymentId && objectives !== undefined
      ? [{ terrainId: id, terrainReferenceId: `terrain:${id}`, matchupId, variant, objectives, objectiveSource }]
      : [],
  )
}

/** The terrain layouts two force dispositions play on, and the deployments those layouts use. */
function matchupSetup(corpus: ReferenceCorpus, rules: LoadedRules, you: string, opponent: string, includeObjectives?: boolean) {
  const deployments = byId(rules.deployments)
  const matchupIds = terrainMatchupIds([you, opponent])
  const layouts = rules.terrainLayouts.filter((layout) => matchupIds.includes(layout.matchupId))
  const terrain = layouts.map((layout) => ({
    id: layout.id,
    name: layout.name,
    variant: layout.variant,
    deploymentId: layout.deploymentId,
    referenceId: `terrain:${layout.id}`,
    url: corpus.byId.get(`terrain:${layout.id}`)?.url ?? null,
    // Standalone mission records omit the option and keep the layout's existing representation.
    ...(includeObjectives === false
      ? {}
      : { objectives: includeObjectives ? (layout.objectives ?? null) : layout.objectives, objectiveSource: layout.objectiveSource }),
  }))
  const deploymentIds = new Set(terrain.flatMap((layout) => (layout.deploymentId ? [layout.deploymentId] : [])))
  return {
    terrain,
    deployments: [...deploymentIds].map((deploymentId) => ({
      id: deploymentId,
      name: deployments.get(deploymentId)?.name ?? deploymentId,
      referenceId: `deployment:${deploymentId}`,
      url: corpus.byId.get(`deployment:${deploymentId}`)?.url ?? null,
    })),
  }
}

function objectiveProvenance(
  corpus: ReferenceCorpus,
  { revisions, attribution }: Pick<ReferenceDocument, 'revisions' | 'attribution'>,
  terrain: ReturnType<typeof matchupSetup>['terrain'],
) {
  const objectiveLayout = terrain.find((layout) => layout.objectives)
  const source = objectiveLayout ? corpus.byId.get(objectiveLayout.referenceId) : undefined
  return {
    revisions: { ...revisions, ...source?.revisions },
    attribution: [...new Set([...attribution, ...(source?.attribution ?? [])])],
  }
}

const matchupUrl = (packId: string, you: string, opponent: string) => `/missions/${packId}/matchups/${you}/${opponent}`

/** A primary mission as it is cited on the page of the pairing that plays it. */
const missionCitation = (packId: string, you: string, opponent: string, mission: GameReferencePack['missions'][number]) => ({
  id: mission.id,
  name: mission.name,
  referenceId: `mission:${packId}:${mission.id}`,
  url: `${matchupUrl(packId, you, opponent)}#mission-${mission.id}`,
})

function dispositionRecord(
  corpus: ReferenceCorpus,
  references: GameReferences,
  disposition: GameReferences['dispositions'][number],
  factions: readonly DispositionFaction[],
) {
  return {
    ...disposition,
    packs: dispositionMatchups(references, disposition.id).map(({ pack, matchups }) => ({
      id: pack.id,
      name: pack.name,
      referenceId: `mission-pack:${pack.id}`,
      matchups: matchups.map(({ opponent, mission }) => ({
        opponent: { id: opponent.id, name: opponent.name },
        url: matchupUrl(pack.id, disposition.id, opponent.id),
        mission: missionCitation(pack.id, disposition.id, opponent.id, mission),
      })),
    })),
    detachments: detachmentsOffering(factions, disposition.id).flatMap((faction) =>
      faction.detachments.map((detachment) => {
        const referenceId = `detachment:${faction.slug}:${detachment.slug}`
        return {
          faction: faction.displayName,
          name: detachment.name,
          points: detachment.points,
          referenceId,
          url: corpus.byId.get(referenceId)?.url ?? `/factions/${faction.slug}/detachments/${detachment.slug}`,
        }
      }),
    ),
  }
}

type Named = { id: string; name: string }

// Agents write Take and Hold as Take & Hold or Take-Hold, so the joining words never decide a match.
const nameKey = (value: string) => joinKey(value.replaceAll(/&|\b(?:and|the)\b/gi, ' '))

/** The one candidate a value names by id, slug, or name, exactly or else as part of one; otherwise why none is chosen. */
function namedIn<T extends Named>(candidates: readonly T[], value: string, label: string): { found: T } | { error: string } {
  const key = nameKey(value)
  const keys = (candidate: T) => [nameKey(candidate.id), nameKey(candidate.name)]
  const exact = candidates.filter((candidate) => keys(candidate).includes(key))
  const matches = exact.length ? exact : candidates.filter((candidate) => key && keys(candidate).some((entry) => entry.includes(key)))
  if (matches.length === 1) return { found: matches[0]! }
  const options = (matches.length ? matches : candidates).map((candidate) => `${candidate.name} (${candidate.id})`).join(', ')
  return {
    error: matches.length
      ? `${value} could be more than one ${label}: ${options}.`
      : `No ${label} is named ${value}. Use one of: ${options || 'none'}.`,
  }
}

const currentPack = <T extends Named>(packs: readonly T[]): { found: T } | { error: string } =>
  packs[0] ? { found: packs[0] } : { error: 'No mission pack is available.' }

export type MissionMatchupQuery = { pack?: string; yourDisposition?: string; opponentDisposition?: string; includeObjectives?: boolean }

/** The disposition a value names, or which ones the caller can name when it left the value out. */
const dispositionIn = (dispositions: readonly Named[], value: string | undefined, field: string) =>
  value === undefined
    ? {
        error: `Name ${field}, the force disposition, as one of: ${dispositions.map((item) => `${item.name} (${item.id})`).join(', ') || 'none'}.`,
      }
    : namedIn(dispositions, value, 'force disposition')

/** Each side's primary mission for a pairing in a pack, and the terrain and deployments it is played on. */
export function missionMatchup(corpus: ReferenceCorpus, rules: LoadedRules, query: MissionMatchupQuery) {
  const references = gameReferencesFor(rules)
  // The first pack is the current one, which a question that names none means.
  const pack = query.pack ? namedIn(references.packs, query.pack, 'mission pack') : currentPack(references.packs)
  if ('error' in pack) return pack
  const you = dispositionIn(references.dispositions, query.yourDisposition, 'yourDisposition')
  const opponent = dispositionIn(references.dispositions, query.opponentDisposition, 'opponentDisposition')
  if ('error' in you || 'error' in opponent)
    return { error: [you, opponent].flatMap((named) => ('error' in named ? [named.error] : [])).join(' ') }
  const ids = [pack.found.id, you.found.id, opponent.found.id] as const
  const packDocument = corpus.byId.get(`mission-pack:${pack.found.id}`)
  const yours = matchupMission(pack.found, you.found.id, opponent.found.id)
  const theirs = matchupMission(pack.found, opponent.found.id, you.found.id)
  if (!yours || !theirs) return { error: `${pack.found.name} has no mission for ${you.found.name} vs ${opponent.found.name}.` }
  const side = (disposition: Named, mission: typeof yours) => {
    const { matchups: _, ...card } = mission
    return {
      disposition: {
        id: disposition.id,
        name: disposition.name,
        referenceId: `disposition:${disposition.id}`,
        url: `/force-dispositions/${disposition.id}`,
      },
      mission: { ...missionWithSummaries(corpus.summaries, card), ...missionCitation(...ids, mission) },
    }
  }
  const setup = matchupSetup(corpus, rules, you.found.id, opponent.found.id, query.includeObjectives === true)
  return {
    matchup: {
      pack: { id: pack.found.id, name: pack.found.name, referenceId: `mission-pack:${pack.found.id}`, url: `/missions/${pack.found.id}` },
      url: matchupUrl(...ids),
      you: side(you.found, yours),
      opponent: side(opponent.found, theirs),
      ...setup,
      ...objectiveProvenance(
        corpus,
        {
          revisions: packDocument?.revisions ?? publishedRevisions(corpus.catalogue.revisions),
          attribution: packDocument?.attribution ?? [],
        },
        setup.terrain,
      ),
    },
  }
}

type GameReferencePack = GameReferences['packs'][number]
