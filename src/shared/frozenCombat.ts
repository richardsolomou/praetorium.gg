import { attachmentHost, standingAttachments } from '../core/attachedUnits'
import { byId, groupBy } from '../core/collections'
import { combatTextKey } from '../core/combatRuleCompiler'
import type { CombatRule } from '../core/combatRules'
import type { FrozenCombat } from '../core/commands'
import type { Datasheet } from '../core/datasheet'
import { datasheetCharacteristicKind, defendingSheet } from '../core/datasheetStructure'
import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from './catalogueIndex'
import { foughtDatasheetCombatant, rosterProjectionCache } from './rosterCombatRules'
import { foughtList } from './rosterDetachments'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import type { LoadedRules } from './rules'
import { FROZEN_ARMY_BYTES, frozenCombatBytes } from './frozenCombatBudget'

/** A unit as the simulator reads it in a battle, without the catalogue-wide weapon ability rules its sheet explains. */
export type FrozenCombatant = Omit<NonNullable<ReturnType<typeof foughtDatasheetCombatant>>, 'weaponAbilityRules'>
type FieldedRoster = { catalogueId: string; detachmentIds: string[]; picks: RosterPick[] }

/** A group past this many members, or a list past this many projections, is not frozen, which bounds the work fielding does. */
const MOST_GROUP_MEMBERS = 4
const MOST_PROJECTIONS = 1_000
/**
 * How far a freeze may go: its list's units, how long it may take, and whether a unit with no projection freezes as none
 * (`unavailable`) rather than refusing the list.
 */
export type FreezeLimits = { picks: number; ms: number; unavailable?: true; stopping?: AbortSignal }
/**
 * Fielding's limits, an occasional click: a list past 30 units is not frozen, since its first projection reads every other
 * unit's abilities in one step no deadline can cut short, about a second at this size, and more past it; and fielding
 * waits two seconds on a freeze, the largest real armies taking over a second, before it fields the list without one.
 */
export const FIELDING_FREEZE: FreezeLimits = { picks: 30, ms: 2_000 }
/** The background freeze's limits, after the list is fielded and off the click (`combatFreezeQueue`): no unit cap, and a minute. */
export const BACKGROUND_FREEZE: FreezeLimits = { picks: Infinity, ms: 60_000 }
/**
 * The backfill's limits (`combatFreezeBackfill`): the background freeze's, with a unit no catalogue builds today, as a
 * retired datasheet, frozen as none, since the backfill checks each unit's read against today's, which has none either.
 */
export const BACKFILL_FREEZE: FreezeLimits = { ...BACKGROUND_FREEZE, unavailable: true }

/** Why a list takes no freeze, which fielding logs and fields the list without one. */
export class FreezeRefused extends Error {}

/** Each attached group of the list by its host, its members in list order, as `attachmentHost` places them. */
const groupsOf = (picks: readonly RosterPick[]) =>
  groupBy(
    picks.map((_, index) => index),
    (index) => attachmentHost(picks, index),
  )
const unitKey = (pickIndex: number, standing: readonly number[]) => `${pickIndex}:${standing.join(',')}`
/**
 * A squad apart from every unit that joined it while they still stand, as the half of a split one its Leader isn't with:
 * their rules for other units reach it, which its projection with them fallen (`unitKey`) leaves out.
 */
const apartKey = (pickIndex: number) => `${pickIndex}:apart`

/**
 * What a sheet shows beyond what combat reads, as its composition, wargear options, costs and who may join it: a frozen
 * unit keeps only what the simulator fights with, so a battle's log carries no more of the catalogue than it needs. It
 * always holds `bearerLines` and `woundsCredits`, so a read tells it from a freeze made before sheets held them
 * (`withFrozenWoundsRead`).
 */
const combatSheet = (sheet: Datasheet): Datasheet => ({
  ...sheet,
  bearerLines: sheet.bearerLines ?? {},
  woundsCredits: 'line',
  referenceRoute: null,
  composition: [],
  loadout: null,
  wargearOptions: [],
  wargearGroups: undefined,
  removedAbilities: undefined,
  baseSize: null,
  transport: null,
  costs: [],
  attachments: [],
  leaders: [],
  supporters: [],
})
const combatOnly = (combatant: FrozenCombatant): FrozenCombatant => ({
  ...combatant,
  selected: combatSheet(combatant.selected),
  companions: combatant.companions.map((member) => ({ ...member, selected: combatSheet(member.selected) })),
  attachmentOptions: [],
  attachmentReplacements: {},
})

/**
 * A unit of the simulator's catalogue read as a freeze of it keeps it: without the weapon ability rules its sheet explains
 * and the sheet fields combat never reads. A backfill compares a freeze's read against it (`combatFreezeBackfill`).
 */
