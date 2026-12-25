import type { Roster } from '../core/battle'
import { cachedIn } from '../core/collections'
import { type CombatPatrol, type PatrolUnit, patrolIdOf, patrolRuleId, patrolSnapshot, savedPatrolId } from '../core/combatPatrol'
import type { CombatPatrolData } from '../core/vsDataConstruction'
import type { LoadedCatalogue } from './catalogueIndex'
import { patrolUnitsOf } from './patrolDatasheets'
import { cardOf } from './stratagemCard'
import { vsDataStratagemSchema } from './vsData'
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
  const of = (owner: string | undefined) =>
    definitions.all('combat-patrol').flatMap(({ id, name, data }) => {
      if (!owner || definitions.get('detachment', id)?.data.faction !== owner) return []
      const enhancements = data.enhancements.flatMap((each) => (each.id ? [{ ...each, id: each.id }] : []))
      if (enhancements.length !== data.enhancements.length) return []
      const units = cachedIn(patrolUnits, loaded, id, () => patrolUnitsOf(data.units, loaded.keywords ?? []))
      return [{ id: savedPatrolId(id), name, units, ...patrolRulesOf(data.rules ?? [], enhancements) }]
    })
  const own = of(faction)
  return own.length ? own : of(definitions.get('faction', faction)?.data.parent)
}

/** A patrol's Enhancements with the rule each is, and its other rules, each part only where the release has any. */
function patrolRulesOf(rules: NonNullable<CombatPatrolData['rules']>, enhancements: CombatPatrol['enhancements']) {
  const typed = (ruleType: string) =>
    rules.flatMap((rule) => (rule.name && rule.ruleType === ruleType ? [{ id: patrolRuleId(rule), vsId: rule.id, name: rule.name }] : []))
  const named = (ruleType: string) => typed(ruleType).map(({ id, name }) => ({ id, name }))
  const ofEnhancement = new Map(typed('enhancement').map(({ id, vsId }) => [vsId, id]))
  const armyRules = named('army-rule')
  const detachmentRules = named('detachment-rule')
  const stratagems = rules.flatMap((rule) => {
    const stratagem = vsDataStratagemSchema.safeParse(rule.stratagem)
    return stratagem.success ? [{ ...cardOf(stratagem.data), key: patrolRuleId(rule) }] : []
  })
  return {
    enhancements: enhancements.map((each) => {
      const rule = ofEnhancement.get(each.id)
      return rule ? { ...each, rule } : each
    }),
    ...(armyRules.length ? { armyRules } : {}),
    ...(detachmentRules.length ? { detachmentRules } : {}),
    ...(stratagems.length ? { stratagems } : {}),
  }
}
const patrolUnits = new WeakMap<VsLoaded, Map<string, PatrolUnit[]>>()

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
