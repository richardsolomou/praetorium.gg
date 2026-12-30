import {
  datasheetResultId,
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
import { nonMatchedPlayKindIn } from '../shared/catalogueUnit'
import type { NonMatchedPlayKind } from '../core/name'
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
  summaries?: VsDataSummaries | null
  /** Null when the request carries no session. */
  own: () => Promise<OwnSearchData | null>
}

const globalSearchIndexes = new WeakMap<
  LoadedCatalogue,
  { rules: LoadedRules | null; summaries: VsDataSummaries | null; index: GlobalSearchIndex }
>()

const effectOf = (summary: RuleSummary | null) => (summary ? summaryPlainText(summary) : null)

/**
 * Null for a core ability printed as a core rule's chip rather than among the datasheet's own abilities, as Leader is.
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

const datasheetResult = (
  faction: Faction,
  entryId: string,
  name: string,
  slug: string,
  nonMatchedPlay: NonMatchedPlayKind | null,
): GlobalSearchResult => ({
  id: datasheetResultId(faction.id, entryId),
  group: 'Datasheets',
  label: name,
  detail: faction.displayName,
  href: factionReferenceHref(faction, `/datasheets/${slug}`),
  faction: { slug: faction.slug, displayName: faction.displayName, icon: faction.icon, edition: faction.edition },
  ...(nonMatchedPlay ? { nonMatchedPlay } : {}),
})

/**
 * For a catalogue that holds no BSData books: each unit whose page the book prints, linked at the address the compiled
 * catalogue routes it to, once however many entry IDs print it (`listedAsIn`).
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
        result: datasheetResult(faction, entryId, name, slugs.get(entryId)!, nonMatchedPlayKindIn(loaded, faction.id, entryId)),
      },
    ]
  })
}

/**
 * Shared and army rules such as Combat Doctrines, which `vsOnlySearchFields` leaves out, are searched by name only,
 * since what an army rule does would match every unit of its army.
 */
const vsSharedRules = (loaded: LoadedCatalogue, unit: Definition<'unit'>) => [
  ...new Set([...(loaded.vsRoster?.abilities?.unitRules?.[unit.id] ?? []), ...(unit.data.armyRules ?? [])]),
]

/**
 * By VS Data id: its own abilities, those its wargear brings, and each typed core ability a datasheet prints as its
 * own, as Leader.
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
      // By VS Data id, never by its words or name.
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

export function compiledGlobalSearchIndex(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  summaries: VsDataSummaries | null = null,
  catalogueIds?: ReadonlySet<string>,
) {
  return globalSearchIndexFor(loaded, rules, summaries, catalogueIds)
}

/** Without what abilities and cards say, which only the server searches, since a device downloads this. */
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
 * Searched by number too, because one rule quotes another by it, so a player can type a card's `(10.05)` straight in.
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
