import { isGameSize } from '../../../core/battle'
import { PATROL_LIMIT } from '../../../core/combatPatrol'
import { searchFlag } from '../../searchParams'

export type MissionReference = 'mission-pack' | 'mission-matchup'

/** Whether the rosters page opens its import dialog on arrival. */
export const rosterStartSearch = (search: Record<string, unknown>): { import?: true } => (searchFlag(search.import) ? { import: true } : {})

/** What a new roster's page starts from: the mission page it was opened from, and the battle size its reader was looking at. */
export function newRosterSearch(search: Record<string, unknown>): { reference?: MissionReference; limit?: number } {
  const { reference } = search
  const limit = Number(search.limit)
  return {
    ...(reference === 'mission-pack' || reference === 'mission-matchup' ? { reference } : {}),
    ...(isGameSize(limit) || search.limit === PATROL_LIMIT ? { limit } : {}),
  }
}
