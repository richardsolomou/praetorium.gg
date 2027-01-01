import { coreAbilityName, isPlainCore } from '../core/coreAbilityName'
import { type CustomUnit, staysPrinted } from '../core/customUnits'
import type { AbilityRemoval, VsRecordFacts } from '../core/textFacts'
import { vsDataReleaseAtLeast, type CoreAbility, type VsDataDefinitions } from '../core/vsDataConstruction'
import { vsHeldAbilities, vsOwnAbilities, type VsRosterUnit } from '../core/vsDataRoster'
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

/** A held record that can stand for this core slot. A unit's Support slot needs a unique support record. */
export function typedCoreRecord(slot: CoreAbility, held: readonly string[], facts?: VsRecordFacts) {
  if (slot.record?.kind === 'ability' && held.includes(slot.record.id)) return slot.record.id
  if (slot.models) return undefined
  const record = `core.${slot.ability}`
  if (held.includes(record)) return record
  if (slot.ability !== 'support') return undefined
  const [support, anotherSupport] = held.filter((id) => facts?.[`ability:${id}`]?.attachment?.kind === 'support')
  return anotherSupport === undefined ? support : undefined
}

/** Before the release linked core slots, the printed record of the same title decided. */
function legacyCoreRecord(ability: CoreAbility, own: readonly string[], names?: Readonly<Record<string, string>>) {
  const title = coreAbilityName(ability)?.toLowerCase()
  return title && own.find((id) => (names?.[id] ?? id).toLowerCase() === title)
}

export function linkedCoreRecords(slots: readonly CoreAbility[] = [], names: Readonly<Record<string, string>> = {}) {
  return slots.flatMap((slot) =>
    slot.ability !== 'damaged' && slot.record?.kind === 'ability' && names[slot.record.id] ? [slot.record.id] : [],
  )
}

/**
 * What a custom unit's player took away that its datasheet still prints (`VsRosterUnit.without`),
 * by VS Data ID with those one of them has the player pick from, and core abilities as
 * `core-ability:<ability>`; one that is gone or can't be taken away (`isRemovableAbility`) is left
 * out, so it changes nothing.
 */
export function removedAbilityIds(
  { abilities: links, facts }: Pick<VsRosterData, 'abilities' | 'facts'>,
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  custom: CustomUnit | undefined,
): string[] {
  if (!custom?.removed?.length) return []
  const chosen = new Set(custom.removed.map(({ id }) => id))
  const slots = definitions.get('unit', picked.unit)?.data.coreAbilities ?? []
  const linked = linkedCoreRecords(slots, links?.names)
  const own = [...new Set([...vsOwnAbilities(definitions, picked.unit), ...linked])].filter(
    (id) => id !== picked.enhancement && !staysPrinted({ id, vsDataId: id }, picked.unit),
  )
  const offered = new Set(own.flatMap((id) => (chosen.has(id) ? (links?.offers?.[id] ?? []) : [])))
  const removed = own.filter((id) => chosen.has(id) || offered.has(id))
  const held = vsDataReleaseAtLeast(definitions.release, 19)
    ? [...vsHeldAbilities(definitions, picked), ...linked].filter((id) => id !== picked.enhancement)
    : undefined
  const typed = slots.filter((core) => !core.models)
  const shared = (links?.unitRules?.[picked.unit] ?? []).flatMap((id) => {
    const ability = id.startsWith('shared.') ? id.slice('shared.'.length) : ''
    return isPlainCore(ability) ? [{ ability }] : []
  })
  const core = [...typed, ...shared].flatMap((each) => {
    const id = `core-ability:${each.ability}`
    if (staysPrinted({ id, core: each })) return []
    const record = held ? typedCoreRecord(each, held, facts) : legacyCoreRecord(each, own, links?.names)
    return (record ? removed.includes(record) : chosen.has(id)) ? [id] : []
  })
  return [...new Set([...removed, ...core])]
}
