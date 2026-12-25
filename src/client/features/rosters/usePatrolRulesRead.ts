import { type CombatPatrol, patrolRuleIds } from '../../../core/combatPatrol'
import { useVsDataSummaries } from '../../components/UnitFromVsData'

/** Whether every rule a Combat Patrol shows has been read, or found to have no summary, so a print holds them all. */
export function usePatrolRulesRead(catalogueId: string, patrol: CombatPatrol | null | undefined) {
  const ids = patrolRuleIds(patrol)
  const summaryOf = useVsDataSummaries(catalogueId, ids)
  return ids.every((id) => summaryOf(id) !== undefined)
}