export function asFrozenRead({
  weaponAbilityRules: _rules,
  ...combatant
}: Omit<FrozenCombatant, 'battleChoiceAllowances'> & { weaponAbilityRules?: unknown }) {
  // The catalogue read carries no battle choice allowances, which only a single datasheet's read adds; `combatOnly` keeps
  // what it is given of them, so the read stays without.
  return combatOnly(combatant as FrozenCombatant) as Omit<FrozenCombatant, 'battleChoiceAllowances'>
}

// Rules, abilities and weapon lines recur across a list's units and their groups' variants, so any object or array
// whose JSON passes this many characters is stored once in the table and referenced by its index. Each entry and unit is
// kept as its JSON text, which every reader of a command serializes as it is.
const INTERNED = 64
const REFERENCE = '$'
const isReference = (value: unknown): value is { [REFERENCE]: number } =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).join() === REFERENCE

/**
 * Freezes what the simulator reads of every unit of a fielded list: for each attached group under every set of its
 * members still standing, each standing member as `datasheetCombatant` projects it once the battle has cut the fallen
 * from their units (`standingAttachments`), as a battle asks once a member is destroyed or off the battlefield. What
 * other units bring is marked with the picks that bring it, so a read leaves it out once they fall. `decorate` adds what
 * the server joins to a projection, as VS Data's saves.
 *
 * A freeze is whole or none: it throws `FreezeRefused` for a unit it cannot project, unless `limits.unavailable` freezes
 * that unit as none, for a group with a member that could not be loaded, a group or list too large to project every set of, a list past `limits.picks` units, and as soon as it passes `FROZEN_ARMY_BYTES` or takes longer than
 * `limits.ms`, so fielding never waits on a projection it would refuse.
 */
export function frozenCombatIn(...args: Parameters<typeof frozenCombatSteps>): FrozenCombat {
  const steps = frozenCombatSteps(...args)
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/**
 * How long a freeze off the click rests after each step, which takes up to 20 ms. A request needs a dozen or more turns of
 * the event loop, one for each query, so giving way for one turn a step held a press for nearly as long as the freeze ran.
 */
const TURN_REST_MS = 16

/**
 * `frozenCombatIn`, giving way to the server's other work before each list cut and each projection, for a freeze that runs
 * off the player's click (`combatFreezeQueue`) and must not hold up their requests.
 */
export async function frozenCombatInTurns(...args: Parameters<typeof frozenCombatSteps>): Promise<FrozenCombat> {
  const steps = frozenCombatSteps(...args)
  const stopping = args[4]?.stopping
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
    // A server that is stopping answers no more requests, and has two seconds to finish what waits.
    await new Promise((resolve) => setTimeout(resolve, stopping?.aborted ? 0 : TURN_REST_MS))
  }
}

