import { sameCounts, sameSet } from './collections'
import { currentCatalogueFamilyId } from './retiredCatalogueIds'
import { canonicalJson } from './text'
import type { RosterPick } from './roster'

/** A list's setup: its faction, size, detachments, disposition and the format rules it changes. */
export type RosterSetup = {
  catalogueId: string
  detachmentIds: readonly string[]
  disposition: string | null
  borrowedDetachmentId?: string | null
  limit: number
  pointsBudget?: number | null
  waivedRules?: readonly string[]
  optionalRules?: readonly string[]
}

type Compared = RosterSetup & { picks: readonly RosterPick[] }

export type RosterUnitChange = { entryId: string; catalogueId?: string; count: number }
export type RosterSetupChange = 'faction' | 'version' | 'size' | 'detachment' | 'disposition' | 'rules'

type RosterDifferences = {
  setup: RosterSetupChange[]
  /** Detachment ids on one side only; `replaced` when the variant keeps none of its base's. */
  detachments: { added: string[]; removed: string[]; replaced: boolean }
  added: RosterUnitChange[]
  removed: RosterUnitChange[]
  /** Units of one datasheet on both sides whose models, wargear, Warlord, attachment or starting transport differ. */
  loadouts: number
  /** The datasheets those changed loadouts are of, with how many of each. */
  changed: RosterUnitChange[]
}

/** Each value of `from` beyond as many times as `than` holds it, so a list holding a detachment twice gains one copy. */
export function extraOf(from: readonly string[], than: readonly string[]) {
  const left = [...than]
  return from.filter((value) => {
    const at = left.indexOf(value)
    if (at === -1) return true
    left.splice(at, 1)
    return false
  })
}

/**
 * The datasheet a unit of a list is, the same however its book is written: by family, so a list moved to another rules
 * version keeps it, and blank for the list's own book, which a unit may name or leave out. The entry stays as saved, since
 * an older edition can reuse one datasheet's id for another.
 */
export function datasheetOf(pick: { entryId: string; catalogueId?: string }, listBook: string) {
  const book = pick.catalogueId ? currentCatalogueFamilyId(pick.catalogueId) : ''
  return `${book === currentCatalogueFamilyId(listBook) ? '' : book}:${pick.entryId}`
}

/** Units grouped by datasheet, each keyed by everything a player chose for it. */
function unitsOf(picks: readonly RosterPick[], listBook: string) {
  const datasheets = new Map<string, { unit: RosterUnitChange; keys: string[] }>()
  // The nickname and note are the player's own words, not part of the loadout. The book is the datasheet's, part of its
  // identity rather than its loadout. A rules-version stamp stays in: it can decide which loadout builds.
  for (const { attachedTo, embarkedIn, nickname: _nickname, note: _note, catalogueId, ...pick } of picks) {
    const identity = datasheetOf({ entryId: pick.entryId, catalogueId }, listBook)
    // A position shifts whenever an earlier unit is added or removed, so a unit is compared by what it joins and rides in.
    const joins = attachedTo === undefined ? null : (picks[attachedTo]?.entryId ?? null)
    const rides = embarkedIn === undefined ? null : (picks[embarkedIn]?.entryId ?? null)
    const key = canonicalJson({ ...pick, joins, rides })
    const group = datasheets.get(identity)
    if (group) group.keys.push(key)
    else datasheets.set(identity, { unit: { entryId: pick.entryId, catalogueId, count: 0 }, keys: [key] })
  }
  return datasheets
}

/**
 * Two lists' units of one datasheet with every unit both sides hold alike taken out: what is left of `before` the later list
 * lacks and what is left of `after` the earlier one does, whether as changed loadouts or as units removed and added.
 */
export function unmatchedUnits<T>(before: readonly T[], after: readonly T[], keyOf: (unit: T) => string) {
  const removed = [...before]
  const added: T[] = []
  for (const unit of after) {
    const at = removed.findIndex((other) => keyOf(other) === keyOf(unit))
    if (at === -1) added.push(unit)
    else removed.splice(at, 1)
  }
  return { removed, added }
}

