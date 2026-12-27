import { useQuery } from '@tanstack/react-query'
import type { UnitState } from '../../../core/battle'
import { fieldedPatrolUnit, patrolIdOf } from '../../../core/combatPatrol'
import { combatPatrolQuery } from '../../queries'
import type { Army } from '../../sides'

/** Which of an army's units have a datasheet to read; a text-only list's have none. */
export function useUnitSheets(army: Army) {
  const { roster } = army
  // None for an army whose rules version retired, which keeps no patrol, so its units show what the battle recorded.
  const patrolId = roster?.frozenRules ? null : patrolIdOf(roster?.built)
  const { data: patrol } = useQuery(combatPatrolQuery(roster?.built?.catalogueId ?? '', patrolId))
  const picked = (unit: UnitState) => Boolean(roster?.built?.picks?.length && unit.entryId)
  const patrolSheet = (unit: UnitState) => fieldedPatrolUnit(patrol, unit)?.sheet
  return { patrol, picked, patrolSheet, readable: (unit: UnitState) => picked(unit) || Boolean(patrolSheet(unit)) }
}
