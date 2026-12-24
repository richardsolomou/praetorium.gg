import { useQueries, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { currentStratagemId } from '../../../core/legacyStratagemIds'
import type { RosterView } from '../../../core/battleView'
import { builtDetachments } from '../../../core/battle'
import { frozenDetachmentRules, frozenFaction } from '../../../shared/frozenArmyRules'
import { detachmentRulesQuery, factionQuery } from '../../queries'

/**
 * What an army's rules are looked up by: the catalogue it was built from, every
 * detachment it bought, and the list's stored selections, which say which of the book's
 * Detachments each name is. The names decide what it bought, since a list can store one
 * it doesn't buy; an older log stores none, and is read by the names alone.
 *
 * Derived here and nowhere else. A caller that names the detachments differently is
 * a second cache key for the same six stratagems, and in a 2v1 it is worse than
 * wasteful: the side's pool would depend on which screen assembled it.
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

/**
 * Each army's stratagems: those its battle froze when their rules version retired, otherwise the catalogue's, which a
 * frozen army never asks for.
 */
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

/** An army's faction: the one its battle froze when its rules version retired, otherwise the catalogue's. */
export function useArmyFaction(roster: RosterView | null | undefined) {
  const frozen = roster?.frozenRules
  const catalogueId = roster?.built?.catalogueId ?? ''
  const { data } = useQuery({ ...factionQuery(catalogueId), enabled: !frozen && Boolean(catalogueId) })
  const kept = useMemo(() => frozen && frozenFaction(frozen), [frozen])
  return kept || data
}

/** A stratagem's written card, read from whichever of the side's rule sets prints it. */
export function writtenStratagem<Written extends { key: string }>(rules: readonly { written: readonly Written[] }[], key: string) {
  for (const { written } of rules) {
    const entry = written.find((candidate) => candidate.key === currentStratagemId(key))
    if (entry) return entry
  }
  return undefined
}
