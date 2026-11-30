import { ALONE, isLoadout, parseUnitLike, unitLikeText, type UnitLike } from '../../../core/fieldedUnits'
import { facetText, parseFacet, type Facet, type FacetAddress } from '../../../core/listFilter'

/**
 * The address spells a unit by its datasheet's slug and a loadout's parts in words joined by `.`, which no slug holds
 * and an address leaves unescaped: `immortals.size-10.tesla-carbine-x5.with-overlord`. The filters read datasheet IDs.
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
    const like: { entryId: string; models?: number; wargear: Record<string, number>; enhancements: string[]; with?: string } = {
      entryId: id(unit!),
      wargear: {},
      enhancements: [],
    }
    for (const part of parts) {
      const piece = /^(.+)-x(\d+)$/.exec(part)
      const size = /^size-(\d+)$/.exec(part)
      if (part === ALONE) like.with = ALONE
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
    ].join('.')

  /** The Unit filter's values the filters read: a datasheet's every ID, or a loadout. */
  const unitIds = (address: string) => (address.includes('.') ? [loadoutOf(address)] : (idsOf.get(address) ?? [address]))
  const unitAddress = (value: string) => {
    const like = isLoadout(value) ? parseUnitLike(value) : null
    return like ? loadoutAddress(like) : slug(value)
  }
  /** Copies are `<slug>.<count>` in the address and `<ID>_<count>` to the filters. */
  const copiesIds = (address: string) => {
    const at = address.lastIndexOf('.')
    return at < 0
      ? [address]
      : (idsOf.get(address.slice(0, at)) ?? [address.slice(0, at)]).map((each) => `${each}_${address.slice(at + 1)}`)
  }
  const copiesAddress = (value: string) => {
    const at = value.lastIndexOf('_')
    return at < 0 ? value : `${slug(value.slice(0, at))}.${value.slice(at + 1)}`
  }

  const mapped = (facet: Facet | undefined, each: (value: string) => string[]): Facet | undefined =>
    facet && { ...facet, in: [...new Set(facet.in.flatMap(each))], out: [...new Set(facet.out.flatMap(each))] }
  return {
    /** The search with its Unit and Copies filters as the filters read them. */
    read: <T extends { unit?: FacetAddress; copies?: FacetAddress }>(search: T): T => ({
      ...search,
      unit: facetText(mapped(parseFacet(search.unit), unitIds)),
      copies: facetText(mapped(parseFacet(search.copies), copiesIds)),
    }),
    /** A Unit or Copies filter as the address writes it. */
    write: (key: 'unit' | 'copies', facet: Facet | undefined) =>
      facetText(mapped(facet, (value) => [key === 'unit' ? unitAddress(value) : copiesAddress(value)])),
  }
}
