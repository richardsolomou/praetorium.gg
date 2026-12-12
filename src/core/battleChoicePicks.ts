import { z } from 'zod'
import { attachedUnits } from './attachedUnits'

/** How many lists and battles a player's in-battle picks are kept for, on a device or with their account; the oldest go first. */
export const BATTLE_CHOICE_SCOPE_LIMIT = 100

/** Whose picks these are: `roster:<id>` for a list, or `battle:<player>:<fielded at>` for a fielded list with no saved roster. */
export const battleChoiceScopeSchema = z.string().min(1).max(300)

const byRule = z.record(z.string().min(1).max(600), z.array(z.string().min(1).max(200)).max(10))

/**
 * The options a player picked for a list or a battle: the army-wide ones by rule, and each unit's by its place and rule,
 * kept only for the line-up they were picked in so adding, removing or moving a unit drops them rather than moving them.
 */
export const battleChoicePicksSchema = z.object({ army: byRule, lineUp: z.string().max(20_000), units: byRule })
export type BattleChoicePicks = z.infer<typeof battleChoicePicksSchema>

export const BATTLE_CHOICE_PICKS_MAX_LENGTH = 40_000

export const NO_BATTLE_CHOICE_PICKS: BattleChoicePicks = { army: {}, lineUp: '', units: {} }

type Placed = readonly { attachedTo?: number }[]
type Units = BattleChoicePicks['units']

/** Every place the Attached unit at `pickIndex` is kept in, its host first. */
const partsOf = (placed: Placed, pickIndex: number) =>
  attachedUnits(
    placed.map((pick, key) => ({ key, attachedTo: pick.attachedTo })),
    pickIndex,
  ).map(({ key }) => key)

const contains = (outer: readonly number[], inner: readonly number[]) => inner.every((place) => outer.includes(place))

/**
 * Where a group of an Attached unit keeps its pick for a rule. The whole unit as fielded keeps it under its host, as it
 * always has outside a battle; a group a loss cut from it keeps it under every place the group holds, as `[2,5]:<rule>`.
 */
const groupKey = (whole: readonly number[], group: readonly number[], rule: string) =>
  group.length === whole.length ? `${whole[0]}:${rule}` : `[${[...group].sort((a, b) => a - b).join(',')}]:${rule}`

/** The group of the unit as fielded that a stored key keeps a pick for under `rule`, if any. */
function keptFor(key: string, whole: readonly number[], rule: string): readonly number[] | undefined {
  const suffix = `:${rule}`
  if (!key.endsWith(suffix)) return undefined
  const head = key.slice(0, -suffix.length)
  // A pick kept under any one place is the whole unit's, as one made before picks followed the unit's losses.
  if (/^\d+$/.test(head)) return whole.includes(Number(head)) ? whole : undefined
  const group = /^\[(\d+(?:,\d+)*)\]$/.exec(head)?.[1]?.split(',').map(Number)
  return group && contains(whole, group) ? group : undefined
}

/**
 * The options picked for a rule on the unit at `pickIndex`. `fielded` places the list as fielded and `standing` as the
 * battle stands, where a loss cuts the unit's attachments; outside a battle they are the same.
 *
 * An Attached unit is one unit, so a pick made on any part of it is the whole unit's. A group a loss cut from it reads the
 * newest pick made on it, on any group it was cut from, or on any group cut from it: so each Leader left by a fallen
 * Bodyguard starts from the unit's pick and keeps its own after, a clear made after one Leader fell outlasts the
 * Bodyguard's fall, and a loss undone gives the unit back the newest pick its parts made meanwhile. Keys are newest last:
 * a write moves its key to the end, and the picks are stored as JSON text, which keeps that order. A clear is an empty pick.
 */
export function unitPicksOf(units: Units, fielded: Placed, standing: Placed, pickIndex: number, rule: string) {
  const whole = partsOf(fielded, pickIndex)
  const group = partsOf(standing, pickIndex)
  if (!whole.length) return undefined
  // The whole unit's own key first, then, as before it had one, the first pick kept under one of its parts.
  const [hostKey, ...partKeys] = whole.map((place) => `${place}:${rule}`)
  const wholeKey = units[hostKey!] ? hostKey : partKeys.find((key) => units[key]?.length)
  let newest: string[] | undefined
  for (const [key, options] of Object.entries(units)) {
    const kept = keptFor(key, whole, rule)
    if (!kept || (kept === whole ? key !== wholeKey : !contains(kept, group) && !contains(group, kept))) continue
    newest = options
  }
  return newest?.length ? newest : undefined
}

/**
 * `units` with the options for a rule on the unit at `pickIndex` set for its Attached unit as it stands, or cleared when
 * none. A pick for the whole unit is newer than any its parts kept, so it replaces them all, and a clear of it leaves
 * nothing; a part cut from it keeps even a clear, as an empty pick, so the unit's older pick never comes back to it.
 */
export function withUnitPicks(units: Units, fielded: Placed, standing: Placed, pickIndex: number, rule: string, options: string[]) {
  const whole = partsOf(fielded, pickIndex)
  const group = partsOf(standing, pickIndex)
  if (!whole.length) return units
  const own = groupKey(whole, group, rule)
  const isWhole = group.length === whole.length
  const next = Object.fromEntries(Object.entries(units).filter(([key]) => key !== own && !(isWhole && keptFor(key, whole, rule))))
  return options.length || !isWhole ? { ...next, [own]: options } : next
}
