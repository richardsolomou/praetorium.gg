import { ALONE, isLoadout, parseUnitLike, unitLikeText, type Fielded, type UnitLike } from '../../../core/fieldedUnits'
import { facetText, parseFacet, type Facet, type FacetAddress } from '../../../core/listFilter'

/**
 * The address spells a unit by its datasheet's slug and a loadout's parts in words joined by `.`, which no slug holds
 * and an address leaves unescaped: `scarab-swarms.size-3.units-2`. The filters read datasheet IDs.
 * A value naming no unit offered, as one saved by ID, is read as it is.
 */
export function unitAddressing(units: readonly { id: string; slug: string }[]) {
  const idsBySlug = new Map<string, string[]>()
  for (const unit of units) idsBySlug.set(unit.slug, [...(idsBySlug.get(unit.slug) ?? []), unit.id])
  const slugById = new Map(units.map((unit) => [unit.id, unit.slug]))
  const idOf = (slug: string) => idsBySlug.get(slug)?.[0] ?? slug
  const slugOf = (id: string) => slugById.get(id) ?? id

  type Built = { models?: number; wargear: Record<string, number>; enhancements: string[] }
  /** Reads a part of what a unit carries into `into`, or says it is no such part. */
  const carried = (part: string, into: Built) => {
    const size = /^size-(\d+)$/.exec(part)
    const piece = /^(.+)-x(\d+)$/.exec(part)
    if (size) into.models = Number(size[1])
    else if (piece) into.wargear[piece[1]!] = Number(piece[2])
    else if (part.startsWith('enhancement-')) into.enhancements.push(part.slice('enhancement-'.length))
    else return false
    return true
  }
  // The unit joined to it is named `with-<slug>`, and what it carries follows in parts of its own after `with-`.
  const loadoutOf = (address: string) => {
    const [unit, ...parts] = address.split('.')
    const own: Built = { wargear: {}, enhancements: [] }
    const partner: Built = { wargear: {}, enhancements: [] }
    let partnered = false
    const like: { with?: string; copies?: number } = {}
    for (const part of parts) {
      const copies = /^units-(\d+)$/.exec(part)
      if (part === ALONE) like.with = ALONE
      else if (copies) like.copies = Number(copies[1])
      else if (part.startsWith('with-')) {
        const rest = part.slice('with-'.length)
        if (carried(rest, partner)) partnered = true
        else like.with = idOf(rest)
      } else carried(part, own)
    }
    return unitLikeText({ entryId: idOf(unit!), ...own, ...like, ...(partnered ? { partner } : {}) })
  }
  const carriedAddress = ({ models, wargear, enhancements }: Fielded) => [
    ...(models === undefined ? [] : [`size-${models}`]),
    ...Object.entries(wargear).map(([key, count]) => `${key}-x${count}`),
    ...enhancements.map((enhancement) => `enhancement-${enhancement}`),
  ]
  const loadoutAddress = (like: UnitLike) =>
    [
      slugOf(like.entryId),
      ...carriedAddress(like),
      ...(like.with === undefined ? [] : [like.with === ALONE ? ALONE : `with-${slugOf(like.with)}`]),
      ...(like.partner ? carriedAddress(like.partner).map((part) => `with-${part}`) : []),
      ...(like.copies === undefined ? [] : [`units-${like.copies}`]),
    ].join('.')

  /** The Unit filter's values the filters read: a datasheet's every ID, or a loadout. */
  const unitIds = (address: string) => (address.includes('.') ? [loadoutOf(address)] : (idsBySlug.get(address) ?? [address]))
  const unitAddress = (value: string) => {
    const like = isLoadout(value) ? parseUnitLike(value) : null
    return like ? loadoutAddress(like) : slugOf(value)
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
