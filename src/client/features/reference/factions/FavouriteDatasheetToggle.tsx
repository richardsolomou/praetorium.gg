import { useQuery } from '@tanstack/react-query'
import type { ListedEntries } from '../../../../core/listedUnits'
import { unitFavourite, useFavouriteDatasheets } from '../../../favouriteDatasheets'
import { meQuery } from '../../../queries'
import { FavouriteToggle } from './FavouriteToggle'

/** The account-backed favourite action for a datasheet; favourites list first. */
export function FavouriteDatasheetToggle({ entryId, listedAs, name }: { entryId: string; listedAs?: ListedEntries; name: string }) {
  const { data: me } = useQuery(meQuery())
  const saved = useFavouriteDatasheets(Boolean(me))
  const { loading, pending } = saved
  const { favourite, toggle } = unitFavourite(saved, entryId, listedAs)
  return (
    <FavouriteToggle
      name={name}
      list="favourite datasheets"
      favourite={favourite}
      pending={pending.isPending && pending.variables?.entryId === entryId}
      loading={loading}
      className="size-11 rounded-lg"
      onToggle={toggle}
    />
  )
}
