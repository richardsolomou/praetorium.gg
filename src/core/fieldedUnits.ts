import { attachmentHost } from './attachedUnits'
import { facetMatches, type Facet } from './listFilter'
import { currentEntryId } from './retiredCatalogueIds'
import { routeSlug } from './slug'
import { wargearKey } from './wargearNames'

/** One datasheet a list fields, as Discover's loadout filters read it: wargear counts by `wargearKey`, Enhancements by slug. */
export type FieldedUnit = {
  entryId: string
  models: number | null
  wargear: Readonly<Record<string, number>>
  enhancements: readonly string[]
  /** The datasheets it forms one unit with. */
  with: readonly string[]
}


/** A unit's `with` when it forms its unit alone. */
export const ALONE = 'alone'

/** Each pick's loadout and the datasheets it forms one unit with; `built` is the priced unit at a pick's position. */
export function fieldedUnits(
  picks: readonly { entryId: string; attachedTo?: number }[],
  built: (position: number) =>
    | {
        size: { models: number }
        wargear: readonly { name: string; count: number }[]
        enhancements: readonly string[]
        upgrades: readonly string[]
      }
    | undefined,
): FieldedUnit[] {
  const hosts = picks.map((_, position) => attachmentHost(picks, position))
  return picks.map((pick, position) => {
    const unit = built(position)
    const wargear: Record<string, number> = {}
    for (const piece of unit?.wargear ?? []) wargear[wargearKey(piece.name)] = (wargear[wargearKey(piece.name)] ?? 0) + piece.count
    return {
      entryId: pick.entryId,
      models: unit?.size.models ?? null,
      wargear,
      enhancements: [...(unit?.enhancements ?? []), ...(unit?.upgrades ?? [])].map(routeSlug),
      with: picks.flatMap((other, at) => (at !== position && hosts[at] === hosts[position] ? [other.entryId] : [])),
    }
  })
}

/**
 * A unit a list must field: its datasheet and only what the player asked for, each part also met by more, as ten tesla
 * carbines meet a unit asked for with five; with `copies`, exactly that many of its units must fit.
 */
export type UnitLike = {
  entryId: string
  models?: number
  wargear: Readonly<Record<string, number>>
  enhancements: readonly string[]
  /** A datasheet it forms one unit with, or `ALONE`. */
  with?: string
  copies?: number
}

// Datasheet IDs, wargear keys and slugs hold no `_` or `~`.
export function unitLikeText({ entryId, models, wargear, enhancements, with: partner, copies }: UnitLike) {
  return [
    entryId,
    ...(models === undefined ? [] : [`m${models}`]),
    ...Object.entries(wargear).map(([key, count]) => `w${key}~${count}`),
    ...enhancements.map((slug) => `e${slug}`),
    ...(partner === undefined ? [] : [`a${partner}`]),
    ...(copies === undefined ? [] : [`c${copies}`]),
  ].join('_')
}

export function parseUnitLike(text: string): UnitLike | null {
  const [entryId, ...parts] = text.split('_')
  if (!entryId) return null
  const like: { entryId: string; models?: number; wargear: Record<string, number>; enhancements: string[]; with?: string; copies?: number } =
    { entryId, wargear: {}, enhancements: [] }
  for (const part of parts) {
    const value = part.slice(1)
    if (part[0] === 'm' && Number(value) > 0) like.models = Number(value)
    else if (part[0] === 'w') {
      const [key, count] = value.split('~')
      if (key && Number(count) > 0) like.wargear[key] = Number(count)
    } else if (part[0] === 'e' && value) like.enhancements.push(value)
    else if (part[0] === 'a' && value) like.with = value
    else if (part[0] === 'c' && Number(value) > 0) like.copies = Number(value)
    else return null
  }
  return like
}

/** A list's units read once for the loadout filters, as current datasheets whatever rules version it was built under. */
export const readLoadout = (units: readonly FieldedUnit[], catalogueId: string): readonly FieldedUnit[] =>
  units.map((unit) => ({
    ...unit,
    entryId: currentEntryId(unit.entryId, catalogueId),
    with: unit.with.map((other) => currentEntryId(other, catalogueId)),
  }))

const fitsLike = (like: UnitLike, unit: FieldedUnit) =>
  unit.entryId === like.entryId &&
  (like.models === undefined || unit.models === like.models) &&
  Object.entries(like.wargear).every(([key, count]) => (unit.wargear[key] ?? 0) >= count) &&
  like.enhancements.every((slug) => unit.enhancements.includes(slug)) &&
  (like.with === undefined || (like.with === ALONE ? !unit.with.length : unit.with.includes(like.with)))

/** A Unit filter value asking how its datasheet was fielded, rather than a bare datasheet ID. */
export const isLoadout = (value: string) => value.includes('_')

const loadoutsIn = (facet: Facet | undefined) => (facet ? [...facet.in, ...facet.out].filter(isLoadout) : [])

/** Which of these loadout values the list's units fit: one of them, or exactly `copies` of them. */
export function likesFitted(units: readonly FieldedUnit[], likes: readonly string[]) {
  return likes.filter((text) => {
    const like = parseUnitLike(text)
    if (!like) return false
    const fitting = units.filter((unit) => fitsLike(like, unit)).length
    return like.copies === undefined ? fitting > 0 : fitting === like.copies
  })
}

/** What the Unit filter finds in a list: its datasheets, and each loadout asked for that its units fit. */
export const unitValues = (units: readonly FieldedUnit[], unit: Facet | undefined) => [
  ...new Set(units.map((fielded) => fielded.entryId)),
  ...likesFitted(units, loadoutsIn(unit)),
]

/** Whether the Unit filter asks for a loadout, which a list's price is needed to judge. */
export const loadoutFilterActive = (filter: { unit?: Facet }) => loadoutsIn(filter.unit).length > 0

/** Whether a list's units fit the loadouts the Unit filter asks for; its datasheets alone are `fieldsUnits`'. */
export function fieldsLoadout(filter: { unit?: Facet }, catalogueId: string, units: readonly FieldedUnit[]) {
  if (!loadoutFilterActive(filter)) return true
  return facetMatches(filter.unit, unitValues(readLoadout(units, catalogueId), filter.unit))
}
