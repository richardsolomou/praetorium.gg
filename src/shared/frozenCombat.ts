import { attachmentHost, standingAttachments } from '../core/attachedUnits'
import { byId, groupBy } from '../core/collections'
import { combatTextKey } from '../core/combatRuleText'
import { withCombatChoiceAllowances, type CombatRule } from '../core/combatRules'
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

/** Without the catalogue-wide weapon ability rules its sheet explains. */
export type FrozenCombatant = Omit<NonNullable<ReturnType<typeof foughtDatasheetCombatant>>, 'weaponAbilityRules'>
type FieldedRoster = { catalogueId: string; detachmentIds: string[]; picks: RosterPick[] }

/** Past either, nothing is frozen, which bounds the work fielding does. */
const MOST_GROUP_MEMBERS = 4
const MOST_PROJECTIONS = 1_000
export type FreezeLimits = { picks: number; ms: number; stopping?: AbortSignal }
/**
 * A list past 30 units is refused because its first projection reads every other unit in one step
 * no deadline can cut short, about a second at this size; two seconds fits the largest real armies.
 */
export const FIELDING_FREEZE: FreezeLimits = { picks: 30, ms: 2_000 }
/** Runs off the player's click (`combatFreezeQueue`), so it has no unit cap and a minute. */
export const BACKGROUND_FREEZE: FreezeLimits = { picks: Infinity, ms: 60_000 }
/** Fielding logs this and fields the list without a freeze. */
export class FreezeRefused extends Error {}

/** In list order, as `attachmentHost` places them. */
const groupsOf = (picks: readonly RosterPick[]) =>
  groupBy(
    picks.map((_, index) => index),
    (index) => attachmentHost(picks, index),
  )
const unitKey = (pickIndex: number, standing: readonly number[]) => `${pickIndex}:${standing.join(',')}`
/**
 * For a squad apart from every unit that joined it while they still stand, as a split half without
 * its Leader: their rules for other units still reach it, unlike in its projection with them fallen
 * (`unitKey`).
 */
const apartKey = (pickIndex: number) => `${pickIndex}:apart`

/**
 * Keeps only what combat reads, so a battle's log carries no more of the catalogue than it needs;
 * `bearerLines` and `woundsCredits` are always held, so a read tells it from an older freeze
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

// Any object or array whose JSON passes this many characters is stored once in the table and
// referenced by its index, as rules and weapon lines recur across units and variants.
const INTERNED = 64
const REFERENCE = '$'
const isReference = (value: unknown): value is { [REFERENCE]: number } =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).join() === REFERENCE

/**
 * Each attached group is frozen under every set of its members still standing, whole or not at all:
 * it throws `FreezeRefused` for a unit it cannot project or past any limit, so fielding never waits
 * on a projection it would refuse.
 */
export function frozenCombatIn(...args: Parameters<typeof frozenCombatSteps>): FrozenCombat {
  const steps = frozenCombatSteps(...args)
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/**
 * A request needs a turn of the event loop for each query, a dozen or more, so giving way for one
 * turn a step held it for nearly as long as the freeze ran.
 */
const TURN_REST_MS = 16

/**
 * For a freeze that runs off the player's click (`combatFreezeQueue`) and must not hold up
 * requests.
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

/** Yields before each list cut it prepares and each projection. */
function* frozenCombatSteps(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  stored: FieldedRoster,
  decorate: (combatant: FrozenCombatant) => FrozenCombatant = (combatant) => combatant,
  limits: FreezeLimits = FIELDING_FREEZE,
  /**
   * The squads a transport of the list can split (`splittablePicks`), each frozen apart from its
   * Leader too.
   */
  splittable: readonly number[] = [],
): Generator<void, FrozenCombat> {
  const budgetMs = limits.ms
  const deadline = performance.now() + budgetMs
  // Filtered to the Detachments the list buys once, so each projection reuses the selections
  // prepared from it.
  const roster = foughtList(loaded, stored)
  if (roster.picks.length > limits.picks) throw new FreezeRefused(`the list holds more than ${limits.picks} units`)
  const groups = [...groupsOf(roster.picks).values()]
  if (groups.some((members) => members.length > MOST_GROUP_MEMBERS))
    throw new FreezeRefused(`a group holds more than ${MOST_GROUP_MEMBERS} units`)
  const projections = groups.reduce((total, members) => total + members.length * 2 ** (members.length - 1), 0)
  if (projections > MOST_PROJECTIONS) throw new FreezeRefused(`the list needs ${projections} projections`)
  const table: string[] = []
  const indexes = new Map<string, number>()
  // Near enough to `frozenCombatBytes` to stop once it is past the budget.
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
  // Most sets share a way of cutting the list's attachments, so its selections are built once for
  // each.
  const preparedByCut = new Map<string, ReturnType<typeof rosterDatasheetSelections>>()
  const units: FrozenCombat['units'] = {}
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
        if (!projected) throw new FreezeRefused(`pick ${pickIndex} has no projection`)
        if (projected.attachmentErrors.some((error) => 'unloaded' in error && error.unloaded))
          throw new FreezeRefused(`pick ${pickIndex} has a member that could not be loaded`)
        const { weaponAbilityRules: _rules, ...combatant } = projected
        const unit = JSON.stringify(intern(combatOnly(decorate(combatant))))
        taken(unit)
        units[unitKey(pickIndex, standing)] = unit
      }
    }
  const frozen = { table, units }
  const total = frozenCombatBytes(frozen)
  if (total > FROZEN_ARMY_BYTES) throw new FreezeRefused(`the freeze takes ${total} bytes`)
  // A squad left out reads the catalogue once it is split, where refusing the freeze over it would
  // leave the whole army to the catalogue.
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
 * Copies only fallen units bring go before one of each is kept (the last by ID), so a fallen unit's
 * gives way to a standing one's; `recovery`, held by battles frozen before #3958, has no reader.
 */
