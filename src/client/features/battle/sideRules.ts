import { useQueries, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { currentStratagemId } from '../../../core/legacyStratagemIds'
import type { RosterView } from '../../../core/battleView'
import { builtDetachments } from '../../../core/battle'
import { frozenDetachmentRules } from '../../../shared/frozenArmyRules'
import { detachmentRulesQuery, factionQuery } from '../../queries'

/**
 * What an army's rules are looked up by: the catalogue it was built from, and every
 * detachment it fields.
 *
 * Derived here and nowhere else. A caller that names the detachments differently is
 * a second cache key for the same six stratagems, and in a 2v1 it is worse than
 * wasteful: the side's pool would depend on which screen assembled it.
 */
export function armyRulesRequest(roster: RosterView | null | undefined): { catalogueId: string; detachmentNames: string[] } {
  const built = roster?.built
  return {
    catalogueId: built?.catalogueId ?? '',
    detachmentNames: builtDetachments(built).map((detachment) => detachment.name),
  }
}

/**
 * Each army's stratagems: those its battle froze when their rules version retired, otherwise the catalogue's, which a
 * frozen army never asks for.
 */
export function useArmyRules(rosters: readonly (RosterView | null | undefined)[]) {
  const requests = rosters.map(armyRulesRequest)
  return useQueries({
    queries: requests.map(({ catalogueId, detachmentNames }, at) => {
      const query = detachmentRulesQuery(catalogueId, detachmentNames)
      return { ...query, enabled: query.enabled && !rosters[at]?.frozenRules }
    }),
    combine: (results) =>
      results.map((result, at) => {
        const frozen = rosters[at]?.frozenRules
        const { data, isLoading, isPending, isFetching } = result
        return frozen
          ? { data: frozenDetachmentRules(frozen), isLoading: false, isPending: false, isFetching: false }
          : { data, isLoading, isPending, isFetching }
      }),
  })
}

/** An army's faction: the one its battle froze when its rules version retired, otherwise the catalogue's. */
export function useArmyFaction(roster: RosterView | null | undefined) {
  const frozen = roster?.frozenRules?.faction
  const catalogueId = roster?.built?.catalogueId ?? ''
  const { data } = useQuery({ ...factionQuery(catalogueId), enabled: !frozen && Boolean(catalogueId) })
  // A retired version's reference pages go with it, so a frozen Detachment links nowhere.
  const kept = useMemo(
    () => frozen && { ...frozen, detachments: frozen.detachments.map((detachment) => ({ ...detachment, referenceRoute: null })) },
    [frozen],
  )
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
