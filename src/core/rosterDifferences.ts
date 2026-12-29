import { sameCounts, sameSet } from './collections'
import { editionFamilyId } from './catalogueEdition'
import { canonicalJson } from './text'
import type { RosterPick } from './roster'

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
  /** `replaced` when the variant keeps none of its base's. */
  detachments: { added: string[]; removed: string[]; replaced: boolean }
  added: RosterUnitChange[]
  removed: RosterUnitChange[]
  /** Units of one datasheet on both sides whose models, wargear, Warlord, attachment or starting transport differ. */
  loadouts: number
  changed: RosterUnitChange[]
}

/** Counts copies, so a list holding a detachment twice gains one. */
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
 * Keyed by book family, so a list moved to another rules version matches, and blank for the list's own book, which a unit
 * may name or leave out; the entry stays as saved, since an older edition can reuse an id.
 */
export function datasheetOf(pick: { entryId: string; catalogueId?: string }, listBook: string) {
  const book = pick.catalogueId ? editionFamilyId(pick.catalogueId) : ''
  return `${book === editionFamilyId(listBook) ? '' : book}:${pick.entryId}`
}

/** Each unit is keyed by everything a player chose for it. */
function unitsOf(picks: readonly RosterPick[], listBook: string) {
  const datasheets = new Map<string, { unit: RosterUnitChange; keys: string[] }>()
  // Names, notes and the book are not part of a loadout, but a rules-version stamp is: it can decide which loadout builds.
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

/** What is left once every unit both sides hold alike is taken out, whether changed loadouts or units removed and added. */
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

/** Shared by the library's chips and the editor's comparison. */
export function setupChanges(base: RosterSetup, variant: RosterSetup): RosterSetupChange[] {
  const setup: RosterSetupChange[] = []
  // The same faction in another rules version is a version change, whose units are still compared.
  if (base.catalogueId !== variant.catalogueId)
    setup.push(editionFamilyId(base.catalogueId) === editionFamilyId(variant.catalogueId) ? 'version' : 'faction')
  if (base.limit !== variant.limit || (base.pointsBudget ?? null) !== (variant.pointsBudget ?? null)) setup.push('size')
  // A detachment saved twice counts twice toward its points, so detachments compare by count; rules apply by being present,
  // so they compare as sets.
  if (
    !sameCounts(base.detachmentIds, variant.detachmentIds) ||
    (base.borrowedDetachmentId ?? null) !== (variant.borrowedDetachmentId ?? null)
  )
    setup.push('detachment')
  if (base.disposition !== variant.disposition) setup.push('disposition')
  const sameRules = (left: readonly string[] = [], right: readonly string[] = []) => sameSet([...new Set(left)], [...new Set(right)])
  if (!sameRules(base.waivedRules, variant.waivedRules) || !sameRules(base.optionalRules, variant.optionalRules)) setup.push('rules')
  return setup
}

/**
 * Independent of list order; within a datasheet a difference in count is units added or removed and the rest changed
 * loadouts, and a different faction compares no units.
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

export type NamedRosterDifferences = Omit<RosterDifferences, 'added' | 'removed' | 'changed'> & {
  baseId: string
  baseName: string
  added: { name: string; count: number }[]
  removed: { name: string; count: number }[]
  /** Absent from differences a device saved before they were named. */
  changed?: { name: string; count: number }[]
  /** The added and removed detachments' names, each from its own list's faction. */
  detachmentNames?: Record<string, string>
  /** A version only: the list's name changed, other than by its automatic name following the army. */
  renamed?: boolean
  /** A version only: something no difference shows changed, such as a unit's name or note or the battle preparation. */
  edited?: boolean
}

export const sameRoster = (differences: RosterDifferences | NamedRosterDifferences) =>
  !differences.setup.length && !differences.added.length && !differences.removed.length && !differences.loadouts
