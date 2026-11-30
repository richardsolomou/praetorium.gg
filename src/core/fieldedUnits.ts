import { attachmentHost } from './attachedUnits'
import { facetActive, facetMatches, type Facet } from './listFilter'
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

/** `<datasheet>_<count>`, how many units of a datasheet a list takes. */
export const LOADOUT_FACETS = ['copies'] as const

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
 * A unit a list must field one of: its datasheet and only what the player asked for, each part also met by more, as
 * ten tesla carbines meet a unit asked for with five.
 */
export type UnitLike = {
  entryId: string
  models?: number
  wargear: Readonly<Record<string, number>>
  enhancements: readonly string[]
  /** A datasheet it forms one unit with, or `ALONE`. */
  with?: string
}

// Datasheet IDs, wargear keys and slugs hold no `_` or `~`, which an address also leaves unescaped.
export function unitLikeText({ entryId, models, wargear, enhancements, with: partner }: UnitLike) {
  return [
    entryId,
    ...(models === undefined ? [] : [`m${models}`]),
    ...Object.entries(wargear).map(([key, count]) => `w${key}~${count}`),
    ...enhancements.map((slug) => `e${slug}`),
    ...(partner === undefined ? [] : [`a${partner}`]),
  ].join('_')
}

export function parseUnitLike(text: string): UnitLike | null {
  const [entryId, ...parts] = text.split('_')
  if (!entryId) return null
  const like: { entryId: string; models?: number; wargear: Record<string, number>; enhancements: string[]; with?: string } = {
    entryId,
    wargear: {},
    enhancements: [],
  }
  for (const part of parts) {
    const value = part.slice(1)
    if (part[0] === 'm' && Number(value) > 0) like.models = Number(value)
    else if (part[0] === 'w') {
      const [key, count] = value.split('~')
      if (key && Number(count) > 0) like.wargear[key] = Number(count)
    } else if (part[0] === 'e' && value) like.enhancements.push(value)
    else if (part[0] === 'a' && value) like.with = value
    else return null
  }
  return like
}

/** A list's units read once for the loadout filters, as current datasheets whatever rules version it was built under. */
export type ReadLoadout = { copies: readonly string[]; units: readonly FieldedUnit[] }

export function readLoadout(units: readonly FieldedUnit[], catalogueId: string): ReadLoadout {
  const current = (entryId: string) => currentEntryId(entryId, catalogueId)
  const read = units.map((unit) => ({ ...unit, entryId: current(unit.entryId), with: unit.with.map(current) }))
  const copies = new Map<string, number>()
  for (const { entryId } of read) copies.set(entryId, (copies.get(entryId) ?? 0) + 1)
  return { copies: [...copies].map(([entryId, count]) => `${entryId}_${count}`), units: read }
}

const fitsLike = (like: UnitLike, unit: FieldedUnit) =>
  unit.entryId === like.entryId &&
  (like.models === undefined || unit.models === like.models) &&
  Object.entries(like.wargear).every(([key, count]) => (unit.wargear[key] ?? 0) >= count) &&
  like.enhancements.every((slug) => unit.enhancements.includes(slug)) &&
  (like.with === undefined || (like.with === ALONE ? !unit.with.length : unit.with.includes(like.with)))

/** A Unit filter value asking how its datasheet was fielded, rather than a bare datasheet ID. */
export const isLoadout = (value: string) => value.includes('_')

const loadoutsIn = (facet: Facet | undefined) => (facet ? [...facet.in, ...facet.out].filter(isLoadout) : [])

/** Which of these loadout values one of the list's units fits. */
export function likesFitted(read: ReadLoadout, likes: readonly string[]) {
  return likes.filter((text) => {
    const like = parseUnitLike(text)
    return like !== null && read.units.some((unit) => fitsLike(like, unit))
  })
}

/** What the Unit filter finds in a list: its datasheets, and each loadout asked for that one of its units fits. */
export const unitValues = (read: ReadLoadout, unit: Facet | undefined) => [
  ...new Set(read.units.map((fielded) => fielded.entryId)),
  ...likesFitted(read, loadoutsIn(unit)),
]

type LoadoutFilter = { unit?: Facet; copies?: Facet }

/** Whether a list can be judged only once its units are priced: by copies, or by a unit's loadout. */
export const loadoutFilterActive = (filter: LoadoutFilter) => facetActive(filter.copies) || loadoutsIn(filter.unit).length > 0

/** Whether a list's units fit the loadout filters in use; a Unit filter of datasheets alone is `fieldsUnits`'. */
export function fieldsLoadout(filter: LoadoutFilter, catalogueId: string, units: readonly FieldedUnit[]) {
  if (!loadoutFilterActive(filter)) return true
  const read = readLoadout(units, catalogueId)
  return (
    facetMatches(filter.copies, read.copies) &&
    (!loadoutsIn(filter.unit).length || facetMatches(filter.unit, unitValues(read, filter.unit)))
  )
}
