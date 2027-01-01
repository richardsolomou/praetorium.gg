import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import type { PickerUnit } from '../../../contracts/catalogue'
import { abilitySearchFieldsQuery } from '../../queries'
import { customAbilityNames } from './customUnitPicks'
import type { FrozenRoster } from './ListBuilder'
import { findUnits, type UnitMatch } from './rosterFind'
import type { KeyedPick } from './rosterPicks'
import type { rosterCards } from './RosterUnitShelves'

export type RosterFound = { query: string; matches: ReadonlyMap<number, UnitMatch>; loading: boolean }

/** The units already in the roster that a search finds; null while nothing is typed, so the whole roster shows. */
export function useRosterFound({
  query,
  cards,
  picks,
  frozen,
  catalogueId,
  candidates,
  candidatesLoading,
}: {
  query: string | null
  cards: ReturnType<typeof rosterCards>
  picks: readonly KeyedPick[]
  frozen?: FrozenRoster
  catalogueId: string
  candidates: readonly PickerUnit[] | undefined
  candidatesLoading: boolean
}): RosterFound | null {
  const wanted = query?.trim() ?? ''
  const abilities = useQuery({ ...abilitySearchFieldsQuery(catalogueId), enabled: Boolean(wanted && catalogueId) })
  const datasheets = useMemo(() => new Map(candidates?.map((unit) => [unit.id, unit.search])), [candidates])
  return useMemo(() => {
    if (!wanted) return null
    const { matches, onlyClose } = findUnits(cards, wanted, {
      nickname: (index) => (frozen ? frozen.units[index] : picks[index])?.nickname,
      customAbilities: (index) => customAbilityNames(picks[index]?.custom),
      datasheets,
      abilities: abilities.data,
    })
    // What datasheets say may still find what names haven't, so nothing says no unit matches yet.
    return { query: wanted, matches, loading: onlyClose && (candidatesLoading || abilities.isLoading) }
  }, [wanted, cards, picks, frozen, datasheets, abilities.data, abilities.isLoading, candidatesLoading])
}
