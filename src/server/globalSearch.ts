import {
  searchAll,
  type GlobalSearchIndex,
  type GlobalSearchResult,
  type IndexedDatasheet,
  type IndexedDetachment,
  type IndexedResult,
  type IndexedRule,
  type OwnSearchData,
} from '../core/referenceSearch'

export type { GlobalSearchIndex, GlobalSearchResult }
import type { RuleSummary } from '../contracts/rules'
import { type LoadedCatalogue } from '../shared/catalogueIndex'
import { alliedSource, listedAsIn, vsReferenceUnitsIn, vsUnitName } from '../shared/vsDataOffers'
import { vsReferenceSlugsIn } from './vsReferencePages'
import { vsDefinitionsOf } from '../shared/vsDataBuild'
import { vsOnlySearchFields } from '../shared/vsOnlySheet'
import { vsUnitWargear } from '../core/vsDataRoster'
import { factionsFor } from '../shared/factionReferences'
import { detachmentReference } from '../shared/detachmentReference'
import { gameReferencesFor } from '../shared/gameReferences'
import { summaryPlainText } from '../shared/ruleSummaries'
import { ruleSummaryFinder, type RuleSummaryFinder } from './referenceSummaries'
import type { VsDataSummaries } from './vsDataSummaries'
import { factionReferenceHref } from '../core/factionReferenceRoute'
import { uniqueBy } from '../core/collections'
import type { CoreAbility, Definition } from '../core/vsDataConstruction'
import type { LoadedRules } from '../shared/rules'

/**
 * Moves whenever what the index reads or how it ranks changes, so a cached search answer (`referenceSearchResponse`'s
 * ETag) is not served past a release that would answer it otherwise.
 */
export const GLOBAL_SEARCH_INDEX_VERSION = 'one-row-per-unit-1'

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

/** What a summary says, as searched text; a rule with no summary says nothing, whatever its source prints. */
const effectOf = (summary: RuleSummary | null) => (summary ? summaryPlainText(summary) : null)

/**
 * The name a datasheet prints a core ability VS Data types for its unit (`coreAbilities`) under where it prints it among
 * its own abilities rather than as a core rule's chip, as Leader; null for one it prints as a chip.
 */
function ownCoreAbilityName(typed: CoreAbility) {
  switch (typed.ability) {
    case 'leader':
      return 'Leader'
    case 'support':
      return 'Support'
    case 'damaged':
      return `Damaged: 1-${typed.wounds} Wounds Remaining`
    default:
      return null
  }
}

type Faction = ReturnType<typeof factionsFor>['factions'][number]

/** A datasheet's search result: its page in `faction`'s reference, by the slug that page is found by. */
const datasheetResult = (faction: Faction, entryId: string, name: string, slug: string): GlobalSearchResult => ({
  id: `datasheet:${faction.id}:${entryId}`,
  group: 'Datasheets',
  label: name,
  detail: faction.displayName,
  href: factionReferenceHref(faction, `/datasheets/${slug}`),
  faction: { slug: faction.slug, displayName: faction.displayName, icon: faction.icon, edition: faction.edition },
})

/**
 * A book's reference datasheets read from VS Data alone, for a catalogue that holds no BSData books: each unit whose page
 * the book prints (`vsReferenceUnitsIn`), linked at that page's address (`vsReferenceSlugsIn`), as the compiled catalogue
 * routes them, once for a unit it prints under several entry IDs (`listedAsIn`). Each is found by its VS Data name, keywords, abilities, weapons and wargear
 * (`vsOnlySearchFields`), and by what each ability its records link does, by its VS Data summary.
 */
function vsDatasheets(
  loaded: LoadedCatalogue,
  finder: RuleSummaryFinder,
  coreSummaries: Readonly<Record<string, RuleSummary>>,
  faction: Faction,
): IndexedDatasheet[] {
  const slugs = vsReferenceSlugsIn(loaded, faction.id)
  const listedAs = listedAsIn(loaded, faction.id)
  return vsReferenceUnitsIn(loaded, faction.id).flatMap(({ entryId, unit }) => {
    if (listedAs.has(entryId)) return []
    const found = vsOnlySearchFields(loaded, faction.id, entryId)
    if (!found) return []
    const effects = vsAbilityEffects(loaded, finder, coreSummaries, faction.id, unit)
    const name = vsUnitName(unit)
    const names = loaded.vsRoster?.abilities?.names ?? {}
    const shared = vsSharedRules(loaded, unit).flatMap((id) => names[id] ?? [])
    const fields = { ...found, abilities: [...new Set([...found.abilities, ...shared])] }
    return [
      {
        targetId: unit.id,
        allied: Boolean(alliedSource(loaded, faction.id, entryId)),
        name,
        fields: effects.length ? { ...fields, abilityDescriptions: effects } : fields,
        result: datasheetResult(faction, entryId, name, slugs.get(entryId)!),
      },
    ]
  })
}

