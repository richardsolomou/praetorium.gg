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
 * the whole unit's. A pick kept under another part still reads, until the unit is picked again. An empty pick is a clear
 * made while a loss cut the unit apart: it reads as cleared, and outlasts the loss rather than letting another part's
 * pick through.
 */
const firstPick = (units: BattleChoicePicks['units'], parts: readonly number[], rule: string) =>
  parts.map((place) => units[keyOf(place, rule)]).find((options) => options !== undefined)

/**
 * The options picked for a rule on the unit at `pickIndex`. `fielded` places the list as fielded and `standing` as the
 * battle stands, where a fallen unit cuts its attachments; outside a battle they are the same. A part cut from its unit
 * reads the whole unit's pick until a part of that unit picks again.
 */
export function unitPicksOf(units: BattleChoicePicks['units'], fielded: Placed, standing: Placed, pickIndex: number, rule: string) {
  const own = partsOf(standing, pickIndex)
  const whole = partsOf(fielded, pickIndex)
  const picked = firstPick(units, own, rule) ?? (own[0] === whole[0] ? undefined : firstPick(units, whole, rule))
  return picked?.length ? picked : undefined
}

/**
 * `units` with the options for a rule on the unit at `pickIndex` set for its Attached unit as it stands, or cleared when
 * none. While a loss has cut the unit apart, the first pick any part makes first gives every other part the whole unit's
 * pick, or an empty one, under its own key, so each keeps what it had, and a clear is kept as an empty pick. A host left
 * alone gives up its key, so the unit brought back reads what its parts picked since rather than the pick from before the
 * loss.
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
  const whole = partsOf(fielded, pickIndex)
  const [host] = whole
  const next = { ...units }
  if (host !== undefined && own.length < whole.length) {
    const inherited = firstPick(units, whole, rule) ?? []
    const hostAlone = partsOf(standing, host).length === 1
    for (const other of new Set(whole.map((place) => partsOf(standing, place)[0]!))) {
      if (own.includes(other) || (other === host && hostAlone) || firstPick(units, partsOf(standing, other), rule)) continue
      next[keyOf(other, rule)] = inherited
    }
    if (hostAlone && !own.includes(host)) delete next[keyOf(host, rule)]
  }
  for (const place of own) delete next[keyOf(place, rule)]
  if (own[0] === undefined) return next
  if (options.length) next[keyOf(own[0], rule)] = options
  // A clear made while the unit is cut apart is kept, so neither a part's later pick nor the unit brought back undoes it.
  else if (own.length < whole.length) next[keyOf(own[0], rule)] = []
  return next
}
