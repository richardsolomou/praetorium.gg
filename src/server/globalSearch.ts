import {
  searchAll,
  type GlobalSearchIndex,
  type GlobalSearchResult,
  type IndexedDatasheet,
  type IndexedDetachment,
  type IndexedResult,
  type OwnSearchData,
} from '../core/referenceSearch'

export type { GlobalSearchIndex, GlobalSearchResult }
import { nameOf, targetOf } from '../core/catalogue'
import type { RuleSummary } from '../contracts/rules'
import { datasheetIn, datasheetSearchFieldsIn } from '../shared/catalogue'
import { datasheetSlug, datasheetsOf, isReferenceDatasheet, type LoadedCatalogue } from '../shared/catalogueIndex'
import { isOfferedDatasheetIn } from '../shared/catalogueUnit'
import { describeDatasheetAbilities } from '../shared/datasheetDescriptions'
import { alliedSource } from '../shared/vsDataOffers'
import { factionsFor } from '../shared/factionReferences'
import { detachmentReference } from '../shared/detachmentReference'
import { gameReferencesFor } from '../shared/gameReferences'
import { summaryPlainText } from '../shared/ruleSummaries'
import { datasheetOwner, detachmentOwner, ruleSummaryFinder, type RuleSummaryFinder, type SummaryOwner } from './referenceSummaries'
import { ruleIndexOf } from './rulesCore'
import type { VsDataSummaries } from './vsDataSummaries'
import { factionReferenceHref } from '../core/factionReferenceRoute'
import { catalogueEditionId } from '../core/catalogueEdition'
import type { LoadedRules } from '../shared/rules'

/**
 * Moves whenever what the index reads or how it ranks changes, so a cached search answer (`referenceSearchResponse`'s
 * ETag) is not served past a release that would answer it otherwise.
 */
export const GLOBAL_SEARCH_INDEX_VERSION = 'vs-data-summaries-1'

type Sources = {
  catalogue: LoadedCatalogue | null
  catalogueIndex?: GlobalSearchIndex
  rules: LoadedRules | null
  /** The VS Data summaries what abilities and cards do is searched by, where `catalogue` is indexed here. */
  summaries?: VsDataSummaries | null
  /** The signed-in player's own data, or nothing when the request carries no session. */
  own: () => Promise<OwnSearchData | null>
}

const globalSearchIndexes = new WeakMap<
  LoadedCatalogue,
  { rules: LoadedRules | null; summaries: VsDataSummaries | null; index: GlobalSearchIndex }
>()

/** The kinds of datasheet ability whose effect is searched; a faction's or a core rule's says nothing of one unit. */
const EFFECT_KINDS = new Set(['datasheet', 'wargear', 'upgrade'])

/** What a summary says, as searched text; a rule with no summary says nothing, whatever its source prints. */
const effectOf = (summary: RuleSummary | null) => (summary ? summaryPlainText(summary) : null)

/**
 * The summary of an ability VS Data keys by `id`, in the rules version of `catalogueId` and then the current one: an
 * active record's, else, for a retired id no active record holds, the one record replacing it (`summariesByKey`), as a
 * datasheet's reference page reads it.
 */
function keyedAbilitySummary(summaries: VsDataSummaries | null, catalogueId: string, id: string) {
  if (!summaries) return null
  const edition = catalogueEditionId(catalogueId)
  const key = `ability:${id}`
  const inVersion = (version: string | null) =>
    summaries.unitsIn(version).abilities[id] ?? summaries.summariesByKey(version, [key])[key] ?? null
  return inVersion(edition) ?? (edition === null ? null : inVersion(null))
}

/**
 * What a datasheet ability does, by the VS Data summary its reference page shows (`datasheetSummaries`): the record its
 * VS Data id names or the one replacing it, else the one its BSData id or printed token joins for its book
 * (`unitsInBook`). A rule no summary is found for says nothing, whatever its source prints.
 */
export function datasheetAbilityEffect(
  summaries: VsDataSummaries | null,
  finder: RuleSummaryFinder,
  owner: SummaryOwner,
  ability: { id?: string; name: string; description?: string | null; vsDataId?: string },
) {
  return effectOf(
    (ability.vsDataId ? keyedAbilitySummary(summaries, owner.catalogueId, ability.vsDataId) : null) ??
      (ability.description ? finder.rule(ability.description, { name: ability.name, id: ability.id, owner }) : null),
  )
}

