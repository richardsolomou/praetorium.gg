import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import type { BattleOrder } from '../../../core/battleFilter'
import { battlesFrom, groupBattlesQuery } from '../../queries'
import type { Battle } from '../battles/battle'
import { FilteredBattles } from '../battles/FilteredBattles'
import { battleFilterOf, type BattleListSearch } from '../battles/battleSearch'
import type { Group } from './group'

export function GroupBattles({
  group,
  search,
  order,
  onChange,
  viewerId,
  label,
}: {
  group: Group
  search: BattleListSearch
  order?: BattleOrder
  onChange: (next: BattleListSearch, order: BattleOrder | undefined) => void
  viewerId: string | null
  label: (games: Readonly<Record<string, string>>) => (battle: Battle) => string
}) {
  const filter = battleFilterOf(search)
  const feed = useInfiniteQuery({ ...groupBattlesQuery(group.token, filter, order), placeholderData: keepPreviousData })
  const battles = battlesFrom(feed.data)
  const games = Object.assign({}, ...(feed.data?.pages.map((page) => page?.games) ?? [])) as Record<string, string>
  const members = group.members.filter((member) => member.status === 'accepted')
  return (
    <FilteredBattles
      name="Group battles"
      source={{ view: 'group', token: group.token }}
      battles={battles}
      feed={feed}
      search={search}
      order={order}
      onChange={onChange}
      signedIn={Boolean(viewerId)}
      people={members.map((member) => ({ id: member.userId, name: member.name, image: member.image }))}
      viewerId={viewerId ?? undefined}
      label={label(games)}
      empty={<p className="text-sm text-dim">No games yet. Members’ games show up here.</p>}
    />
  )
}
