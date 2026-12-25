import { isPatrolRule } from '../core/combatPatrol'
import type { VsDataUnits } from './vsData'

/**
 * A rules version's VS Data units come whole or in parts: one for each faction, named by its VS Data id, which every id of
 * its units and abilities starts with, and this one, which says whose each is. The whole answers any part's read, so a
 * server or a saved download that knows no parts still answers one.
 */
export const VS_DATA_INDEX = 'index'

/** Units read for whose each is: the index holds only their ids, which name the part holding the unit; the whole holds them all. */
export type VsDataUnitIndex = Omit<VsDataUnits, 'units'> & { units: Record<string, { id: string } | VsDataUnits['units'][string]> }

/** The part holding a unit or ability, by its VS Data id: its faction's, or its Combat Patrol's for a patrol's own rule. */
export const vsDataPartOf = (id: string) => id.split('.', isPatrolRule(id) ? 2 : 1).join('.')

const only = <T>(record: Record<string, T>, keep: (key: string, value: T) => boolean) =>
  Object.fromEntries(Object.entries(record).filter(([key, value]) => keep(key, value)))

/** One part of a rules version's units, read as the whole is; empty for a faction it has none of. */
export function vsDataPart(whole: VsDataUnits, part: string): VsDataUnits | VsDataUnitIndex {
  if (part === VS_DATA_INDEX)
    return { ...whole, units: Object.fromEntries(Object.entries(whole.units).map(([entry, { id }]) => [entry, { id }])), abilities: {} }
  return {
    units: only(whole.units, (_, unit) => vsDataPartOf(unit.id) === part),
    abilities: only(whole.abilities, (id) => vsDataPartOf(id) === part),
    aliases: {},
  }
}

/** A saved query's answer, or one part of the units it holds whole, as a download has no part of its own. */
export const savedAnswer = (answer: unknown, part?: string) => (answer && part ? vsDataPart(answer as VsDataUnits, part) : answer)
