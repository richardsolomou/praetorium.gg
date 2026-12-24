import { hashKey, queryOptions, type QueryKey } from '@tanstack/react-query'
import type { RosterPick } from '../../core/roster'
import type { MatchupEstimateRequest } from '../../contracts/combatCalculation'
import { withTimeout } from '../abortSignals'
import {
  combatantDatasheetRead,
  combatantDatasheetsRead,
  combatLoadouts,
  combatUnits,
  estimateMatchup,
  offeredPicks,
  recentMatchups,
} from '../functions'
import { SSR_STALE_TIME } from './shared'
import { type Fielded, fieldedRequest } from './rosters'
import { combatUnitsKey, recentMatchupsKey } from './queryKeys'

export const combatUnitsQuery = () => queryOptions({ queryKey: combatUnitsKey(), queryFn: () => combatUnits(), staleTime: Infinity })

export const recentMatchupsQuery = () =>
  queryOptions({ queryKey: recentMatchupsKey(), queryFn: () => recentMatchups(), staleTime: SSR_STALE_TIME })

/**
 * The combatant reads a device answered for a battle's army while the server could not, by query: the server answers it
 * as the battle froze it, so such an answer goes stale at once and is read again once the device reconnects. A server
 * answer can also say the battle's freeze of the army is still to come (`pending`), apart from the units it reads: such a
 * read goes stale at once too, and is read again every half minute until a server answer settles it. A device's answer in
 * between doesn't, since only the server knows.
 */
const battleFallbacks = new Set<string>()
const pendingFreezes = new Set<string>()
const settled = <T>(queryKey: QueryKey, { answer, fallback, pending }: { answer: T; fallback: boolean; pending: boolean }) => {
  const hash = hashKey(queryKey)
  if (fallback) battleFallbacks.add(hash)
  else {
    battleFallbacks.delete(hash)
    if (pending) pendingFreezes.add(hash)
    else pendingFreezes.delete(hash)
  }
  return answer
}
const combatantStaleTime = (query: { queryHash: string }) =>
  battleFallbacks.has(query.queryHash) || pendingFreezes.has(query.queryHash) ? 0 : Infinity
const PENDING_REFETCH_MS = 30_000
const combatantRefetchInterval = (query: { queryHash: string }) => (pendingFreezes.has(query.queryHash) ? PENDING_REFETCH_MS : false)

export const combatantDatasheetQuery = (
  catalogueId: string,
  entryId: string,
  detachmentIds: readonly string[],
  picks: readonly RosterPick[],
  pickIndex: number,
  inactivePicks: readonly number[] = [],
  fielded: Fielded = false,
  battle?: { token: string; playerId: string; rosterSeq: number },
) =>
  queryOptions({
    queryKey: ['combatant-datasheet', catalogueId, entryId, detachmentIds, picks, pickIndex, inactivePicks, fielded, battle ?? null],
    queryFn: async ({ signal, queryKey }) =>
      settled(
        queryKey,
        await combatantDatasheetRead({
          signal,
          data: {
            catalogueId,
            entryId,
            detachmentIds: [...detachmentIds],
            picks: [...picks],
            pickIndex,
            inactivePicks: [...inactivePicks],
            ...fieldedRequest(fielded),
            ...(battle ? { battle } : {}),
          },
        }),
      ),
    enabled: Boolean(catalogueId && entryId),
    staleTime: combatantStaleTime,
    refetchInterval: combatantRefetchInterval,
    // The app's queries run whatever the connection (`networkMode: 'always'`), which leaves this off unless it is set.
    refetchOnReconnect: true,
  })

/** Several units of one list, read in a single request; `pickIndices` order the answer. */
export const combatantDatasheetsQuery = (data: Parameters<typeof combatantDatasheetsRead>[0]['data']) =>
  queryOptions({
    queryKey: ['combatant-datasheets', data],
    queryFn: async ({ signal, queryKey }) => settled(queryKey, await combatantDatasheetsRead({ signal, data })),
    enabled: data.pickIndices.length > 0,
    staleTime: combatantStaleTime,
    refetchInterval: combatantRefetchInterval,
    refetchOnReconnect: true,
  })

export const combatLoadoutsQuery = ({
  catalogueId,
  detachmentIds,
  picks,
  pickIndex,
}: {
  catalogueId: string
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  pickIndex: number
}) =>
  queryOptions({
    queryKey: ['combat-loadouts', catalogueId, detachmentIds, picks, pickIndex],
    queryFn: ({ signal }) =>
      combatLoadouts({ data: { catalogueId, detachmentIds: [...detachmentIds], picks: [...picks], pickIndex }, signal }),
    enabled: Boolean(catalogueId && picks[pickIndex]),
    staleTime: Infinity,
  })

/** The VS pick each of a side's picks is offered as where it names its unit by entry alone (`vsOfferedPicksOf`). */
export const offeredPicksQuery = (side: {
  catalogueId: string
  detachmentIds: readonly string[]
  picks: readonly { entryId: string; catalogueId?: string; models?: number }[]
}) =>
  queryOptions({
    queryKey: ['offered-picks', side.catalogueId, side.detachmentIds, side.picks],
    queryFn: ({ signal }) =>
      offeredPicks({ data: { catalogueId: side.catalogueId, detachmentIds: [...side.detachmentIds], picks: [...side.picks] }, signal }),
    staleTime: Infinity,
  })

/** A matchup's weapon choices and result, worked out by the server while the units load. */
export const matchupEstimateQuery = (request: MatchupEstimateRequest) =>
  queryOptions({
    queryKey: ['matchup-estimate', request],
    queryFn: ({ signal }) => estimateMatchup({ data: request, signal: withTimeout(signal, 16_000) }),
    staleTime: Infinity,
  })
