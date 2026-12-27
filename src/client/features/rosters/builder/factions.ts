import { byShelfOrder, catalogueLeafName, factionShelfName } from '../../../../shared/factionNames'
import { groupBy } from '../../../../core/collections'
import { routeSlug } from '../../../../core/slug'
import type { FactionPresentation } from '../../../components/FactionMark'
/** The last segment of a lineage such as "Imperium - Adeptus Astartes - Dark Angels", since a dozen books begin alike. */
export const shortName = (name: string) => catalogueLeafName(name) ?? name

type FactionShelf<T> = { heading: string; factions: T[] }

/** The books under the same headings as the Factions page, A to Z. */
export function shelve<T extends { name: string }>(factions: readonly T[]): FactionShelf<T>[] {
  return [...groupBy(factions, (faction) => factionShelfName(faction.name))]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([heading, shelf]) => ({
      heading,
      factions: shelf.toSorted((left, right) => byShelfOrder(heading)(shortName(left.name), shortName(right.name))),
    }))
}

type SelectableFaction = {
  id: string
  name: string
  slug?: string
  displayName?: string
  icon?: string | null
  edition?: FactionPresentation['edition']
}

export function factionSelectGroups<T extends SelectableFaction>(factions: readonly T[], favourites: ReadonlySet<string>) {
  const option = (entry: T) => ({
    label: shortName(entry.name),
    value: entry.id,
    faction: entry.slug
      ? {
          slug: entry.slug,
          displayName: entry.displayName ?? shortName(entry.name),
          icon: entry.icon ?? null,
          ...(entry.edition !== undefined ? { edition: entry.edition } : {}),
        }
      : undefined,
  })
  const favourite = factions.filter((entry) => favourites.has(entry.id))
  const groups = shelve(factions.filter((entry) => !favourites.has(entry.id))).map((shelf) => ({
    label: shelf.heading,
    items: shelf.factions.map(option),
  }))
  return favourite.length ? [{ label: 'Favourites', items: favourite.map(option) }, ...groups] : groups
}

/** The same groups, each faction chosen by its name's slug, as an address names it; `favourites` are still IDs. */
export const factionSlugGroups = <T extends SelectableFaction & { displayName: string }>(
  factions: readonly T[],
  favourites: ReadonlySet<string>,
) =>
  factionSelectGroups(
    factions.map((faction) => ({ ...faction, id: routeSlug(faction.displayName) })),
    new Set(factions.filter((faction) => favourites.has(faction.id)).map((faction) => routeSlug(faction.displayName))),
  )
