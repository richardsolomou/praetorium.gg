import { useMemo } from 'react'
import { useSimulatorRosters } from './rosterOwners'

/** The factions the player has rosters for come first, each part in the order given. */
export function useOwnFactionsFirst<T extends { catalogueId: string }>(books: T[]) {
  const { saved } = useSimulatorRosters()
  return useMemo(() => {
    const own = new Set((saved.data ?? []).flatMap((roster) => (roster.archived ? [] : [roster.catalogueId])))
    return books.toSorted((left, right) => Number(own.has(right.catalogueId)) - Number(own.has(left.catalogueId)))
  }, [books, saved.data])
}
