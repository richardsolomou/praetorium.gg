import { createHash } from 'node:crypto'
import { frozenUnits } from '../../src/core/rosterSnapshot'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../../src/shared/pricing'
import { savedRosterPriceInput } from '../../src/shared/rosterPriceInput'
import type { LoadedRules } from '../../src/shared/rules'
import { fieldedVsUnitOf, unitBattleDetailsIn } from '../../src/shared/unitBattleDetails'
import type { SavedList } from './vsDataRosterParity'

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
/** What a file written before the gate froze `startsEmbarkedIn` holds: it reads as no embark on every unit. */
const UNMARKED_FIELDS: readonly FrozenField[] = FROZEN_FIELDS.filter((field) => field !== 'startsEmbarkedIn')
/** `vsUnit` only names the unit in the gate's lines: a change of it alone is no change. */
export type FrozenUnit = Record<FrozenField, unknown> & { vsUnit?: string }
/** `null` for a list its catalogue could not price. */
export type Frozen = Record<string, FrozenUnit[] | null>
/** JSON drops a field a unit lacks, so only `fields` tells one missing from every unit from one never frozen. */
export type FrozenFile = { fields: readonly FrozenField[]; lists: Frozen }

export type FrozenEditions = {
  catalogueFor: (catalogueId: string) => LoadedCatalogue | null | undefined
  rulesFor: (catalogueId: string) => LoadedRules | null | undefined
}

/** Hashed, so the file names no list. */
export const frozenListKey = (saved: Pick<SavedList, 'kind' | 'id'>) =>
  createHash('sha256').update(`${saved.kind}:${saved.id}`).digest('hex').slice(0, 16)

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
    ({ entryId, models, wounds, modelLines, wargear, attachedTo, plannedStart, transportCapacity }) => ({
      entryId,
      models,
      wounds,
      // A line's wounds count apart from what the line is, so a gate can tell one from the other.
      modelLines: modelLines?.map(({ wounds: _wounds, ...line }) => line),
      lineWounds: modelLines?.map((line) => line.wounds ?? null),
      wargear,
      attachedTo,
      startsEmbarkedIn: plannedStart?.transportKey,
      transportCapacity,
      vsUnit: entryId === undefined ? undefined : fieldedVsUnitOf(loaded, saved.catalogueId, entryId),
    }),
  )
}

export function freezeLists(lists: readonly SavedList[], editions: FrozenEditions): FrozenFile {
  return {
    fields: FROZEN_FIELDS,
    lists: Object.fromEntries(lists.map((saved) => [frozenListKey(saved), frozenListUnits(saved, editions)])),
  }
}

/** A parsed frozen file, or one written before files named their fields: a bare map of list keys, which never holds `fields`. */
export function readFrozenFile(parsed: unknown): FrozenFile {
  const { fields, lists } = parsed as { fields?: unknown; lists?: Frozen }
  return Array.isArray(fields) && lists
    ? { fields: FROZEN_FIELDS.filter((field) => fields.includes(field)), lists }
    : { fields: UNMARKED_FIELDS, lists: parsed as Frozen }
}

export type FrozenComparison = {
  lists: number
  /** Lists that freeze the same units on both sides. */
  same: number
  missing: number
  added: number
  /** Lists only one side could price. */
  built: number
  unbuilt: number
  /** Fields one side never froze, so no list is checked on them: `same` holds only for the rest. */
  unchecked: FrozenField[]
  /** Each unit that changed in any list, by its VS Data ID, with what changed of it: `<faction>.<unit>: <field>, …`. */
  units: string[]
} & Record<FrozenField, number | null>

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Stands for a changed unit no VS Data record stands for: its own entry ID may come from a player's list, so it is never printed. */
const UNNAMED = 'a unit outside VS Data'

/** Units pair up by position, so where a list gained or lost one, only the units it holds more or fewer of are named. */
function changedUnits(was: readonly FrozenUnit[], now: readonly FrozenUnit[], checked: readonly FrozenField[]): [string, string][] {
  if (was.length === now.length) {
    return was.flatMap((unit, at) =>
      checked
        .filter((field) => !equal(unit[field], now[at]![field]))
        .map((field): [string, string] => [unit.vsUnit ?? now[at]!.vsUnit ?? UNNAMED, field]),
    )
  }
  const held = (units: readonly FrozenUnit[], name: string) => units.filter((unit) => (unit.vsUnit ?? UNNAMED) === name).length
  return [...new Set([...was, ...now].map((unit) => unit.vsUnit ?? UNNAMED))].flatMap((name): [string, string][] => {
    const change = held(now, name) - held(was, name)
    return change ? [[name, change < 0 ? 'missing' : 'added']] : []
  })
}

/** A list on one side only never counts as the same: a head run that drops a list must fail the gate, not shrink it. */
export function compareFrozen(beforeFile: FrozenFile, afterFile: FrozenFile): FrozenComparison {
  const { lists: before } = beforeFile
  const { lists: after } = afterFile
  const checked = FROZEN_FIELDS.filter((field) => beforeFile.fields.includes(field) && afterFile.fields.includes(field))
  const unchecked = FROZEN_FIELDS.filter((field) => !checked.includes(field))
  const counts: FrozenComparison = {
    lists: 0,
    same: 0,
    missing: 0,
    added: 0,
    built: 0,
    unbuilt: 0,
    unchecked,
    units: [],
    ...(Object.fromEntries(FROZEN_FIELDS.map((field) => [field, checked.includes(field) ? 0 : null])) as Record<
      FrozenField,
      number | null
    >),
  }
  const units = new Map<string, Set<string>>()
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
    const changed = checked.filter((field) => was.length !== now.length || was.some((unit, at) => !equal(unit[field], now[at]![field])))
    for (const field of changed) counts[field] = (counts[field] ?? 0) + 1
    if (!changed.length) counts.same++
    else for (const [unit, change] of changedUnits(was, now, checked)) units.set(unit, (units.get(unit) ?? new Set<string>()).add(change))
  }
  counts.units = [...units].map(([unit, changes]) => `${unit}: ${[...changes].toSorted().join(', ')}`).toSorted()
  return counts
}

/** The comparison's totals rather than changes; every other count names lists that changed, which a gate requires to be zero. */
const TOTALS = new Set(['lists', 'same'])

/** Prints to a public CI log, so its lines name only failing fields and VS Data IDs, never a count or a list. */
export function frozenGate(counts: FrozenComparison) {
  // Read from the counts, not a list of names, so a count added to the comparison fails the gate too.
  const failing = Object.entries(counts).flatMap(([field, count]) =>
    typeof count === 'number' && !TOTALS.has(field) && count > 0 ? [field] : [],
  )
  if (counts.unchecked.length) failing.push(`unchecked: ${counts.unchecked.join(', ')}`)
  if (!counts.lists) failing.push('no saved lists')
  return failing.length
    ? { failed: true, lines: ['frozen units change:', ...[...failing, ...counts.units].map((line) => `  ${line}`)] }
    : { failed: false, lines: ['every saved list freezes the same units'] }
}
