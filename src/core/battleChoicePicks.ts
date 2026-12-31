import { type ChoiceRuleLookup, exactChoiceName, sameChoiceRule } from './choiceRule'
import { z } from 'zod'
import { attachedUnits, standingAttachments } from './attachedUnits'

/** On a device or with an account; the oldest go first. */
export const BATTLE_CHOICE_SCOPE_LIMIT = 100

/** `roster:<id>` for a list, or `battle:<player>:<fielded at>` for a fielded list with no saved roster. */
export const battleChoiceScopeSchema = z.string().min(1).max(300)

const byRule = z.record(z.string().min(1).max(600), z.array(z.string().min(1).max(200)).max(10))

/** Unit picks are kept by place, only for the line-up they were picked in, so changing the units drops them rather than moving them. */
export const battleChoicePicksSchema = z.object({ army: byRule, lineUp: z.string().max(20_000), units: byRule })
export type BattleChoicePicks = z.infer<typeof battleChoicePicksSchema>

export const BATTLE_CHOICE_PICKS_MAX_LENGTH = 40_000

export const NO_BATTLE_CHOICE_PICKS: BattleChoicePicks = { army: {}, lineUp: '', units: {} }

type Placed = readonly { attachedTo?: number }[]
type Units = BattleChoicePicks['units']

/** `fielding` tells the same list's battles apart, and `changes` holds each place's `UnitState.destroyedSeqs`. */
export type PicksBattle = { fielded: Placed; fielding: number; changes: readonly (readonly number[] | undefined)[] }

const partsOf = (placed: Placed, pickIndex: number) =>
  attachedUnits(
    placed.map((pick, key) => ({ key, attachedTo: pick.attachedTo })),
    pickIndex,
  ).map(({ key }) => key)

const contains = (outer: readonly number[], inner: readonly number[]) => inner.every((place) => outer.includes(place))

/**
 * A key names the whole unit under any one of its places, or a part a loss cut from it as `[2,5]@<fielding>/<seq>:<rule>`; an older
 * `[2,5]:<rule>` names no fielding, so no battle reads it.
 */
function keptFor(
  key: string,
  whole: readonly number[],
  rule: ChoiceRuleLookup,
): { places: readonly number[]; fielding?: number; after: number } | undefined {
  const split = key.indexOf(':')
  if (split < 0) return undefined
  const name = key.slice(split + 1)
  const stored = name.startsWith('@') ? { rule: name, ruleRecord: name.slice(1) } : name
  if (!sameChoiceRule(stored, rule, exactChoiceName)) return undefined
  const head = key.slice(0, split)
  if (/^\d+$/.test(head)) return whole.includes(Number(head)) ? { places: whole, after: -1 } : undefined
  const part = /^\[(\d+(?:,\d+)*)\](?:@(\d+)\/(\d+))?$/.exec(head)
  const places = part?.[1]?.split(',').map(Number)
  if (!part || !places || !contains(whole, places)) return undefined
  return part[2] === undefined ? { places, after: -1 } : { places, fielding: Number(part[2]), after: Number(part[3]) }
}

type Shown = Map<number, { options: string[]; order: number }>

function newest(shown: Shown, group: readonly number[]) {
  let found: { options: string[]; order: number } | undefined
  for (const place of group) {
    const at = shown.get(place)
    if (at && (!found || at.order > found.order)) found = at
  }
  return found
}

/**
 * Replays picks among the unit's losses and returns: a pick sets every group its places stood in, and each loss or return settles every
 * group left standing on its newest pick, so a part cut off keeps what the unit showed and a returned unit takes the newest any part
 * made.
 */
function replayed(
  units: Units,
  whole: readonly number[],
  rule: ChoiceRuleLookup,
  battle: PicksBattle,
  picked: string[],
  from: number,
): Shown {
  const shown: Shown = new Map(whole.map((place) => [place, { options: picked, order: -1 }]))
  // Keys are newest last and the sort is stable, so picks made after the same change keep their order.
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
  // A pick follows the log rather than the screen, which can show a loss not yet recorded, so one made on a Leader while its Bodyguard's
  // loss was being sent is the whole unit's.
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

/** A pick made on any part of an Attached unit is the whole unit's, until a loss cuts it apart (`replayed`); a clear is an empty pick. */
export function unitPicksOf(units: Units, standing: Placed, pickIndex: number, rule: ChoiceRuleLookup, battle?: PicksBattle) {
  const whole = partsOf(battle?.fielded ?? standing, pickIndex)
  if (!whole.length) return undefined
  // Before the whole unit had a key of its own, a pick was kept under the first part's.
  const names =
    typeof rule === 'string' || !rule.ruleRecord ? [typeof rule === 'string' ? rule : rule.rule] : [`@${rule.ruleRecord}`, rule.rule]
  const [host, ...parts] = whole
  const keys = Object.keys(units)
  const latestAt = (place: number) => keys.findLast((key) => names.some((name) => key === `${place}:${name}`))
  const wholeKey = latestAt(host!) ?? parts.map(latestAt).find((key) => key && units[key]?.length)
  const picked = (wholeKey && units[wholeKey]) || []
  // A part's pick kept before the whole unit's is the older one.
  const from = wholeKey ? keys.indexOf(wholeKey) + 1 : 0
  const options = battle
    ? (newest(replayed(units, whole, rule, battle, picked, from), partsOf(standing, pickIndex))?.options ?? [])
    : picked
  return options.length ? options : undefined
}

/**
 * A pick for the whole unit replaces every part's; a cut-off part keeps its pick, even an empty one, keyed by the unit's newest loss or
 * return, and replaces only its own earlier pick after the same change.
 */
export function withUnitPicks(
  units: Units,
  standing: Placed,
  pickIndex: number,
  rule: ChoiceRuleLookup,
  options: string[],
  battle?: PicksBattle,
) {
  const whole = partsOf(battle?.fielded ?? standing, pickIndex)
  if (!whole.length) return units
  const group = battle ? partsOf(standing, pickIndex) : whole
  const name = typeof rule === 'string' ? rule : rule.ruleRecord ? `@${rule.ruleRecord}` : rule.rule
  if (!battle || group.length === whole.length) {
    const next = Object.fromEntries(Object.entries(units).filter(([key]) => !keptFor(key, whole, rule)))
    return options.length ? { ...next, [`${whole[0]}:${name}`]: options } : next
  }
  const after = Math.max(0, ...whole.flatMap((place) => battle.changes[place] ?? []))
  const part = `[${[...group].sort((a, b) => a - b).join(',')}]@${battle.fielding}/${after}`
  const own = `${part}:${name}`
  const legacy = typeof rule === 'string' ? own : `${part}:${rule.rule}`
  // Written last, which is how a reader tells which of two picks is newer.
  const next = Object.fromEntries(Object.entries(units).filter(([key]) => key !== own && key !== legacy))
  return { ...next, [own]: options }
}