/** The freeze `frozenCombatIn` takes, a step at a time: it yields before each list cut it prepares and each projection. */
function* frozenCombatSteps(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  stored: FieldedRoster,
  decorate: (combatant: FrozenCombatant) => FrozenCombatant = (combatant) => combatant,
  limits: FreezeLimits = FIELDING_FREEZE,
  /** The squads a transport of the list can split (`splittablePicks`), each frozen apart from its Leader too. */
  splittable: readonly number[] = [],
): Generator<void, FrozenCombat> {
  const budgetMs = limits.ms
  const deadline = performance.now() + budgetMs
  // Filtered to the Detachments the list buys once, so each projection reuses the selections prepared from it.
  const roster = foughtList(loaded, stored)
  if (roster.picks.length > limits.picks) throw new FreezeRefused(`the list holds more than ${limits.picks} units`)
  const groups = [...groupsOf(roster.picks).values()]
  if (groups.some((members) => members.length > MOST_GROUP_MEMBERS))
    throw new FreezeRefused(`a group holds more than ${MOST_GROUP_MEMBERS} units`)
  const projections = groups.reduce((total, members) => total + members.length * 2 ** (members.length - 1), 0)
  if (projections > MOST_PROJECTIONS) throw new FreezeRefused(`the list needs ${projections} projections`)
  const table: string[] = []
  const indexes = new Map<string, number>()
  // What the freeze takes so far, as `frozenCombatBytes` counts it near enough to stop once it is past the budget.
  let bytes = 0
  const encoder = new TextEncoder()
  const taken = (json: string) => {
    bytes += encoder.encode(json).length
    if (bytes > FROZEN_ARMY_BYTES) throw new FreezeRefused(`the freeze passes ${FROZEN_ARMY_BYTES} bytes`)
  }
  const intern = (value: unknown): unknown => {
    if (!value || typeof value !== 'object') return value
    const inner = Array.isArray(value)
      ? value.map(intern)
      : Object.fromEntries(Object.entries(value).flatMap(([key, item]) => (item === undefined ? [] : [[key, intern(item)]])))
    const json = JSON.stringify(inner)
    if (json.length < INTERNED) return inner
    let index = indexes.get(json)
    if (index === undefined) {
      taken(json)
      index = table.push(json) - 1
      indexes.set(json, index)
    }
    return { [REFERENCE]: index }
  }
  const cache = rosterProjectionCache()
  // A list's selections are built once for each way the battle can cut its attachments, which most sets share.
  const preparedByCut = new Map<string, ReturnType<typeof rosterDatasheetSelections>>()
  const units: FrozenCombat['units'] = {}
  const unavailable: string[] = []
  for (const members of groups)
    for (let set = 1; set < 1 << members.length; set++) {
      const standing = members.filter((_, at) => set & (1 << at))
      const inactivePicks = members.filter((_, at) => !(set & (1 << at)))
      const fielded = { ...roster, picks: standingAttachments(roster.picks, (index) => !inactivePicks.includes(index)) }
      const cut = fielded.picks.map((pick) => pick.attachedTo ?? '').join()
      let prepared = preparedByCut.get(cut)
      if (!prepared) {
        yield
        if (performance.now() > deadline) throw new FreezeRefused(`the freeze takes longer than ${budgetMs} ms`)
        prepared = rosterDatasheetSelections(loaded, fielded)
        preparedByCut.set(cut, prepared)
      }
      for (const pickIndex of standing) {
        yield
        if (performance.now() > deadline) throw new FreezeRefused(`the freeze takes longer than ${budgetMs} ms`)
        const projected = foughtDatasheetCombatant(loaded, rules, { ...fielded, pickIndex, inactivePicks }, prepared, {
          attachmentChoices: false,
          cache,
          sourcePicks: true,
        })
        if (!projected && limits.unavailable) {
          unavailable.push(unitKey(pickIndex, standing))
          continue
        }
        if (!projected) throw new FreezeRefused(`pick ${pickIndex} has no projection`)
        if (projected.attachmentErrors.some((error) => 'unloaded' in error && error.unloaded))
          throw new FreezeRefused(`pick ${pickIndex} has a member that could not be loaded`)
        const { weaponAbilityRules: _rules, ...combatant } = projected
        const unit = JSON.stringify(intern(combatOnly(decorate(combatant))))
        taken(unit)
        units[unitKey(pickIndex, standing)] = unit
      }
    }
  const frozen = { table, units, ...(unavailable.length ? { unavailable } : {}) }
  const total = frozenCombatBytes(frozen)
  if (total > FROZEN_ARMY_BYTES) throw new FreezeRefused(`the freeze takes ${total} bytes`)
  // Kept only while the budget and the deadline allow: a squad left out reads the catalogue once it is split, where refusing
  // the freeze over it would leave the whole army to the catalogue.
  for (const pickIndex of splittable) {
    if ((groupsOf(roster.picks).get(pickIndex)?.length ?? 0) < 2) continue
    yield
    if (performance.now() > deadline) break
    const fielded = {
      ...roster,
      picks: roster.picks.map((pick) => (pick.attachedTo === pickIndex ? { ...pick, attachedTo: undefined } : pick)),
    }
    const projected = foughtDatasheetCombatant(
      loaded,
      rules,
      { ...fielded, pickIndex, inactivePicks: [] },
      rosterDatasheetSelections(loaded, fielded),
      { attachmentChoices: false, cache, sourcePicks: true },
    )
    if (!projected) continue
    const { weaponAbilityRules: _rules, ...combatant } = projected
    const held = table.length
    const before = bytes
    try {
      units[apartKey(pickIndex)] = JSON.stringify(intern(combatOnly(decorate(combatant))))
      if (frozenCombatBytes(frozen) > FROZEN_ARMY_BYTES) throw new FreezeRefused('the squad apart passes the budget')
    } catch (error) {
      if (!(error instanceof FreezeRefused)) throw error
      delete units[apartKey(pickIndex)]
      for (const json of table.splice(held)) indexes.delete(json)
      bytes = before
      break
    }
  }
  return frozen
}

type Sourced = { sourcePicks?: number[] }
const stands = (inactivePicks: readonly number[]) => (rule: Sourced) =>
  !rule.sourcePicks || rule.sourcePicks.some((index) => !inactivePicks.includes(index))
/**
 * A member as a live read gives it while `inactivePicks` are gone: each copy of a rule only fallen units bring is left
 * out, then one copy of each is kept as `rosterCombatRules` keeps it (the last by ID), so a fallen unit's copy gives way
 * to a standing one's. A battle frozen before the simulator stopped projecting recovery (#3958) holds a `recovery` no
 * reader uses, left out so its read is a new freeze's.
 */
