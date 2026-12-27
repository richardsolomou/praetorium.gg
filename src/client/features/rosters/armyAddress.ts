import { factionNamed } from '../../../core/factionSlug'
import { type Facet, type FacetAddress, facetText, mapFacet, parseFacet } from '../../../core/listFilter'
import { routeSlug } from '../../../core/slug'

type AddressedFaction = {
  id: string
  slug: string
  displayName: string
  isDefault?: boolean
  detachments: readonly { id: string; name: string }[]
}

/** An address with its factions by their names' slugs, whatever an older link called them. */
export function withFactionsNamed<T extends { faction?: FacetAddress; against?: FacetAddress }>(
  search: T,
  factions: readonly AddressedFaction[],
): T {
  const slugOf = (named: string) => {
    const faction = factionNamed(factions, named)
    return [faction ? routeSlug(faction.displayName) : named]
  }
  const named = (address: FacetAddress | undefined) => facetText(mapFacet(parseFacet(address), slugOf))
  return {
    ...search,
    ...(search.faction ? { faction: named(search.faction) } : {}),
    ...(search.against ? { against: named(search.against) } : {}),
  }
}

/** The address names Detachments by slug, which the filters read as IDs; an ID from an older link stays as it is. */
export function armyAddressing(factions: readonly AddressedFaction[]) {
  const slugById = new Map(factions.flatMap(({ detachments }) => detachments.map(({ id, name }) => [id, routeSlug(name)] as const)))
  const idsBySlug = new Map<string, string[]>()
  for (const [id, slug] of slugById) idsBySlug.set(slug, [...(idsBySlug.get(slug) ?? []), id])
  return {
    read: <T extends { faction?: FacetAddress; against?: FacetAddress; detachment?: FacetAddress }>(search: T): T => ({
      ...withFactionsNamed(search, factions),
      ...(search.detachment
        ? { detachment: facetText(mapFacet(parseFacet(search.detachment), (named) => idsBySlug.get(named) ?? [named])) }
        : {}),
    }),
    /** A filter's choices as the address writes them. */
    write: (key: string, facet: Facet | undefined) =>
      facetText(key === 'detachment' ? mapFacet(facet, (id) => [slugById.get(id) ?? id]) : facet),
  }
}
