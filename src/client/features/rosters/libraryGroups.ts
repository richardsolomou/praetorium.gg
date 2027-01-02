import { battleSizeOptionLabel, GAME_SIZES, pointsLabel } from '../../../core/battleFormat'
import { COMBAT_PATROL, isPatrolList, listSizeKey } from '../../../core/combatPatrol'
import type { RosterGroup, RosterGrouping } from '../../../core/rosterGrouping'
import type { QueryData, savedRosterPlaysQuery } from '../../queries'
import type { SavedRoster } from './rosterLibrary'

/** A list played within this long counts as one the player is still playing. */
const RECENT_PLAY_MS = 8 * 7 * 24 * 60 * 60 * 1_000

type GroupedFaction = { id: string; displayName: string; detachments: readonly { id: string; name: string }[] }

export const groupedBy =
  (
    grouping: RosterGrouping,
    {
      factionOf,
      playsById,
      now,
    }: {
      factionOf: (roster: SavedRoster) => GroupedFaction | undefined
      playsById: ReadonlyMap<string, QueryData<typeof savedRosterPlaysQuery>[number]>
      now: number
    },
  ) =>
  (roster: SavedRoster): RosterGroup => {
    if (grouping === 'play') {
      const entry = playsById.get(roster.id)
      if (!entry?.plays) return { key: 'unplayed', label: 'Not played yet', rank: 1 }
      if (now - entry.plays.lastPlayedAt <= RECENT_PLAY_MS) return { key: 'recent', label: 'Played in the last 8 weeks', rank: 2 }
      return { key: 'earlier', label: 'Played before', rank: 3 }
    }
    if (grouping === 'size') {
      if (isPatrolList(roster)) return { key: listSizeKey(roster), label: COMBAT_PATROL, rank: 0 }
      const size = GAME_SIZES.find((entry) => entry.limit === roster.limit)
      return { key: String(roster.limit), label: size ? battleSizeOptionLabel(size) : pointsLabel(roster.limit), rank: roster.limit }
    }
    const faction = factionOf(roster)
    const factionName = faction?.displayName ?? 'Unknown faction'
    if (grouping === 'faction') return { key: faction?.id ?? '', label: factionName, rank: faction ? 0 : 1 }
    const detachments = roster.detachmentIds.flatMap((id) => faction?.detachments.find((entry) => entry.id === id)?.name ?? [])
    return {
      key: `${faction?.id ?? ''} ${roster.detachmentIds.join(' ')}`,
      label: `${factionName} · ${detachments.join(' + ') || 'No detachment'}`,
      rank: faction ? 0 : 1,
    }
  }
