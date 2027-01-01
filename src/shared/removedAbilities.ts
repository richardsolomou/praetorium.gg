import { coreAbilityName, isPlainCore } from '../core/coreAbilityName'
import { type CustomUnit, staysPrinted } from '../core/customUnits'
import type { AbilityRemoval } from '../core/textFacts'
import type { CoreAbility, VsDataDefinitions } from '../core/vsDataConstruction'
import { vsOwnAbilities, type VsRosterUnit } from '../core/vsDataRoster'
import { abilityKey } from './vsDataAbilities'
import type { VsRosterData } from './vsDataLegality'

/** A typed removal matches the core ability and every value the rule names. */
export function removesAbility(removal: AbilityRemoval, held: { core?: CoreAbility; name?: string }): boolean {
  if (removal.core) {
    if (!held.core) return false
    const fields: Record<string, unknown> = { ...held.core }
    return Object.entries(removal.core).every(([key, value]) => fields[key] === value)
  }
  return removalByName(removal.ability, held)
}

/** Pre-v1.12.0 catalogue downloads store removals by name, with any deployment value as a suffix. */
function removalByName(removed: string, held: { name?: string; core?: CoreAbility }): boolean {
  const key = abilityKey(removed)
  if (held.name !== undefined) return key === abilityKey(held.name)
  return held.core !== undefined && key.startsWith(abilityKey(held.core.ability))
}

/**
 * What a custom unit's player took away that its datasheet still prints (`VsRosterUnit.without`),
 * by VS Data ID with those one of them has the player pick from, and core abilities as
 * `core-ability:<ability>`; one that is gone or can't be taken away (`isRemovableAbility`) is left
 * out, so it changes nothing.
 */
export function removedAbilityIds(
  { abilities: links }: Pick<VsRosterData, 'abilities'>,
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  custom: CustomUnit | undefined,
): string[] {
  if (!custom?.removed?.length) return []
  const chosen = new Set(custom.removed.map(({ id }) => id))
  const nameOf = (id: string) => links?.names[id] ?? id
  const own = vsOwnAbilities(definitions, picked.unit).filter(
    (id) => id !== picked.enhancement && !staysPrinted({ id, vsDataId: id }, picked.unit),
  )
  const offered = new Set(own.flatMap((id) => (chosen.has(id) ? (links?.offers?.[id] ?? []) : [])))
  const removed = own.filter((id) => chosen.has(id) || offered.has(id))
  const typed = (definitions.get('unit', picked.unit)?.data.coreAbilities ?? []).filter((core) => !core.models)
  const shared = (links?.unitRules?.[picked.unit] ?? []).flatMap((id) => {
    const ability = id.slice(id.indexOf('.') + 1)
    return isPlainCore(ability) ? [{ ability }] : []
  })
  const core = [...typed, ...shared].flatMap((each) => {
    const id = `core-ability:${each.ability}`
    if (staysPrinted({ id, core: each })) return []
    const name = coreAbilityName(each)
    // The sheet prints a core ability by the unit's own record of it where it has one, so that
    // record decides.
    const record = name && own.find((held) => nameOf(held).toLowerCase() === name.toLowerCase())
    return (record ? removed.includes(record) : chosen.has(id)) ? [id] : []
  })
  return [...new Set([...removed, ...core])]
}
