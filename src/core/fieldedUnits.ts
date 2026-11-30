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
  /** The position of the pick it plays as one unit with: its own, or the bodyguard's it joined. */
  unit: number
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
      unit: hosts[position]!,
    }
  })
}

/** What a unit carries, each part also met by more, as ten tesla carbines meet a unit asked for with five. */
export type Fielded = { models?: number; wargear: Readonly<Record<string, number>>; enhancements: readonly string[] }

/**
 * A unit a list must field: its datasheet and only what the player asked for; with `copies`, exactly that many of its
 * units must fit.
 */
export type UnitLike = Fielded & {
  entryId: string
  /** A datasheet it forms one unit with, or `ALONE`. */
  with?: string
  /** What the datasheet it forms one unit with carries. */
  partner?: Fielded
  copies?: number
}

const fieldedText = (prefix: string, { models, wargear, enhancements }: Fielded) => [
  ...(models === undefined ? [] : [`${prefix}m${models}`]),
  ...Object.entries(wargear).map(([key, count]) => `${prefix}w${key}~${count}`),
  ...enhancements.map((slug) => `${prefix}e${slug}`),
]

// Datasheet IDs, wargear keys and slugs hold no `_` or `~`.
export function unitLikeText(like: UnitLike) {
  return [
    like.entryId,
    ...fieldedText('', like),
    ...(like.with === undefined ? [] : [`a${like.with}`]),
    ...(like.partner ? fieldedText('p', like.partner) : []),
    ...(like.copies === undefined ? [] : [`c${like.copies}`]),
  ].join('_')
}

export function parseUnitLike(text: string): UnitLike | null {
  const [entryId, ...parts] = text.split('_')
  if (!entryId) return null
  type Built = { models?: number; wargear: Record<string, number>; enhancements: string[] }
  const own: Built = { wargear: {}, enhancements: [] }
  const partner: Built = { wargear: {}, enhancements: [] }
  let partnered = false
  const like: { with?: string; copies?: number } = {}
  for (const part of parts) {
    const ofPartner = part[0] === 'p'
    const into = ofPartner ? partner : own
    const kind = ofPartner ? part[1] : part[0]
    const value = part.slice(ofPartner ? 2 : 1)
    partnered ||= ofPartner
    if (kind === 'm' && Number(value) > 0) into.models = Number(value)
    else if (kind === 'w') {
      const [key, count] = value.split('~')
      if (key && Number(count) > 0) into.wargear[key] = Number(count)
    } else if (kind === 'e' && value) into.enhancements.push(value)
    else if (!ofPartner && kind === 'a' && value) like.with = value
    else if (!ofPartner && kind === 'c' && Number(value) > 0) like.copies = Number(value)
    else return null
  }
  return { entryId, ...own, ...like, ...(partnered ? { partner } : {}) }
}

/** A list's units read once for the loadout filters, as current datasheets whatever rules version it was built under. */
export const readLoadout = (units: readonly FieldedUnit[], catalogueId: string): readonly FieldedUnit[] =>
  units.map((unit) => ({ ...unit, entryId: currentEntryId(unit.entryId, catalogueId) }))

const carries = (fielded: Fielded, unit: FieldedUnit) =>
  (fielded.models === undefined || unit.models === fielded.models) &&
  Object.entries(fielded.wargear).every(([key, count]) => (unit.wargear[key] ?? 0) >= count) &&
  fielded.enhancements.every((slug) => unit.enhancements.includes(slug))

const fitsLike = (like: UnitLike, unit: FieldedUnit, units: readonly FieldedUnit[]) => {
  if (unit.entryId !== like.entryId || !carries(like, unit)) return false
  const joined = units.filter((other) => other !== unit && other.unit === unit.unit)
  if (like.with === undefined) return true
  if (like.with === ALONE) return !joined.length
  return joined.some((other) => other.entryId === like.with && (!like.partner || carries(like.partner, other)))
}

/** A Unit filter value asking how its datasheet was fielded, rather than a bare datasheet ID. */
export const isLoadout = (value: string) => value.includes('_')

const loadoutsIn = (facet: Facet | undefined) => (facet ? [...facet.in, ...facet.out].filter(isLoadout) : [])

/** Which of these loadout values the list's units fit: one of them, or exactly `copies` of them. */
export function likesFitted(units: readonly FieldedUnit[], likes: readonly string[]) {
  return likes.filter((text) => {
    const like = parseUnitLike(text)
    if (!like) return false
    const fitting = units.filter((unit) => fitsLike(like, unit, units)).length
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
