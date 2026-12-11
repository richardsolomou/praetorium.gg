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

/** Every place the Attached unit at `pickIndex` is kept in, its host first. */
const partsOf = (placed: Placed, pickIndex: number) =>
  attachedUnits(
    placed.map((pick, key) => ({ key, attachedTo: pick.attachedTo })),
    pickIndex,
  ).map(({ key }) => key)

const keyOf = (place: number, rule: string) => `${place}:${rule}`

/**
 * The first pick kept under any part of an Attached unit: an Attached unit is one unit, so a pick made on any part of it is
 * the whole unit's. A pick kept under another part still reads, until the unit is picked again.
 */
const firstPick = (units: BattleChoicePicks['units'], parts: readonly number[], rule: string) =>
  parts.map((place) => units[keyOf(place, rule)]).find((options) => options?.length)

/**
 * The options picked for a rule on the unit at `pickIndex`. `fielded` places the list as fielded and `standing` as the
 * battle stands, where a fallen unit cuts its attachments; outside a battle they are the same. A Leader cut from its
 * Bodyguard keeps the pick the whole unit had, under the fielded host, until it is picked on its own.
 */
export function unitPicksOf(units: BattleChoicePicks['units'], fielded: Placed, standing: Placed, pickIndex: number, rule: string) {
  const own = partsOf(standing, pickIndex)
  const [host] = partsOf(fielded, pickIndex)
  const picked = firstPick(units, own, rule)
  return picked || own[0] === host ? picked : firstPick(units, [host!], rule)
}

/**
 * `units` with the options for a rule on the unit at `pickIndex` set for its Attached unit as it stands, or cleared when
 * none. The first pick a part cut from its fallen host makes gives every other part cut from it the whole unit's pick under
 * its own key, then drops the host's: so two Leaders whose Bodyguard falls each keep the unit's pick until they change it,
 * a clear stays clear rather than reading the host's again, and the Bodyguard brought back reads what they picked since.
 */
export function withUnitPicks(
  units: BattleChoicePicks['units'],
  fielded: Placed,
  standing: Placed,
  pickIndex: number,
  rule: string,
  options: string[],
) {
  const own = partsOf(standing, pickIndex)
  const [host] = partsOf(fielded, pickIndex)
  const next = { ...units }
  if (host !== undefined && own[0] !== host && partsOf(standing, host).length === 1) {
    const whole = units[keyOf(host, rule)]
    const others = new Set(partsOf(fielded, pickIndex).map((place) => partsOf(standing, place)[0]!))
    for (const other of others) {
      if (other === host || other === own[0] || !whole?.length || firstPick(units, partsOf(standing, other), rule)) continue
      next[keyOf(other, rule)] = whole
    }
    delete next[keyOf(host, rule)]
  }
  for (const place of own) delete next[keyOf(place, rule)]
  return options.length && own[0] !== undefined ? { ...next, [keyOf(own[0], rule)]: options } : next
}
