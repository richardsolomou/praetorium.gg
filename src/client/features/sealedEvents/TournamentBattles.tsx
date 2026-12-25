import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { battleFilterActive, type BattleOrder } from '../../../core/battleFilter'
import { SectionHeading } from '../../components/SectionHeading'
import { battlesFrom, sealedEventBattlesQuery } from '../../queries'
import type { Battle } from '../battles/battle'
import { FilteredBattles } from '../battles/FilteredBattles'
import { battleFilterOf, type BattleListSearch } from '../battles/battleSearch'
import type { SealedEvent } from './sealedEvent'

/**
 * Its own read, apart from the unfiltered one the rounds count from, so narrowing the list never changes who the page says
 * has played whom.
 */
export function TournamentBattles({
  sealedEvent,
  token,
  search,
  order,
  onChange,
  viewerId,
  label,
}: {
  sealedEvent: SealedEvent
  token: string
  search: BattleListSearch
  order?: BattleOrder
  onChange: (next: BattleListSearch, order: BattleOrder | undefined) => void
  viewerId: string | null
  label?: (battle: Battle) => string
}) {
  const filter = battleFilterOf(search)
  const filtered = battleFilterActive(filter)
  const feed = useInfiniteQuery({
    ...sealedEventBattlesQuery(token, sealedEvent.eventToken, filter, order),
    placeholderData: keepPreviousData,
  })
  const battles = battlesFrom(feed.data)
  const entrants = sealedEvent.entries.filter((entry) => entry.status === 'accepted')
  return (
    <section>
      {battles.length || !feed.isPending ? <SectionHeading title="Battles" count={filtered ? undefined : battles.length} /> : null}
      <FilteredBattles
        name="Battles"
        source={{ view: 'tournament', token, eventToken: sealedEvent.eventToken }}
        battles={battles}
        feed={feed}
        search={search}
        order={order}
        onChange={onChange}
        signedIn={Boolean(viewerId)}
        people={entrants.map((entry) => ({ id: entry.userId, name: entry.name, image: entry.image }))}
        viewerId={viewerId ?? undefined}
        label={label}
        empty={<p className="text-sm text-dim">No battles yet. Battles started from this page show up here.</p>}
      />
    </section>
  )
}