const withoutFallen = <T extends { rules: CombatRule[] }>(member: T, inactivePicks: readonly number[]): T => {
  const { recovery: _unused, ...rest } = member as T & { recovery?: unknown }
  const rules = [...byId(member.rules.filter(stands(inactivePicks))).values()].map(({ sourcePicks: _picks, ...rule }) => rule)
  return { ...rest, rules } as T
}

/** Wounds are the only changes a line can print in its Wounds. */
const changesWounds = ({ reading }: CombatRule) =>
  [...(reading?.compiled?.choices ?? []), ...(reading?.legacy ?? [])].some((choice) =>
    choice.effects.some((effect) => effect.wounds !== undefined || effect.unitStat?.kind === 'wounds'),
  )

/**
 * Freezes made before `woundsCredits` or `bearerLines` fight as they were fielded: a credit any
 * line holds reads for every bearer, and rules a line's name holds count for every model
 * (`frozenPrintedWounds`).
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

/** Reads the stored variants, sharing each expanded table entry for the lifetime of the read. */
export function frozenCombatReader(frozen: FrozenCombat) {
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
  return (stored: string) => expand(JSON.parse(stored)) as FrozenCombatant
}

/**
 * Null for a unit held as unavailable, or altogether where the freeze holds no such set, which the
 * caller reads from the catalogue; `asked` gives the battle's current attachments and the squads it
 * split (`apartKey`).
 */
export function frozenCombatants(
  frozen: FrozenCombat,
  picks: readonly RosterPick[],
  pickIndices: readonly number[],
  inactivePicks: readonly number[],
  asked?: { picks: readonly { attachedTo?: number }[]; split: readonly number[] },
): (FrozenCombatant | null)[] | null {
  const projectionAt = frozenCombatReader(frozen)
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
    // A half with some of its attached units, or one of those left alone, is a set the freeze holds
    // no projection of.
    if (apart.length && (pickIndex !== host || apart.length < standing.filter((index) => picks[index]!.attachedTo === host).length))
      return undefined
    const key = apart.length ? apartKey(pickIndex) : unitKey(pickIndex, standing)
    if (unavailable.has(key)) return null
    const stored = frozen.units[key]
    if (typeof stored !== 'string') return undefined
    const combatant = structuredClone(projectionAt(stored))
    // Older freezes already kept the unit's allowances for its datasheet.
    const applyAllowances = <T extends { rules: CombatRule[] }>(member: T): T => ({
      ...member,
      rules: withCombatChoiceAllowances(member.rules, combatant.battleChoiceAllowances ?? []),
    })
    return {
      ...applyAllowances(withFrozenWoundsRead(withoutFallen(combatant, inactivePicks))),
      companions: combatant.companions.map((member) => applyAllowances(withFrozenWoundsRead(withoutFallen(member, inactivePicks)))),
    }
  })
  return read.every((combatant) => combatant !== undefined) ? read : null
}
