import { attachmentHost } from '../core/attachedUnits'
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
 * members still standing, each standing member as `datasheetCombatant` projects it with the rest inactive, as a battle
 * asks once a member is destroyed or off the battlefield. `decorate` adds what the server joins to a projection, as VS
 * Data's saves.
 */
export function frozenCombatIn(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  roster: FieldedRoster,
  decorate: (combatant: FrozenCombatant) => FrozenCombatant = (combatant) => combatant,
): FrozenCombat {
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
  const prepared = rosterDatasheetSelections(loaded, roster)
  const cache = rosterProjectionCache()
  const units: FrozenCombat['units'] = {}
  for (const members of groupsOf(roster.picks).values())
    for (let set = 1; set < 1 << members.length; set++) {
      const standing = members.filter((_, at) => set & (1 << at))
      const inactivePicks = members.filter((_, at) => !(set & (1 << at)))
      for (const pickIndex of standing) {
        const projected = datasheetCombatant(loaded, rules, { ...roster, pickIndex, inactivePicks }, prepared, {
          attachmentChoices: false,
          cache,
        })
        const { weaponAbilityRules: _rules, ...combatant } = projected ?? {}
        units[unitKey(pickIndex, standing)] = projected ? JSON.stringify(intern(combatOnly(decorate(combatant as FrozenCombatant)))) : null
      }
    }
  return { table, units }
}

/**
 * The frozen units at `pickIndices` with `inactivePicks` gone, or null where the freeze holds any of them in no such
 * set, as for a list the battle froze before a member could leave it, which the caller reads from the catalogue.
 */
export function frozenCombatants(
  frozen: FrozenCombat,
  picks: readonly RosterPick[],
  pickIndices: readonly number[],
  inactivePicks: readonly number[],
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
  const read = pickIndices.map((pickIndex) => {
    const members = groups.get(attachmentHost(picks, pickIndex)) ?? []
    const stored =
      frozen.units[
        unitKey(
          pickIndex,
          members.filter((index) => !inactivePicks.includes(index)),
        )
      ]
    return stored === undefined ? undefined : stored === null ? null : (structuredClone(expand(JSON.parse(stored))) as FrozenCombatant)
  })
  return read.includes(undefined) ? null : (read as (FrozenCombatant | null)[])
}
