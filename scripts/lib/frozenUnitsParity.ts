import { createHash } from 'node:crypto'
import { frozenUnits } from '../../src/core/rosterSnapshot'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { calculateRosterPrice, savedRosterPriceInput } from '../../src/shared/pricing'
import type { LoadedRules } from '../../src/shared/rules'
import { unitBattleDetailsIn } from '../../src/shared/unitBattleDetails'
import type { SavedList } from './vsDataRosterParity'

/** What the gate compares of each frozen unit, each counted apart when it changes. */
const FROZEN_FIELDS = [
  'entryId',
  'models',
  'wounds',
  'modelLines',
  'lineWounds',
  'wargear',
  'attachedTo',
  'startsEmbarkedIn',
  'transportCapacity',
] as const
type FrozenField = (typeof FROZEN_FIELDS)[number]
export type FrozenUnit = Record<FrozenField, unknown>
/** Each list's frozen units by `frozenListKey`, or `null` for a list its catalogue could not price. */
export type Frozen = Record<string, FrozenUnit[] | null>

/** The rules version a list is frozen on, as `catalogueEditionLoaders` resolves it. */
export type FrozenEditions = {
  catalogueFor: (catalogueId: string) => LoadedCatalogue | null | undefined
  rulesFor: (catalogueId: string) => LoadedRules | null | undefined
}

/** A list's key in a frozen file: a hash of its kind and ID, so the file names no list. */
export const frozenListKey = (saved: Pick<SavedList, 'kind' | 'id'>) =>
  createHash('sha256').update(`${saved.kind}:${saved.id}`).digest('hex').slice(0, 16)

/** What a battle freezes of one list on its own rules version, projected to the fields the gate compares. */
function frozenListUnits(saved: SavedList, editions: FrozenEditions): FrozenUnit[] | null {
  const loaded = editions.catalogueFor(saved.catalogueId)
  if (!loaded) return null
  const priced = calculateRosterPrice(savedRosterPriceInput(saved), loaded, editions.rulesFor(saved.catalogueId) ?? null)
  if (!priced) return null
  const details = unitBattleDetailsIn(
    loaded,
    saved.catalogueId,
    saved.picks.map((pick) => pick.entryId),
  )
  return frozenUnits(saved.picks, priced.units, details).map(
    ({ entryId, models, wounds, modelLines, wargear, attachedTo, startsEmbarkedIn, transportCapacity }) => ({
      entryId,
      models,
      wounds,
      // A line's wounds count apart from what the line is, so a gate can tell one from the other.
      modelLines: modelLines?.map(({ wounds: _wounds, ...line }) => line),
      lineWounds: modelLines?.map((line) => line.wounds ?? null),
      wargear,
      attachedTo,
      startsEmbarkedIn,
      transportCapacity,
    }),
  )
}

/** Every list's frozen units, keyed by `frozenListKey`. */
export function freezeLists(lists: readonly SavedList[], editions: FrozenEditions): Frozen {
  return Object.fromEntries(lists.map((saved) => [frozenListKey(saved), frozenListUnits(saved, editions)]))
}

export type FrozenComparison = {
  /** Lists in the base file. */
  lists: number
  /** Lists that freeze the same units on both sides. */
  same: number
  /** Lists in the base file the head run did not freeze at all. */
  missing: number
  /** Lists only the head run froze. */
  added: number
  /** Lists only the head side could price, and the reverse. */
  built: number
  unbuilt: number
} & Record<FrozenField, number>

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * How many lists freeze the same units before and after, and how many change each field. A list on one side only counts
 * as `missing` or `added`, never as the same: a head run that drops a list must fail the gate, not shrink it.
 */
export function compareFrozen(before: Frozen, after: Frozen): FrozenComparison {
  const counts: FrozenComparison = {
    lists: 0,
    same: 0,
    missing: 0,
    added: 0,
    built: 0,
    unbuilt: 0,
    ...(Object.fromEntries(FROZEN_FIELDS.map((field) => [field, 0])) as Record<FrozenField, number>),
  }
  for (const key of Object.keys(after)) if (!Object.hasOwn(before, key)) counts.added++
  for (const [key, was] of Object.entries(before)) {
    counts.lists++
    if (!Object.hasOwn(after, key)) {
      counts.missing++
      continue
    }
    const now = after[key] ?? null
    if (!was || !now) {
      if (was) counts.unbuilt++
      else if (now) counts.built++
      else counts.same++
      continue
    }
    const changed = FROZEN_FIELDS.filter(
      (field) => was.length !== now.length || was.some((unit, at) => !equal(unit[field], now[at]![field])),
    )
    for (const field of changed) counts[field]++
    if (!changed.length) counts.same++
  }
  return counts
}
