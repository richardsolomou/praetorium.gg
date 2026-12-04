import { attachmentHost, standingAttachments } from '../core/attachedUnits'
import { groupBy } from '../core/collections'
import type { FrozenCombat } from '../core/commands'
import type { Datasheet } from '../core/datasheet'
import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from './catalogueIndex'
import { datasheetCombatant, rosterProjectionCache } from './rosterCombatRules'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import type { LoadedRules } from './rules'

/** A unit as the simulator reads it in a battle, without the catalogue-wide weapon ability rules its sheet explains. */
export type FrozenCombatant = Omit<NonNullable<ReturnType<typeof datasheetCombatant>>, 'weaponAbilityRules'>
type FieldedRoster = { catalogueId: string; detachmentIds: string[]; picks: RosterPick[] }

/** What a battle's log may hold of frozen armies, serialized: one army's freeze, and every army's in one battle. */
export const FROZEN_ARMY_BYTES = 400 * 1024
export const FROZEN_BATTLE_BYTES = 800 * 1024
/** A group past this many members, or a list past this many projections, is not frozen, which bounds the work fielding does. */
const MOST_GROUP_MEMBERS = 4
const MOST_PROJECTIONS = 1_000

export const frozenCombatBytes = (frozen: FrozenCombat | undefined) =>
  frozen ? new TextEncoder().encode(JSON.stringify(frozen)).length : 0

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
 * What a sheet shows beyond what combat reads, as its composition, wargear options, costs and who may join it: a frozen
 * unit keeps only what the simulator fights with, so a battle's log carries no more of the catalogue than it needs.
 */
const combatSheet = (sheet: Datasheet): Datasheet => ({
  ...sheet,
  referenceRoute: null,
  composition: [],
  loadout: null,
  wargearOptions: [],
  wargearGroups: undefined,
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
 * A freeze is whole or none: it throws `FreezeRefused` for a unit it cannot project, a group or list too large to
 * project every set of, or a freeze past `FROZEN_ARMY_BYTES`.
 */
export function frozenCombatIn(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  roster: FieldedRoster,
  decorate: (combatant: FrozenCombatant) => FrozenCombatant = (combatant) => combatant,
): FrozenCombat {
  const groups = [...groupsOf(roster.picks).values()]
  if (groups.some((members) => members.length > MOST_GROUP_MEMBERS))
    throw new FreezeRefused(`a group holds more than ${MOST_GROUP_MEMBERS} units`)
  const projections = groups.reduce((total, members) => total + members.length * 2 ** (members.length - 1), 0)
  if (projections > MOST_PROJECTIONS) throw new FreezeRefused(`the list needs ${projections} projections`)
  const table: string[] = []
  const indexes = new Map<string, number>()
  const intern = (value: unknown): unknown => {
    if (!value || typeof value !== 'object') return value
    const inner = Array.isArray(value)
      ? value.map(intern)
      : Object.fromEntries(Object.entries(value).flatMap(([key, item]) => (item === undefined ? [] : [[key, intern(item)]])))
    const json = JSON.stringify(inner)
    if (json.length < INTERNED) return inner
    let index = indexes.get(json)
    if (index === undefined) {
      index = table.push(json) - 1
      indexes.set(json, index)
    }
    return { [REFERENCE]: index }
  }
  const cache = rosterProjectionCache()
  const units: FrozenCombat['units'] = {}
  for (const members of groups)
    for (let set = 1; set < 1 << members.length; set++) {
      const standing = members.filter((_, at) => set & (1 << at))
      const inactivePicks = members.filter((_, at) => !(set & (1 << at)))
      const fielded = { ...roster, picks: standingAttachments(roster.picks, (index) => !inactivePicks.includes(index)) }
      const prepared = rosterDatasheetSelections(loaded, fielded)
      for (const pickIndex of standing) {
        const projected = datasheetCombatant(loaded, rules, { ...fielded, pickIndex, inactivePicks }, prepared, {
          attachmentChoices: false,
          cache,
          sourcePicks: true,
        })
        if (!projected) throw new FreezeRefused(`pick ${pickIndex} has no projection`)
        if (projected.attachmentErrors.some((error) => 'unloaded' in error && error.unloaded))
          throw new FreezeRefused(`pick ${pickIndex} has a member that could not be loaded`)
        const { weaponAbilityRules: _rules, ...combatant } = projected
        units[unitKey(pickIndex, standing)] = JSON.stringify(intern(combatOnly(decorate(combatant))))
      }
    }
  const frozen = { table, units }
  const bytes = frozenCombatBytes(frozen)
  if (bytes > FROZEN_ARMY_BYTES) throw new FreezeRefused(`the freeze takes ${bytes} bytes`)
  return frozen
}

/**
 * A fielded list as the battle's log may take it: without its freeze where it would take the battle's frozen armies,
 * `othersBytes` from every other seat's, past `FROZEN_BATTLE_BYTES`, which the battle read then takes from the catalogue.
 */
export function withinBattleFreeze<T extends { frozenCombat?: FrozenCombat; built?: { catalogueId: string } }>(
  roster: T,
  othersBytes: number,
): T {
  const bytes = frozenCombatBytes(roster.frozenCombat)
  if (!bytes || othersBytes + bytes <= FROZEN_BATTLE_BYTES) return roster
  console.error({ event: 'combat_freeze_refused', catalogueId: roster.built?.catalogueId, error: 'the battle holds too much frozen' })
  const { frozenCombat: _dropped, ...list } = roster
  return list as T
}

type Sourced = { sourcePicks?: number[] }
/** What only fallen units bring a member is left out, as a live read leaves their units out of its neighbours. */
const withoutFallen = <T extends { rules: Sourced[]; recovery?: { rules: Sourced[] } }>(member: T, inactivePicks: readonly number[]): T => {
  const settled = <R extends Sourced>(rules: readonly R[]) =>
    rules
      .filter((rule) => !rule.sourcePicks || rule.sourcePicks.some((index) => !inactivePicks.includes(index)))
      .map(({ sourcePicks: _picks, ...rule }) => rule as R)
  return {
    ...member,
    rules: settled(member.rules),
    ...(member.recovery ? { recovery: { ...member.recovery, rules: settled(member.recovery.rules) } } : {}),
  }
}

/**
 * The frozen units at `pickIndices` with `inactivePicks` gone, or null where the freeze holds any of them in no such
 * set, which the caller reads from the catalogue.
 */
export function frozenCombatants(
  frozen: FrozenCombat,
  picks: readonly RosterPick[],
  pickIndices: readonly number[],
  inactivePicks: readonly number[],
): FrozenCombatant[] | null {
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
  const read: (FrozenCombatant | undefined)[] = pickIndices.map((pickIndex) => {
    const members = groups.get(attachmentHost(picks, pickIndex)) ?? []
    const stored =
      frozen.units[
        unitKey(
          pickIndex,
          members.filter((index) => !inactivePicks.includes(index)),
        )
      ]
    if (typeof stored !== 'string') return undefined
    const combatant = structuredClone(expand(JSON.parse(stored))) as FrozenCombatant
    return {
      ...withoutFallen(combatant, inactivePicks),
      companions: combatant.companions.map((member) => withoutFallen(member, inactivePicks)),
    }
  })
  return read.every((combatant) => combatant !== undefined) ? read : null
}
