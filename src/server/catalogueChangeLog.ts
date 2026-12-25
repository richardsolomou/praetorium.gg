import type { CatalogueChange } from '../core/catalogueChanges'
import { editionFamilyId } from '../core/catalogueEdition'
import { type CatalogueHistoryEntry, updateSummary } from '../core/catalogueHistory'
import type { ServingCatalogue } from './referenceLookups'
import type { IndexedUpdate, ReferenceLink } from '../contracts/catalogueChanges'
import { historyAnchor } from './catalogueHistory'
import { groupBy, remember } from '../core/collections'

type Routes = {
  factions: Map<string, string>
  datasheets: Map<string, ReferenceLink>
  detachments: Map<string, ReferenceLink>
}

const key = (catalogueId: string, id: string) => `${catalogueId}\0${id}`
const routesCache = new WeakMap<ServingCatalogue, Routes>()

function routesOf(canonical: ServingCatalogue): Routes {
  return remember(routesCache, canonical, () => {
    const routes: Routes = { factions: new Map(), datasheets: new Map(), detachments: new Map() }
    for (const sheet of canonical.datasheets) {
      if (!sheet.referenceRoute) continue
      routes.factions.set(sheet.catalogueId, sheet.referenceRoute.catalogueId)
      routes.datasheets.set(key(sheet.catalogueId, sheet.id), {
        kind: 'datasheet',
        faction: sheet.referenceRoute.catalogueId,
        slug: sheet.referenceRoute.slug,
      })
    }
    for (const detachment of canonical.detachments) {
      routes.factions.set(detachment.catalogueId, detachment.factionSlug)
      routes.detachments.set(key(detachment.catalogueId, detachment.id), {
        kind: 'detachment',
        faction: detachment.factionSlug,
        slug: detachment.slug,
      })
    }
    return routes
  })
}

function linkOf(routes: Routes, catalogueId: string, change: CatalogueChange): ReferenceLink | null {
  switch (change.kind) {
    case 'datasheet-points':
    case 'datasheet-added':
      return routes.datasheets.get(key(catalogueId, change.id)) ?? null
    case 'detachment-points':
    case 'detachment-added':
      return routes.detachments.get(key(catalogueId, change.id)) ?? null
    case 'enhancement-points':
    case 'enhancement-added':
    case 'enhancement-removed':
      return routes.detachments.get(key(catalogueId, change.detachmentId)) ?? null
    default:
      return null
  }
}

/**
 * Linked against the data the instance holds today, so a link always leads somewhere, and something since removed or
 * renamed is shown without one.
 */
export function indexedUpdate(entry: CatalogueHistoryEntry, canonical: ServingCatalogue | null): IndexedUpdate {
  const routes = canonical ? routesOf(canonical) : null
  const { groups, total, open } = updateSummary(entry.changes)
  return {
    anchor: historyAnchor(entry),
    recordedAt: entry.recordedAt,
    total,
    open,
    omitted: entry.changes.omitted,
    groups: groups.map(({ factions, changes }) => ({
      factions: factions.map((faction) => ({ ...faction, slug: routes?.factions.get(faction.catalogueId) ?? null })),
      changes: changes.map((change) => ({
        ...change,
        link: routes ? (factions.map(({ catalogueId }) => linkOf(routes, catalogueId, change)).find(Boolean) ?? null) : null,
      })),
    })),
  }
}

const listedHistoryCache = new WeakMap<readonly CatalogueHistoryEntry[], CatalogueHistoryEntry[]>()

const isAddition = (change: CatalogueChange) => change.kind.endsWith('-added')

/**
 * A version's first row lists everything it holds as added and the default version repeats its army's row, so neither
 * is listed.
 */