/** What each ability of a datasheet does, as `datasheetAbilityEffect` reads it. */
function abilityEffects(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  summaries: VsDataSummaries | null,
  finder: RuleSummaryFinder,
  catalogueId: string,
  entryId: string,
) {
  const sheet = describeDatasheetAbilities(loaded, catalogueId, datasheetIn(loaded, catalogueId, entryId), rules, { reference: true })
  if (!sheet) return []
  const owner = datasheetOwner({ catalogueId, id: sheet.id })
  return sheet.abilities.flatMap((ability) => {
    if (!EFFECT_KINDS.has(ability.kind)) return []
    const description = datasheetAbilityEffect(summaries, finder, owner, ability)
    return description ? [{ name: ability.name, description }] : []
  })
}

function globalSearchIndexFor(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  summaries: VsDataSummaries | null,
  catalogueIds?: ReadonlySet<string>,
): GlobalSearchIndex {
  const cached = globalSearchIndexes.get(loaded)
  if (!catalogueIds && cached?.rules === rules && cached.summaries === summaries) return cached.index

  // Search reads what a rule does from its VS Data summary, found as its page finds it, never from a source's words.
  const finder = ruleSummaryFinder(summaries)
  const factions: IndexedResult[] = []
  const detachments: IndexedDetachment[] = []
  const datasheets: IndexedDatasheet[] = []
  for (const faction of factionsFor(loaded, rules, catalogueIds).factions) {
    factions.push({
      search: `${faction.displayName} ${faction.name}`.toLowerCase(),
      result: {
        id: `faction:${faction.id}`,
        group: 'Factions',
        label: faction.displayName,
        detail: 'Faction reference',
        href: factionReferenceHref(faction),
      },
    })
    for (const detachment of faction.detachments) {
      if (!faction.referenceDetachmentIds.includes(detachment.id)) continue
      // The cards its page lists (`detachmentDetail`), so search finds no card the page it links to does not show.
      const detail = rules ? detachmentReference(loaded, rules, faction.id, detachment.slug) : null
      const owner = detachmentOwner({ catalogueId: faction.id, factionSlug: faction.slug, slug: detachment.slug })
      // A card's summary as its page shows it (`detachmentSummaries`): by its VS Data id, else by the rule its text prints.
      const card = (part: { name: string; description: string | null; vsDataId?: string; bsdataId?: string }) =>
        effectOf(
          part.vsDataId
            ? finder.byId(faction.id, part.vsDataId)
            : part.description
              ? finder.rule(part.description, { name: part.name, id: part.bsdataId, owner })
              : null,
        )
      detachments.push({
        search: detachment.name.toLowerCase(),
        cards: [
          ...(detail?.rules ?? []).map((rule) => ({ kind: 'detachment rule' as const, name: rule.name, description: card(rule) })),
          ...(detail?.enhancements ?? []).map((enhancement) => ({
            kind: 'enhancement' as const,
            name: enhancement.name,
            description: card(enhancement),
          })),
          ...(detail?.upgrades ?? []).map((upgrade) => ({ kind: 'upgrade' as const, name: upgrade.name, description: card(upgrade) })),
          ...(detail?.stratagems ?? []).map((stratagem) => ({
            kind: 'stratagem' as const,
            name: stratagem.name,
            description: effectOf(finder.byId(faction.id, stratagem.id)),
          })),
        ],
        result: {
          id: `detachment:${faction.id}:${detachment.id}`,
          group: 'Detachments',
          label: detachment.name,
          detail: faction.displayName,
          href: factionReferenceHref(faction, `/detachments/${detachment.slug}`),
          faction: { slug: faction.slug, displayName: faction.displayName, icon: faction.icon, edition: faction.edition },
        },
      })
    }
    for (const entryId of datasheetsOf(loaded.index, faction.id)) {
      const entry = loaded.index.definitions.get(entryId)
      if (!entry || !isOfferedDatasheetIn(loaded, faction.id, entryId, entry, true) || !isReferenceDatasheet(loaded, faction.id, entryId))
        continue
      const found = datasheetSearchFieldsIn(loaded, faction.id, entryId)
      if (!found) continue
      const effects = abilityEffects(loaded, rules, summaries, finder, faction.id, entryId)
      const fields = effects.length ? { ...found, abilityDescriptions: effects } : found
      const name = nameOf(entry, loaded.index.definitions)
      datasheets.push({
        targetId: targetOf(entry, loaded.index.definitions).id,
        allied: Boolean(alliedSource(loaded, faction.id, entryId)),
        name,
        fields,
        result: {
          id: `datasheet:${faction.id}:${entryId}`,
          group: 'Datasheets',
          label: name,
          detail: faction.displayName,
          href: factionReferenceHref(faction, `/datasheets/${datasheetSlug(loaded, faction.id, entryId)}`),
          faction: { slug: faction.slug, displayName: faction.displayName, icon: faction.icon, edition: faction.edition },
        },
      })
    }
  }
  const index = { factions, detachments, datasheets, missions: indexedMissions(rules), rules: indexedRules(rules) }
  if (!catalogueIds) globalSearchIndexes.set(loaded, { rules, summaries, index })
  return index
}

