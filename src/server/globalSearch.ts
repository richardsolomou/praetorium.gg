import {
  searchAll,
  type GlobalSearchIndex,
  type GlobalSearchResult,
  type IndexedDatasheet,
  type IndexedDetachment,
  type IndexedResult,
  type OwnSearchData,
} from '../core/referenceSearch'
import { withoutText } from '../core/sourceText'

export type { GlobalSearchIndex, GlobalSearchResult }
import { nameOf, targetOf } from '../core/catalogue'
import { datasheetSearchFieldsIn } from '../shared/catalogue'
import { datasheetSlug, datasheetsOf, isReferenceDatasheet, type LoadedCatalogue } from '../shared/catalogueIndex'
import { isOfferedDatasheetIn } from '../shared/catalogueUnit'
import { alliedSource } from '../shared/vsDataOffers'
import { factionsFor } from '../shared/factionReferences'
import { detachmentReference } from '../shared/detachmentReference'
import { gameReferencesFor } from '../shared/gameReferences'
import { ruleIndexOf } from './rulesCore'
import { factionReferenceHref } from '../core/factionReferenceRoute'
import type { LoadedRules } from '../shared/rules'

type Sources = {
  catalogue: LoadedCatalogue | null
  catalogueIndex?: GlobalSearchIndex
  rules: LoadedRules | null
  /** The signed-in player's own data, or nothing when the request carries no session. */
  own: () => Promise<OwnSearchData | null>
}

const globalSearchIndexes = new WeakMap<LoadedCatalogue, { rules: LoadedRules | null; index: GlobalSearchIndex }>()

function globalSearchIndexFor(loaded: LoadedCatalogue, rules: LoadedRules | null, catalogueIds?: ReadonlySet<string>): GlobalSearchIndex {
  const cached = globalSearchIndexes.get(loaded)
  if (!catalogueIds && cached?.rules === rules) return cached.index

  // Search reads what a text says where the catalogue holds its words; a card's token says nothing to search.
  const words = loaded.definitions?.words ?? ((text: string) => text)
  const searchable = <T extends string | null>(text: T) => (text === null ? text : withoutText(words(text))) as T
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
      const detail = rules ? detachmentReference(loaded, rules, faction.id, detachment.slug) : null
      detachments.push({
        search: detachment.name.toLowerCase(),
        cards: [
          ...(detail?.rules ?? []).map((card) => ({
            kind: 'detachment rule' as const,
            name: card.name,
            description: searchable(card.description),
          })),
          ...(detail?.enhancements ?? []).map((card) => ({
            kind: 'enhancement' as const,
            name: card.name,
            description: searchable(card.description),
          })),
          ...(detail?.upgrades ?? []).map((card) => ({
            kind: 'upgrade' as const,
            name: card.name,
            description: searchable(card.description),
          })),
          ...(detail?.stratagems ?? []).map((card) => ({
            kind: 'stratagem' as const,
            name: card.name,
            description: searchable(card.description),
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
      const fields = datasheetSearchFieldsIn(loaded, faction.id, entryId, true)
      if (!fields) continue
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
  if (!catalogueIds) globalSearchIndexes.set(loaded, { rules, index })
  return index
}

export function compiledGlobalSearchIndex(loaded: LoadedCatalogue, rules: LoadedRules | null, catalogueIds?: ReadonlySet<string>) {
  return globalSearchIndexFor(loaded, rules, catalogueIds)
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
  const index = sources.catalogueIndex ?? (sources.catalogue ? globalSearchIndexFor(sources.catalogue, sources.rules) : null)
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