const withoutFallen = <T extends { rules: CombatRule[] }>(member: T, inactivePicks: readonly number[]): T => {
  const { recovery: _unused, ...rest } = member as T & { recovery?: unknown }
  const rules = [...byId(member.rules.filter(stands(inactivePicks))).values()].map(({ sourcePicks: _picks, ...rule }) => rule)
  return { ...rest, rules } as T
}

/** Whether any of a rule's readings changes Wounds, the only changes a line can print in its Wounds. */
const changesWounds = ({ reading }: CombatRule) =>
  [...(reading?.compiled?.choices ?? []), ...(reading?.legacy ?? [])].some((choice) =>
    choice.effects.some((effect) => effect.wounds !== undefined || effect.unitStat?.kind === 'wounds'),
  )

/**
 * A member frozen before bearers read their own line's Wounds credits, which reads a credit any of its lines holds for
 * every bearer (`woundsCredits`); and one frozen before sheets held `bearerLines`, with the rules whose Wounds change its
 * lines printed as the battle read them when it was fielded: those a line's name holds, for every model
 * (`frozenPrintedWounds`). Either fights as it was fielded. The names are matched here, once, on what that freeze holds;
 * the simulator reads no line's name.
 */
const withFrozenWoundsRead = <T extends { selected: Datasheet; rules: CombatRule[] }>(stored: T): T => {
  if (stored.selected.woundsCredits) return stored
  const member = { ...stored, selected: { ...stored.selected, woundsCredits: 'unit' as const } }
  if (member.selected.bearerLines) return member
  const lines = defendingSheet(member.selected).profiles.flatMap((profile) =>
    profile.values.some((value) => datasheetCharacteristicKind(value.name) === 'wounds') ? [combatTextKey(profile.name)] : [],
  )
  const printed = member.rules.filter(
    (rule) =>
      changesWounds(rule) &&
      [rule.name, ...(rule.appliedAs ?? [])].some((name) => lines.some((line) => line.includes(combatTextKey(name)))),
  )
  // With none, the unit's lines' credits decide alone, as they did then.
  if (!printed.length) return member
  return { ...member, selected: { ...member.selected, frozenPrintedWounds: [...new Set(printed.map((rule) => rule.name))] } }
}

/**
 * The frozen units at `pickIndices` with `inactivePicks` gone, null for one the freeze holds as unavailable, or null
 * where the freeze holds any of them in no such set, which the caller reads from the catalogue. `asked` gives the picks a
 * battle asks with, whose `attachedTo` leaves out what a split squad's half isn't joined by while it stands, and the squads
 * the battle split: only one of those reads apart from a standing Leader (`apartKey`).
 */
export function frozenCombatants(
  frozen: FrozenCombat,
  picks: readonly RosterPick[],
  pickIndices: readonly number[],
  inactivePicks: readonly number[],
  asked?: { picks: readonly { attachedTo?: number }[]; split: readonly number[] },
): (FrozenCombatant | null)[] | null {
  const expanded = new Map<number, unknown>()
  const expand = (value: unknown): unknown => {
    if (isReference(value)) {
      const index = value[REFERENCE]
      if (!expanded.has(index)) expanded.set(index, expand(JSON.parse(frozen.table[index] ?? 'null')))
      return expanded.get(index)
    }
    if (!value || typeof value !== 'object') return value
    return Array.isArray(value) ? value.map(expand) : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expand(item)]))
  }
  const groups = groupsOf(picks)
  const unavailable = new Set(frozen.unavailable)
  const read: (FrozenCombatant | null | undefined)[] = pickIndices.map((pickIndex) => {
    const host = attachmentHost(picks, pickIndex)
    const members = groups.get(host) ?? []
    const standing = members.filter((index) => !inactivePicks.includes(index))
    const apart = asked?.split.includes(host)
      ? standing.filter(
          (index) => asked.picks[index]?.attachedTo === undefined && picks[index]!.attachedTo === host && standing.includes(host),
        )
      : []
    // A half with some of its attached units, or one of those left alone, is a set the freeze holds no projection of.
    if (apart.length && (pickIndex !== host || apart.length < standing.filter((index) => picks[index]!.attachedTo === host).length))
      return undefined
    const key = apart.length ? apartKey(pickIndex) : unitKey(pickIndex, standing)
    if (unavailable.has(key)) return null
    const stored = frozen.units[key]
    if (typeof stored !== 'string') return undefined
    const combatant = structuredClone(expand(JSON.parse(stored))) as FrozenCombatant
    return {
      ...withFrozenWoundsRead(withoutFallen(combatant, inactivePicks)),
      companions: combatant.companions.map((member) => withFrozenWoundsRead(withoutFallen(member, inactivePicks))),
    }
  })
  return read.every((combatant) => combatant !== undefined) ? read : null
}