/** Every faction, detachment and datasheet of `loaded` (those of `catalogueIds` where given), with what their rules do by `summaries`. */
export function compiledGlobalSearchIndex(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  summaries: VsDataSummaries | null = null,
  catalogueIds?: ReadonlySet<string>,
) {
  return globalSearchIndexFor(loaded, rules, summaries, catalogueIds)
}

/** The index without what abilities and cards say, which only the server searches: what a device downloads. */
export const publishedSearchIndex = (index: GlobalSearchIndex): GlobalSearchIndex => ({
  ...index,
  datasheets: index.datasheets.map((datasheet) => {
    const { abilityDescriptions, ...fields } = datasheet.fields
    return abilityDescriptions ? { ...datasheet, fields } : datasheet
  }),
  detachments: index.detachments.map((detachment) => ({
    ...detachment,
    cards: detachment.cards?.map((card) => ({ ...card, description: null })),
  })),
})

export async function searchEverything(query: string, sources: Sources): Promise<GlobalSearchResult[]> {
  const index =
    sources.catalogueIndex ?? (sources.catalogue ? globalSearchIndexFor(sources.catalogue, sources.rules, sources.summaries ?? null) : null)
  return searchAll(
    query,
    index ?? {
      factions: [],
      datasheets: [],
      detachments: [],
      missions: indexedMissions(sources.rules),
      rules: indexedRules(sources.rules),
    },
    await sources.own(),
  )
}

function indexedMissions(rules: LoadedRules | null): IndexedResult[] {
  if (!rules) return []
  const references = gameReferencesFor(rules)
  const results: IndexedResult[] = []

  for (const disposition of references.dispositions) {
    results.push({
      search: disposition.name.toLowerCase(),
      result: {
        id: `disposition:${disposition.id}`,
        group: 'Missions',
        label: disposition.name,
        detail: 'Force disposition',
        href: `/force-dispositions/${disposition.id}`,
      },
    })
  }
  for (const pack of references.packs) {
    results.push({
      search: pack.name.toLowerCase(),
      result: {
        id: `pack:${pack.id}`,
        group: 'Missions',
        label: pack.name,
        detail: 'Mission pack',
        href: `/missions/${pack.id}`,
      },
    })
    for (const mission of pack.missions) {
      results.push({
        search: mission.name.toLowerCase(),
        result: {
          id: `mission:${pack.id}:${mission.id}`,
          group: 'Missions',
          label: mission.name,
          detail: pack.name,
          href: `/missions/${pack.id}`,
        },
      })
    }
  }

  // Secondaries are shared across packs, so they are linked through the first one.
  const firstPack = references.packs[0]
  if (!firstPack) return results
  for (const mission of references.secondaries) {
    results.push({
      search: mission.name.toLowerCase(),
      result: {
        id: `secondary:${mission.key}`,
        group: 'Missions',
        label: mission.name,
        detail: 'Secondary mission',
        href: `/missions/${firstPack.id}`,
      },
    })
  }
  return results
}

/**
 * Any rule in any of the documents, by its name or by the number it is printed under.
 *
 * The number is searched as well as the name because that is how one rule quotes
 * another, so a player reading `(10.05)` on a card can type it straight in.
 */
function indexedRules(rules: LoadedRules | null): IndexedResult[] {
  if (!rules) return []
  return ruleIndexOf(rules.ruleDocuments).documents.flatMap((document) =>
    document.sections.flatMap((section) =>
      section.entries.map((entry) => ({
        search: `${entry.code ?? ''} ${entry.title}`.toLowerCase(),
        result: {
          id: `rule:${document.slug}:${entry.anchor}`,
          group: 'Rules' as const,
          label: entry.title,
          detail: [entry.code, document.title].filter(Boolean).join(' · '),
          href: `/rules/${document.slug}/${section.slug}#${entry.anchor}`,
        },
      })),
    ),
  )
}
