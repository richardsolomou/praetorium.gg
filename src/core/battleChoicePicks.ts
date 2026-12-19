import { z } from 'zod'
import { attachedUnits, standingAttachments } from './attachedUnits'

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

/**
 * The battle a list's picks are read and kept in: the list as fielded, which fielding of it this is, so the same list
 * fielded in another battle keeps its parts' picks apart, and for each place of the list the seqs of the commands that
 * destroyed it or brought it back, oldest first, as the battle's log orders them (`UnitState.destroyedSeqs`).
 */
export type PicksBattle = { fielded: Placed; fielding: number; changes: readonly (readonly number[] | undefined)[] }

/** Every place the Attached unit at `pickIndex` is kept in, its host first. */
const partsOf = (placed: Placed, pickIndex: number) =>
  attachedUnits(
    placed.map((pick, key) => ({ key, attachedTo: pick.attachedTo })),
    pickIndex,
  ).map(({ key }) => key)

const contains = (outer: readonly number[], inner: readonly number[]) => inner.every((place) => outer.includes(place))

/**
 * What a stored key keeps a pick for under `rule` on the unit as fielded at `whole`: the whole unit, under any one of
 * its places, as every pick outside a battle is; or a part a loss cut from it, as `[2,5]@<fielding>/<seq>:<rule>`, in
 * one fielding and after the loss or return logged at `seq`. A part kept before picks followed the battle's log, as
 * `[2,5]:<rule>`, names no fielding, so no battle reads it.
 */
function keptFor(
  key: string,
  whole: readonly number[],
  rule: string,
): { places: readonly number[]; fielding?: number; after: number } | undefined {
  const suffix = `:${rule}`
  if (!key.endsWith(suffix)) return undefined
  const head = key.slice(0, -suffix.length)
  if (/^\d+$/.test(head)) return whole.includes(Number(head)) ? { places: whole, after: -1 } : undefined
  const part = /^\[(\d+(?:,\d+)*)\](?:@(\d+)\/(\d+))?$/.exec(head)
  const places = part?.[1]?.split(',').map(Number)
  if (!part || !places || !contains(whole, places)) return undefined
  return part[2] === undefined ? { places, after: -1 } : { places, fielding: Number(part[2]), after: Number(part[3]) }
}

type Shown = Map<number, { options: string[]; order: number }>

/** The newest pick among `group`'s places. */
function newest(shown: Shown, group: readonly number[]) {
  let found: { options: string[]; order: number } | undefined
  for (const place of group) {
    const at = shown.get(place)
    if (at && (!found || at.order > found.order)) found = at
  }
  return found
}

/**
 * Each place's pick as the battle's log orders picks among the unit's losses and returns. The unit starts from its
 * whole pick; a pick sets every group its places stood in as the log stood when it was made; and each loss or return
 * settles every group it leaves standing on the newest pick among the group's places. So a part cut off starts from
 * what its unit showed at that moment and keeps its own picks after, and a unit brought back shows the newest pick any
 * of its parts made, which it hands on if it is cut apart again. A place that falls keeps the pick it had, for when it
 * stands again.
 */