/** How a variant's setup differs from its base's, as the library's chips and the editor's comparison both name it. */
export function setupChanges(base: RosterSetup, variant: RosterSetup): RosterSetupChange[] {
  const setup: RosterSetupChange[] = []
  // The same faction in another rules version is a version change, whose units are still compared.
  if (base.catalogueId !== variant.catalogueId)
    setup.push(currentCatalogueFamilyId(base.catalogueId) === currentCatalogueFamilyId(variant.catalogueId) ? 'version' : 'faction')
  if (base.limit !== variant.limit || (base.pointsBudget ?? null) !== (variant.pointsBudget ?? null)) setup.push('size')
  // A detachment saved twice counts twice toward its points, so detachments compare by how often each appears; rules apply
  // by being present, so they compare as sets.
  if (
    !sameCounts(base.detachmentIds, variant.detachmentIds) ||
    (base.borrowedDetachmentId ?? null) !== (variant.borrowedDetachmentId ?? null)
  )
    setup.push('detachment')
  if (base.disposition !== variant.disposition) setup.push('disposition')
  // A format rule applies by being present, so a rule saved twice is still the same rule.
  const sameRules = (left: readonly string[] = [], right: readonly string[] = []) => sameSet([...new Set(left)], [...new Set(right)])
  if (!sameRules(base.waivedRules, variant.waivedRules) || !sameRules(base.optionalRules, variant.optionalRules)) setup.push('rules')
  return setup
}

/**
 * How a variant differs from its base, independent of the order either lists its units.
 *
 * Within one datasheet, units whose choices match on both sides are unchanged, a
 * difference in count is units added or removed, and the rest are changed loadouts.
 * A different faction compares no units, since none of them can be the same.
 */
export function rosterDifferences(base: Compared, variant: Compared): RosterDifferences {
  const setup = setupChanges(base, variant)
  const detachments = {
    added: extraOf(variant.detachmentIds, base.detachmentIds),
    removed: extraOf(base.detachmentIds, variant.detachmentIds),
    replaced: base.detachmentIds.length > 0 && base.detachmentIds.every((id) => !variant.detachmentIds.includes(id)),
  }
  if (setup.includes('faction')) return { setup, detachments, added: [], removed: [], loadouts: 0, changed: [] }

  const before = unitsOf(base.picks, base.catalogueId)
  const after = unitsOf(variant.picks, variant.catalogueId)
  const added: RosterUnitChange[] = []
  const removed: RosterUnitChange[] = []
  const changedSheets: RosterUnitChange[] = []
  let loadouts = 0
  for (const identity of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(identity)
    const now = after.get(identity)
    const unmatched = unmatchedUnits(was?.keys ?? [], now?.keys ?? [], (key) => key)
    // As many units as both sides lack of each other are changed loadouts, and the rest are added or removed.
    const changed = Math.min(unmatched.added.length, unmatched.removed.length)
    if (unmatched.added.length > changed) added.push({ ...now!.unit, count: unmatched.added.length - changed })
    if (unmatched.removed.length > changed) removed.push({ ...was!.unit, count: unmatched.removed.length - changed })
    loadouts += changed
    if (changed) changedSheets.push({ ...now!.unit, count: changed })
  }
  return { setup, detachments, added, removed, loadouts, changed: changedSheets }
}

/** Differences as a reader sees them, with each datasheet named and the base identified. */
export type NamedRosterDifferences = Omit<RosterDifferences, 'added' | 'removed' | 'changed'> & {
  baseId: string
  baseName: string
  added: { name: string; count: number }[]
  removed: { name: string; count: number }[]
  /** Absent from differences a device saved before they were named. */
  changed?: { name: string; count: number }[]
}

export const sameRoster = (differences: RosterDifferences | NamedRosterDifferences) =>
  !differences.setup.length && !differences.added.length && !differences.removed.length && !differences.loadouts