export function listedHistory(history: readonly CatalogueHistoryEntry[]): CatalogueHistoryEntry[] {
  return remember(listedHistoryCache, history, () => {
    const recorded = new Set<string>()
    const listed = history.flatMap((entry) => {
      const plain = new Map(
        entry.changes.factions
          .filter(({ catalogueId }) => !catalogueId.includes('~'))
          .map((f) => [f.catalogueId, JSON.stringify(f.changes)]),
      )
      const factions = entry.changes.factions.filter(({ catalogueId, changes }) => {
        if (!catalogueId.includes('~')) return true
        const introduced = !recorded.has(catalogueId) && changes.every(isAddition)
        recorded.add(catalogueId)
        return !introduced && plain.get(editionFamilyId(catalogueId)) !== JSON.stringify(changes)
      })
      if (factions.length === entry.changes.factions.length) return [entry]
      return factions.length ? [{ ...entry, changes: { ...entry.changes, factions } }] : []
    })
    return listed
  })
}

/** A change set is cut after the last faction it kept, so only that faction carries the count of what went unlisted. */
export function factionHistory(history: readonly CatalogueHistoryEntry[], canonical: ServingCatalogue, slug: string) {
  const slugs = routesOf(canonical).factions
  return history.flatMap((entry): CatalogueHistoryEntry[] => {
    const factions = entry.changes.factions.filter((faction) => slugs.get(faction.catalogueId) === slug)
    if (!factions.length) return []
    const cut = factions.includes(entry.changes.factions.at(-1)!)
    return [{ ...entry, changes: { factions, omitted: cut ? entry.changes.omitted : 0 } }]
  })
}

export const referencePath = (link: ReferenceLink) => `/factions/${link.faction}/${link.kind}s/${link.slug}`

/** How many of its own changes a reference page lists before pointing at its faction's updates. */
const REFERENCE_CHANGES = 10

type ReferenceChange = { recordedAt: number; change: CatalogueChange }
const referenceHistoriesCache = new WeakMap<readonly CatalogueHistoryEntry[], WeakMap<ServingCatalogue, Map<string, ReferenceChange[]>>>()

function referenceHistories(history: readonly CatalogueHistoryEntry[], canonical: ServingCatalogue) {
  return remember(
    remember(referenceHistoriesCache, history, () => new WeakMap()),
    canonical,
    () => {
      const routes = routesOf(canonical)
      const linked: [string, ReferenceChange][] = []
      for (const entry of history)
        for (const faction of entry.changes.factions)
          for (const change of faction.changes) {
            const link = linkOf(routes, faction.catalogueId, change)
            if (link) linked.push([referencePath(link), { recordedAt: entry.recordedAt, change }])
          }
      const histories = new Map<string, ReferenceChange[]>()
      for (const [path, changes] of groupBy(linked, ([pagePath]) => pagePath))
        histories.set(
          path,
          changes.map(([, change]) => change).toSorted((left, right) => right.recordedAt - left.recordedAt),
        )
      return histories
    },
  )
}

export function referenceHistory(history: readonly CatalogueHistoryEntry[], canonical: ServingCatalogue, path: string) {
  return referenceHistories(history, canonical).get(path) ?? []
}

export function recentReferenceChanges(history: readonly CatalogueHistoryEntry[], canonical: ServingCatalogue | null, link: ReferenceLink) {
  return canonical ? referenceHistory(history, canonical, referencePath(link)).slice(0, REFERENCE_CHANGES) : []
}

export function referencesLastUpdated(history: readonly CatalogueHistoryEntry[], canonical: ServingCatalogue) {
  const routes = routesOf(canonical)
  const updated = new Map<string, number>()
  for (const entry of history) {
    for (const faction of entry.changes.factions) {
      for (const change of faction.changes) {
        const link = linkOf(routes, faction.catalogueId, change)
        const path = link && referencePath(link)
        if (path && entry.recordedAt > (updated.get(path) ?? -1)) updated.set(path, entry.recordedAt)
      }
    }
  }
  return updated
}

export function factionsLastUpdated(history: readonly CatalogueHistoryEntry[], canonical: ServingCatalogue) {
  const slugs = routesOf(canonical).factions
  const updated = new Map<string, number>()
  for (const entry of history) {
    for (const faction of entry.changes.factions) {
      const slug = slugs.get(faction.catalogueId)
      if (slug && entry.recordedAt > (updated.get(slug) ?? -1)) updated.set(slug, entry.recordedAt)
    }
  }
  return updated
}
