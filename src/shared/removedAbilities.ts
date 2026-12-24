import { coreAbilityName, isPlainCore } from '../core/coreAbilityName'
import { type CustomUnit, staysPrinted } from '../core/customUnits'
import type { VsDataDefinitions } from '../core/vsDataConstruction'
import { vsOwnAbilities, type VsRosterUnit } from '../core/vsDataRoster'
import type { VsRosterData } from './vsDataLegality'

/**
 * The abilities a custom unit's player took away that its datasheet still prints for it, which its build holds
 * (`VsRosterUnit.without`) and every reader of what its abilities do leaves out: its own by VS Data ID, those one of them
 * has the player pick from with it, and its core abilities as `core-ability:<ability>`. One the datasheet no longer has,
 * or that can't be taken away (`isRemovableAbility`), is left out here, so it changes nothing.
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
  const own = vsOwnAbilities(definitions, picked.unit).filter((id) => id !== picked.enhancement && !staysPrinted(nameOf(id)))
  const offered = new Set(own.flatMap((id) => (chosen.has(id) ? (links?.offers?.[id] ?? []) : [])))
  const removed = own.filter((id) => chosen.has(id) || offered.has(id))
  const typed = (definitions.get('unit', picked.unit)?.data.coreAbilities ?? []).filter((core) => !core.models)
  const shared = (links?.unitRules?.[picked.unit] ?? []).flatMap((id) => {
    const ability = id.slice(id.indexOf('.') + 1)
    return isPlainCore(ability) ? [{ ability }] : []
  })
  const core = [...typed, ...shared].flatMap((each) => {
    const id = `core-ability:${each.ability}`
    const name = coreAbilityName(each)
    if (name && staysPrinted(name)) return []
    // The sheet prints a core ability by the unit's own record of it where it has one, so that record decides.
    const record = name && own.find((held) => nameOf(held).toLowerCase() === name.toLowerCase())
    return (record ? removed.includes(record) : chosen.has(id)) ? [id] : []
  })
  return [...new Set([...removed, ...core])]
}
