import { useQueries, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { currentStratagemId } from '../../../core/legacyStratagemIds'
import type { RosterView } from '../../../core/battleView'
import { builtDetachments } from '../../../core/battle'
import { frozenDetachmentRules, frozenFaction } from '../../../shared/frozenArmyRules'
import { detachmentRulesQuery, factionQuery } from '../../queries'

/**
 * The one place this is derived, as another naming of the same detachments is a second cache key; the
 * names decide what the army bought, since a list can store a selection it doesn't buy, and an older log
 * stores none.
 */
export function armyRulesRequest(roster: RosterView | null | undefined): {
  catalogueId: string
  detachmentNames: string[]
  detachmentIds: string[]
} {
  const built = roster?.built
  return {
    catalogueId: built?.catalogueId ?? '',
    detachmentNames: builtDetachments(built).map((detachment) => detachment.name),
    detachmentIds: [...(built?.detachmentIds ?? [])],
  }
}

/** A frozen army never asks the catalogue: its battle kept its stratagems when their rules version retired. */
export function useArmyRules(rosters: readonly (RosterView | null | undefined)[]) {
  const requests = rosters.map(armyRulesRequest)
  return useQueries({
    queries: requests.map(({ catalogueId, detachmentNames, detachmentIds }, at) => {
      const query = detachmentRulesQuery(catalogueId, detachmentNames, detachmentIds)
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