function replayed(units: Units, whole: readonly number[], rule: string, battle: PicksBattle, picked: string[], from: number): Shown {
  const shown: Shown = new Map(whole.map((place) => [place, { options: picked, order: -1 }]))
  // Keys are newest last, and the sort is stable, so picks made after the same change keep the order they were made in.
  const picks = Object.entries(units)
    .slice(from)
    .flatMap(([key, options]) => {
      const kept = keptFor(key, whole, rule)
      return kept?.fielding === battle.fielding ? [{ ...kept, options }] : []
    })
    .sort((a, b) => a.after - b.after)
  let stands = (_index: number) => true
  let placed = battle.fielded
  let made = 0
  // A pick follows the log rather than the screen it was made on, which can show a loss not yet recorded: so a pick
  // made on a Leader while its Bodyguard's loss was still being sent is the whole unit's, as the log had it whole.
  const pickBefore = (seq: number) => {
    for (; made < picks.length && picks[made]!.after < seq; made++) {
      const pick = { options: picks[made]!.options, order: made }
      for (const place of picks[made]!.places)
        for (const member of stands(place) ? partsOf(placed, place) : [place]) shown.set(member, pick)
    }
  }
  const changes = [...new Set(whole.flatMap((place) => battle.changes[place] ?? []))].sort((a, b) => a - b)
  for (const seq of changes) {
    pickBefore(seq)
    stands = (index: number) => (battle.changes[index] ?? []).filter((at) => at <= seq).length % 2 === 0
    placed = standingAttachments(battle.fielded, stands)
    for (const place of whole) {
      if (!stands(place)) continue
      const group = partsOf(placed, place)
      const settled = newest(shown, group)
      if (settled) for (const member of group) shown.set(member, settled)
    }
  }
  pickBefore(Infinity)
  return shown
}

/**
 * The options picked for a rule on the unit at `pickIndex`, with `standing` placing the list as it stands. Outside a
 * battle that is the list itself; in one, a loss cuts the unit's attachments.
 *
 * An Attached unit is one unit, so a pick made on any part of it is the whole unit's. Once a loss cuts it apart, each
 * group reads its places' picks as the battle's log orders them among the unit's losses and returns (`replayed`). A
 * clear is an empty pick.
 */
export function unitPicksOf(units: Units, standing: Placed, pickIndex: number, rule: string, battle?: PicksBattle) {
  const whole = partsOf(battle?.fielded ?? standing, pickIndex)
  if (!whole.length) return undefined
  // The whole unit's own key first, then, as before it had one, the first pick kept under one of its parts.
  const [hostKey, ...partKeys] = whole.map((place) => `${place}:${rule}`)
  const wholeKey = units[hostKey!] ? hostKey : partKeys.find((key) => units[key]?.length)
  const picked = (wholeKey && units[wholeKey]) || []
  // Every writer puts its key last, so a part's pick kept before the whole unit's is older than it: a client from
  // before part picks followed the log keeps them when it picks for the whole unit, and its pick replaces them.
  const from = wholeKey ? Object.keys(units).indexOf(wholeKey) + 1 : 0
  const options = battle
    ? (newest(replayed(units, whole, rule, battle, picked, from), partsOf(standing, pickIndex))?.options ?? [])
    : picked
  return options.length ? options : undefined
}

/**
 * `units` with the options for a rule on the unit at `pickIndex` set for its Attached unit as it stands, or cleared when
 * none. A pick for the whole unit is newer than any its parts kept, so it replaces them all, and a clear of it leaves
 * nothing. A part cut from it keeps its pick, even a clear as an empty pick, after the unit's newest loss or return,
 * so the battle's log places it among them; it replaces only its own earlier pick after the same change, so the list's
 * part picks in another battle, and those a client from before picks followed the log reads, stay.
 */
export function withUnitPicks(units: Units, standing: Placed, pickIndex: number, rule: string, options: string[], battle?: PicksBattle) {
  const whole = partsOf(battle?.fielded ?? standing, pickIndex)
  if (!whole.length) return units
  const group = battle ? partsOf(standing, pickIndex) : whole
  if (!battle || group.length === whole.length) {
    const next = Object.fromEntries(Object.entries(units).filter(([key]) => !keptFor(key, whole, rule)))
    return options.length ? { ...next, [`${whole[0]}:${rule}`]: options } : next
  }
  const after = Math.max(0, ...whole.flatMap((place) => battle.changes[place] ?? []))
  const own = `[${[...group].sort((a, b) => a - b).join(',')}]@${battle.fielding}/${after}:${rule}`
  // Its own key goes last, as every writer's does, which is how a reader tells which of two picks is newer.
  const next = Object.fromEntries(Object.entries(units).filter(([key]) => key !== own))
  return { ...next, [own]: options }
}
