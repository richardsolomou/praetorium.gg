import { ALONE, isLoadout, parseUnitLike, unitLikeText, type UnitLike } from '../../../core/fieldedUnits'
import { facetText, parseFacet, type Facet, type FacetAddress } from '../../../core/listFilter'

/**
 * The address spells a unit by its datasheet's slug and a loadout's parts in words joined by `.`, which no slug holds
 * and an address leaves unescaped: `scarab-swarms.size-3.units-2`. The filters read datasheet IDs.
 * A value naming no unit offered, as one saved by ID, is read as it is.
 */
export function unitAddressing(units: readonly { id: string; slug: string }[]) {
  const idsOf = new Map<string, string[]>()
  for (const { id, slug } of units) idsOf.set(slug, [...(idsOf.get(slug) ?? []), id])
  const slugOf = new Map(units.map(({ id, slug }) => [id, slug]))
  const id = (slug: string) => idsOf.get(slug)?.[0] ?? slug
  const slug = (id: string) => slugOf.get(id) ?? id

  const loadoutOf = (address: string) => {
    const [unit, ...parts] = address.split('.')
    const like: {
      entryId: string
      models?: number
      wargear: Record<string, number>
      enhancements: string[]
      with?: string
      copies?: number
    } = { entryId: id(unit!), wargear: {}, enhancements: [] }
    for (const part of parts) {
      const piece = /^(.+)-x(\d+)$/.exec(part)
      const size = /^size-(\d+)$/.exec(part)
      const units = /^units-(\d+)$/.exec(part)
      if (part === ALONE) like.with = ALONE
      else if (units) like.copies = Number(units[1])
      else if (size) like.models = Number(size[1])
      else if (piece) like.wargear[piece[1]!] = Number(piece[2])
      else if (part.startsWith('with-')) like.with = id(part.slice('with-'.length))
      else if (part.startsWith('enhancement-')) like.enhancements.push(part.slice('enhancement-'.length))
    }
    return unitLikeText(like)
  }
  const loadoutAddress = (like: UnitLike) =>
    [
      slug(like.entryId),
      ...(like.models === undefined ? [] : [`size-${like.models}`]),
      ...Object.entries(like.wargear).map(([key, count]) => `${key}-x${count}`),
      ...like.enhancements.map((enhancement) => `enhancement-${enhancement}`),
      ...(like.with === undefined ? [] : [like.with === ALONE ? ALONE : `with-${slug(like.with)}`]),
      ...(like.copies === undefined ? [] : [`units-${like.copies}`]),
    ].join('.')

  /** The Unit filter's values the filters read: a datasheet's every ID, or a loadout. */
  const unitIds = (address: string) => (address.includes('.') ? [loadoutOf(address)] : (idsOf.get(address) ?? [address]))
  const unitAddress = (value: string) => {
    const like = isLoadout(value) ? parseUnitLike(value) : null
    return like ? loadoutAddress(like) : slug(value)
  }
  const mapped = (facet: Facet | undefined, each: (value: string) => string[]): Facet | undefined =>
    facet && { ...facet, in: [...new Set(facet.in.flatMap(each))], out: [...new Set(facet.out.flatMap(each))] }
  return {
    /** The search with its Unit filter as the filters read it. */
    read: <T extends { unit?: FacetAddress }>(search: T): T => ({ ...search, unit: facetText(mapped(parseFacet(search.unit), unitIds)) }),
    /** A Unit filter as the address writes it. */
    write: (facet: Facet | undefined) => facetText(mapped(facet, (value) => [unitAddress(value)])),
  }
}
