import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { withMember } from '../core/collections'
import { unitEntryIds, type ListedEntries } from '../core/listedUnits'
import { setFavouriteDatasheet } from './functions'
import { useOptimisticList } from './optimisticList'
import { favouriteDatasheetsQuery } from './queries'
import { useHydrated } from './useClientValue'

/**
 * A unit's favourite, held under any of the entry IDs its book names it by (`listedAs`): taking it off clears each, and a new
 * one is held under the entry given.
 */
export function unitFavourite(
  { favourites, toggleFavourite }: Pick<ReturnType<typeof useFavouriteDatasheets>, 'favourites' | 'toggleFavourite'>,
  entryId: string,
  listedAs: ListedEntries | undefined,
) {
  const held = unitEntryIds(entryId, listedAs).filter((id) => favourites.has(id))
  return {
    favourite: held.length > 0,
    toggle: () => {
      for (const id of held.length ? held : [entryId]) toggleFavourite(id)
    },
  }
}

/**
 * Stable between favourite changes, so memoized picker rows only redraw when a heart actually changes.
 *
 * No server render loads favourite datasheets, and the offline cache can restore them before a screen hydrates,
 * so they read as still loading while hydrating: drawing them then would mismatch and redraw the whole screen.
 */
export function useFavouriteDatasheets(enabled = true) {
  const query = favouriteDatasheetsQuery()
  const hydrated = useHydrated()
  const result = useQuery({ ...query, enabled })
  const data = hydrated ? result.data : undefined
  const isPending = result.isPending || !hydrated
  const mutation = useOptimisticList<string, { entryId: string; favourite: boolean }>(
    query.queryKey,
    ({ entryId, favourite }) => setFavouriteDatasheet({ data: { entryId, favourite } }),
    (previous, { entryId, favourite }) => withMember(previous, entryId, favourite),
  )
  const favourites = useMemo(() => new Set(data ?? []), [data])
  const { mutate } = mutation
  const toggleFavourite = useCallback((entryId: string) => mutate({ entryId, favourite: !favourites.has(entryId) }), [mutate, favourites])
  return { favourites, loading: enabled && isPending, toggleFavourite, pending: mutation }
}
