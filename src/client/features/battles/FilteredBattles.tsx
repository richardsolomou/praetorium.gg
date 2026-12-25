import type { ComponentProps } from 'react'
import { battleFilterActive, type BattleOrder } from '../../../core/battleFilter'
import { BattleFeedList } from './BattleFeedList'
import { BattleFilters } from './BattleFilters'
import { battleFilterOf, type BattleListSearch } from './battleSearch'

/** One page's battles under their filters, which stay away until there is something to filter. */
export function FilteredBattles({
  source,
  search,
  onChange,
  signedIn,
  people,
  ...list
}: Omit<ComponentProps<typeof BattleFeedList>, 'filtered'> & {
  source: ComponentProps<typeof BattleFilters>['feed']
  search: BattleListSearch
  onChange: (next: BattleListSearch, order: BattleOrder | undefined) => void
  signedIn: boolean
  people: ComponentProps<typeof BattleFilters>['people']
}) {
  const { battles, feed, order } = list
  const filtered = battleFilterActive(battleFilterOf(search))
  return (
    <div className="space-y-4">
      {battles.length || filtered || order ? (
        <BattleFilters
          feed={source}
          search={search}
          onChange={(next) => onChange(next, order)}
          order={order}
          onOrder={(next) => onChange(search, next)}
          signedIn={signedIn}
          updating={feed.isPlaceholderData}
          people={people}
        />
      ) : null}
      <BattleFeedList {...list} filtered={filtered} />
    </div>
  )
}
