import { useQueries, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { currentStratagemId } from '../../../core/legacyStratagemIds'
import { purchasedBattleDetachmentIds } from '../../../core/retiredCatalogueIds'
import type { RosterView } from '../../../core/battleView'
import { builtDetachments } from '../../../core/battleFormat'
import { frozenDetachmentRules, frozenFaction } from '../../../shared/frozenArmyRules'
import { detachmentRulesQuery, factionQuery } from '../../queries'
import type { Side } from '../../sides'
import { useStableValue } from '../../useStableValue'
import type { StratagemText } from './MissionCards'

const NO_KEYS: ReadonlySet<string> = new Set()

/**
 * Both the route loader and the battle UI build the same cache key. Older logs only identify
 * which Detachments were bought by name.
 */
export function armyRulesRequest(roster: RosterView | null | undefined): {
  catalogueId: string
  detachmentNames: string[]
  detachmentIds: string[]
  purchasedIds?: string[]
} {
  const built = roster?.built
  const purchasedIds = built && purchasedBattleDetachmentIds(built)
  return {
    catalogueId: built?.catalogueId ?? '',
    detachmentNames: builtDetachments(built).map((detachment) => detachment.name),
    detachmentIds: [...(built?.detachmentIds ?? [])],
    ...(purchasedIds ? { purchasedIds } : {}),
  }
}

/** A frozen army never asks the catalogue: its battle kept its stratagems when their rules version retired. */
export function useArmyRules(rosters: readonly (RosterView | null | undefined)[]) {
  const requests = rosters.map(armyRulesRequest)
  return useQueries({
    queries: requests.map(({ catalogueId, detachmentNames, detachmentIds, purchasedIds }, at) => {
      const query = detachmentRulesQuery(catalogueId, detachmentNames, detachmentIds, purchasedIds)
      return { ...query, enabled: query.enabled && !rosters[at]?.frozenRules }
    }),
    combine: (results) =>
      results.map((result, at) => {
        const frozen = rosters[at]?.frozenRules
        const { data, isLoading, isPending, isFetching, isError, refetch } = result
        return frozen
          ? { data: frozenDetachmentRules(frozen), isLoading: false, isPending: false, isFetching: false, isError: false, refetch }
          : { data, isLoading, isPending, isFetching, isError, refetch }
      }),
  })
}

export function useArmyFaction(roster: RosterView | null | undefined) {
  const frozen = roster?.frozenRules
  const catalogueId = roster?.built?.catalogueId ?? ''
  const { data } = useQuery({ ...factionQuery(catalogueId), enabled: !frozen && Boolean(catalogueId) })
  const kept = useMemo(() => frozen && frozenFaction(frozen), [frozen])
  return kept || data
}

export function writtenStratagem<Written extends { key: string }>(rules: readonly { written: readonly Written[] }[], key: string) {
  for (const { written } of rules) {
    const entry = written.find((candidate) => candidate.key === currentStratagemId(key))
    if (entry) return entry
  }
  return undefined
}

/** Every side's army rules as one read, whose answers keep their identity for the memoized side panels. */
export function useSideRules(table: readonly Side[]) {
  const requests = useStableValue(
    useMemo(
      () =>
        table.flatMap((side) =>
          side.armies.flatMap((army) => {
            const { catalogueId } = armyRulesRequest(army.roster)
            return catalogueId ? [{ side: side.index, roster: army.roster, catalogueId }] : []
          }),
        ),
      [table],
    ),
  )
  const results = useArmyRules(requests.map((request) => request.roster))
  const writtenFor = useCallback(
    (side: Side, key: string): StratagemText | undefined => {
      for (const [at, { data }] of results.entries()) {
        const request = requests[at]
        const written = request?.side === side.index && data ? writtenStratagem([data], key) : undefined
        if (written) return { ...written, catalogueId: request?.catalogueId }
      }
      return undefined
    },
    [results, requests],
  )
  const coreKeys = useMemo(
    () =>
      new Map(
        requests.map(({ side }) => [
          side,
          new Set(
            results.flatMap(({ data }, at) => (requests[at]?.side === side && data ? data.core.map((stratagem) => stratagem.key) : [])),
          ),
        ]),
      ),
    [results, requests],
  )
  return {
    writtenFor,
    coreKeysFor: (side: Side): ReadonlySet<string> => coreKeys.get(side.index) ?? NO_KEYS,
    pendingFor: (side: Side) => results.some(({ isPending }, at) => requests[at]?.side === side.index && isPending),
  }
}
