import { sameSet } from './collections'
import { canonicalJson, compareText } from './text'
import type { RosterPick } from './roster'

type Compared = {
  catalogueId: string
  detachmentIds: readonly string[]
  disposition: string | null
  borrowedDetachmentId?: string | null
  limit: number
  pointsBudget?: number | null
  picks: readonly RosterPick[]
  waivedRules: readonly string[]
  optionalRules?: readonly string[]
}

export type RosterUnitChange = { entryId: string; catalogueId?: string; count: number }
type RosterSetupChange = 'faction' | 'size' | 'detachment' | 'disposition' | 'rules'

type RosterDifferences = {
  setup: RosterSetupChange[]
  /** Detachment ids on one side only; `replaced` when the variant keeps none of its base's. */
  detachments: { added: string[]; removed: string[]; replaced: boolean }
  added: RosterUnitChange[]
  removed: RosterUnitChange[]
  /** Units of one datasheet on both sides whose models, wargear, Warlord, attachment or starting transport differ. */
  loadouts: number
}

/** Units grouped by datasheet, each keyed by everything a player chose for it. */
function unitsOf(picks: readonly RosterPick[]) {
  const datasheets = new Map<string, { unit: RosterUnitChange; keys: string[] }>()
  // The nickname and note are the player's own words, not part of the loadout.
  for (const { attachedTo, embarkedIn, nickname: _nickname, note: _note, ...pick } of picks) {
    const identity = `${pick.catalogueId ?? ''}:${pick.entryId}`
    // A position shifts whenever an earlier unit is added or removed, so a unit is compared by what it joins and rides in.
    const joins = attachedTo === undefined ? null : (picks[attachedTo]?.entryId ?? null)
    const rides = embarkedIn === undefined ? null : (picks[embarkedIn]?.entryId ?? null)
    const key = canonicalJson({ ...pick, joins, rides })
    const group = datasheets.get(identity)
    if (group) group.keys.push(key)
    else datasheets.set(identity, { unit: { entryId: pick.entryId, catalogueId: pick.catalogueId, count: 0 }, keys: [key] })
  }
  return datasheets
}

/**
 * Two lists' units of one datasheet, matched by key: those on both sides are unchanged, and of the rest, as many as both
 * sides have are changed loadouts, paired in key order, and the remainder are added or removed.
 */
export function matchUnits<T>(before: readonly T[], after: readonly T[], keyOf: (unit: T) => string) {
  const remaining = [...before]
  const unmatched: T[] = []
  for (const unit of after) {
    const at = remaining.findIndex((other) => keyOf(other) === keyOf(unit))
    if (at === -1) unmatched.push(unit)
    else remaining.splice(at, 1)
  }
  const inKeyOrder = (units: T[]) => units.toSorted((left, right) => compareText(keyOf(left), keyOf(right)))
  const was = inKeyOrder(remaining)
  const now = inKeyOrder(unmatched)
  const changed = now.slice(0, was.length).map((unit, index) => [was[index]!, unit] as const)
  return { changed, added: now.slice(was.length), removed: was.slice(now.length) }
}

/**
 * How a variant differs from its base, independent of the order either lists its units.
 *
 * Within one datasheet, units whose choices match on both sides are unchanged, a
 * difference in count is units added or removed, and the rest are changed loadouts.
 * A different faction compares no units, since none of them can be the same.
 */
export function rosterDifferences(base: Compared, variant: Compared): RosterDifferences {
  const setup: RosterSetupChange[] = []
  if (base.catalogueId !== variant.catalogueId) setup.push('faction')
  if (base.limit !== variant.limit || (base.pointsBudget ?? null) !== (variant.pointsBudget ?? null)) setup.push('size')
  if (!sameSet(base.detachmentIds, variant.detachmentIds) || (base.borrowedDetachmentId ?? null) !== (variant.borrowedDetachmentId ?? null))
    setup.push('detachment')
  if (base.disposition !== variant.disposition) setup.push('disposition')
  if (!sameSet(base.waivedRules, variant.waivedRules) || !sameSet(base.optionalRules, variant.optionalRules)) setup.push('rules')
  const detachments = {
    added: variant.detachmentIds.filter((id) => !base.detachmentIds.includes(id)),
    removed: base.detachmentIds.filter((id) => !variant.detachmentIds.includes(id)),
    replaced: base.detachmentIds.length > 0 && base.detachmentIds.every((id) => !variant.detachmentIds.includes(id)),
  }
  if (setup.includes('faction')) return { setup, detachments, added: [], removed: [], loadouts: 0 }

  const before = unitsOf(base.picks)
  const after = unitsOf(variant.picks)
  const added: RosterUnitChange[] = []
  const removed: RosterUnitChange[] = []
  let loadouts = 0
  for (const identity of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(identity)
    const now = after.get(identity)
    const matched = matchUnits(was?.keys ?? [], now?.keys ?? [], (key) => key)
    if (matched.added.length) added.push({ ...now!.unit, count: matched.added.length })
    if (matched.removed.length) removed.push({ ...was!.unit, count: matched.removed.length })
    loadouts += matched.changed.length
  }
  return { setup, detachments, added, removed, loadouts }
}

/** Differences as a reader sees them, with each datasheet named and the base identified. */
export type NamedRosterDifferences = Omit<RosterDifferences, 'added' | 'removed'> & {
  baseId: string
  baseName: string
  added: { name: string; count: number }[]
  removed: { name: string; count: number }[]
}

export const sameRoster = (differences: RosterDifferences | NamedRosterDifferences) =>
  !differences.setup.length && !differences.added.length && !differences.removed.length && !differences.loadouts
