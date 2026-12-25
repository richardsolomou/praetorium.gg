import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import type { BattleOrder } from '../../../core/battleFilter'
import type { Facet } from '../../../core/serviceRecord'
import { battlesFrom, playerBattlesQuery } from '../../queries'
import { FilteredBattles } from '../battles/FilteredBattles'
import { battleFilterOf, type BattleListSearch } from '../battles/battleSearch'

export function PlayerBattles({
  userId,
  search,
  order,
  onChange,
  opponents,
  signedIn,
  empty,
}: {
  userId: string
  search: BattleListSearch
  order?: BattleOrder
  onChange: (next: BattleListSearch, order: BattleOrder | undefined) => void
  opponents: readonly Facet[]
  signedIn: boolean
  empty: string
}) {
  const filter = battleFilterOf(search)
  const feed = useInfiniteQuery({ ...playerBattlesQuery(userId, filter, order), placeholderData: keepPreviousData })
  return (
    <FilteredBattles
      name="Player battles"
      source={{ view: 'player', userId }}
      battles={battlesFrom(feed.data)}
      feed={feed}
      search={search}
      order={order}
      onChange={onChange}
      signedIn={signedIn}
      people={opponents.map((opponent) => ({ id: opponent.value, name: opponent.label, image: opponent.image ?? null }))}
      empty={<p className="text-sm text-dim">{empty}</p>}
    />
  )
}
