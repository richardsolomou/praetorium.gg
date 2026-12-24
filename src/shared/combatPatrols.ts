import type { Roster } from '../core/battle'
import { type CombatPatrol, patrolIdOf, patrolSnapshot, patrolVsId, savedPatrolId } from '../core/combatPatrol'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDefinitionsOf } from './vsDataBuild'
import type { VsLoaded } from './vsLoaded'

/**
 * The Combat Patrols a book's lists can take: its own faction's, or its parent's for a chapter that has none. One whose
 * Enhancements VS Data gives no IDs is not offered, since a list saves the chosen Enhancement by its ID alone.
 */
export function combatPatrolsFor(loaded: VsLoaded, catalogueId: string): CombatPatrol[] {
  const definitions = vsDefinitionsOf(loaded)
  const faction = loaded.vsRoster?.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
  if (!definitions || !faction) return []
  const patrols = definitions.all('combat-patrol').flatMap(({ id, name, data }) => {
    const enhancements = data.enhancements.flatMap((each) => (each.id ? [{ ...each, id: each.id }] : []))
    return enhancements.length === data.enhancements.length ? [{ id: savedPatrolId(id), name, units: data.units, enhancements }] : []
  })
  const of = (owner: string | undefined) =>
    patrols.filter(({ id }) => owner && definitions.get('detachment', patrolVsId(id))?.data.faction === owner)
  const own = of(faction)
  return own.length ? own : of(definitions.get('faction', faction)?.data.parent)
}

/** The patrol a Combat Patrol list takes, or null where its book no longer offers it. */
export function listPatrol(loaded: VsLoaded, list: { catalogueId: string; detachmentIds: readonly string[] }): CombatPatrol | null {
  const id = patrolIdOf(list)
  return (id && combatPatrolsFor(loaded, list.catalogueId).find((patrol) => patrol.id === id)) || null
}

/**
 * A Combat Patrol list as a battle fields it, for the service and a device alike; null for any other list, which prices
 * and freezes its own units. Its price has already said whether its book still offers the patrol.
 */
export function fieldedPatrol(
  loaded: LoadedCatalogue,
  list: Parameters<typeof patrolSnapshot>[0] & { detachmentIds: readonly string[] },
): Roster | null {
  const patrol = listPatrol(loaded, list)
  return patrol && patrolSnapshot(list, patrol, loaded)
}