/**
 * The shared rules and army rules a VS Data unit's datasheet prints among its faction abilities (`vsOnlySheet`), as
 * Strategic Commander or Combat Doctrines, which `vsOnlySearchFields` leaves out. Search reads them by name only, never
 * by effect: what an army rule does would match every unit of its army.
 */
const vsSharedRules = (loaded: LoadedCatalogue, unit: Definition<'unit'>) => [
  ...new Set([...(loaded.vsRoster?.abilities?.unitRules?.[unit.id] ?? []), ...(unit.data.armyRules ?? [])]),
]

/**
 * What each ability of a VS Data unit does: the abilities its records link, its
 * own and those the wargear it can take brings (`vsOnlySearchFields`), each by its VS Data id's summary and English name, and the summary of each core ability VS Data types for it that a datasheet prints as its own, as Leader.
 */
function vsAbilityEffects(
  loaded: LoadedCatalogue,
  finder: RuleSummaryFinder,
  coreSummaries: Readonly<Record<string, RuleSummary>>,
  catalogueId: string,
  unit: Definition<'unit'>,
) {
  const definitions = vsDefinitionsOf(loaded)
  const names = loaded.vsRoster?.abilities?.names ?? {}
  const wargear = definitions ? [...vsUnitWargear(definitions, unit.id)].flatMap((id) => definitions.get('wargear', id) ?? []) : []
  const linked = [...(unit.data.abilities ?? []), ...wargear.flatMap((piece) => piece.data.rules ?? [])].flatMap((id) => {
    const name = names[id]
    const description = name && effectOf(finder.byId(catalogueId, id, { followRetired: true }))
    return name && description ? [{ name, description }] : []
  })
  const core = (unit.data.coreAbilities ?? []).flatMap((typed) => {
    const name = ownCoreAbilityName(typed)
    const description = name && effectOf(coreSummaries[`core-ability:${typed.ability}`] ?? null)
    return name && description ? [{ name, description }] : []
  })
  return uniqueBy([...linked, ...core], ({ name }) => name.toLowerCase())
}

function globalSearchIndexFor(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  summaries: VsDataSummaries | null,
  catalogueIds?: ReadonlySet<string>,
): GlobalSearchIndex {
  const cached = globalSearchIndexes.get(loaded)
  if (!catalogueIds && cached?.rules === rules && cached.summaries === summaries) return cached.index

  // Search reads what a rule does from the VS Data summary its id keys, never from a source's words.
  const finder = ruleSummaryFinder(summaries)
  const coreSummaries = summaries?.abilities() ?? {}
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
      // The rows its page lists (`detachmentReference`), so search finds no row the page it links to does not show.
      const detail = rules ? detachmentReference(loaded, rules, faction.id, detachment.slug) : null
      // A row's summary by the VS Data id its Detachment's record lists it under; never by its words or name.
      const card = (part: { vsDataId?: string }) => effectOf(part.vsDataId ? finder.byId(faction.id, part.vsDataId) : null)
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
    datasheets.push(...vsDatasheets(loaded, finder, coreSummaries, faction))
  }
  const index = { factions, detachments, datasheets, missions: indexedMissions(rules), rules: indexedRules(rules, finder) }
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
  rules: index.rules.map(({ summary: _summary, ...rule }) => rule),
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
      rules: indexedRules(sources.rules, ruleSummaryFinder(sources.summaries ?? null)),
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

  for (const pack of references.detachmentPacks) {
    results.push({
      search: pack.name.toLowerCase(),
      result: { id: `pack:${pack.id}`, group: 'Missions', label: pack.name, detail: 'Mission pack', href: `/missions/${pack.id}` },
    })
    for (const primary of pack.primaries) {
      results.push({
        search: primary.name.toLowerCase(),
        result: {
          id: `mission:${pack.id}:${primary.key}`,
          group: 'Missions',
          label: primary.name,
          detail: [pack.name, primary.detachment.name ?? primary.faction?.name].filter(Boolean).join(' · '),
          href: `/missions/${pack.id}#primary-${primary.key}`,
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
 * Any rule in any of the documents, by its name or by the number it is printed under, and by what its summary says.
 *
 * The number is searched as well as the name because that is how one rule quotes
 * another, so a player reading `(10.05)` on a card can type it straight in.
 */
function indexedRules(rules: LoadedRules | null, finder: RuleSummaryFinder): IndexedRule[] {
  if (!rules) return []
  // The documents themselves, not `ruleIndexOf`'s outline of them, which leaves out the VS Data id a summary is keyed by.
  return rules.ruleDocuments.flatMap((document) =>
    document.sections.flatMap((section) =>
      section.entries.map((entry) => ({
        search: `${entry.code ?? ''} ${entry.title}`.toLowerCase(),
        summary: effectOf(finder.coreRule(entry.id)),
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
