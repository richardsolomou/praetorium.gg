import type { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { uniqueBy } from '../../../core/collections'
import type { RosterActivity } from '../../../core/rosterTrending'
import type {
  discoveredRostersQuery,
  discoveredTournamentListsQuery,
  playedArmiesQuery,
  QueryData,
  trendingRostersQuery,
} from '../../queries'
import { SCREEN_ROWS } from './DiscoveredRosterSkeleton'
import type { WinningList } from './WinningListsPage'

type DiscoveredPage = QueryData<typeof discoveredRostersQuery>
type DiscoveredEntry = DiscoveredPage['rosters'][number]
/** A Discover row, or a saved one whose owner stays unnamed because only its unlisted link reaches it. */
export type Discovered = Omit<DiscoveredEntry, 'activity' | 'owner'> & { owner: DiscoveredEntry['owner'] | null }
export type PlayedArmy = Omit<QueryData<typeof playedArmiesQuery>['armies'][number], 'activityAt' | 'activity'>

/** A list as Discover and Saved show it, from whichever source it came. */
export type ListRow =
  | { source: 'community'; entry: Discovered }
  | { source: 'played'; army: PlayedArmy }
  | { source: 'tournament'; list: WinningList }
export type DiscoverRow = ListRow & { key: string; at: number; activity?: RosterActivity }

export const catalogueOf = (row: ListRow) =>
  (row.source === 'community' ? row.entry.roster : row.source === 'played' ? row.army : row.list).catalogueId

type Feed<Page> = { data?: { pages: Page[] } }
type Ranked = Feed<QueryData<typeof trendingRostersQuery>> & { isPending: boolean; hasNextPage: boolean }

/** The rows the feeds can order so far; null for a feed the filters leave out. */
export function discoverRows(feeds: {
  community: Feed<DiscoveredPage> | null
  battles: Feed<QueryData<typeof playedArmiesQuery>> | null
  tournament: Feed<QueryData<typeof discoveredTournamentListsQuery>> | null
  ranked: Ranked | null
}) {
  const communityPages = feeds.community?.data?.pages ?? []
  const battlePages = feeds.battles?.data?.pages ?? []
  const tournamentPages = feeds.tournament?.data?.pages ?? []
  const tournamentCursor = tournamentPages.at(-1)?.nextCursor
  /** The newest time each feed has yet to read past. */
  const unread = {
    community: communityPages.at(-1)?.nextCursor?.at ?? -Infinity,
    battles: battlePages.at(-1)?.nextCursor?.at ?? -Infinity,
    tournament: tournamentCursor ? Date.parse(tournamentCursor.date) : -Infinity,
  }
  const before = Math.max(unread.community, unread.battles, unread.tournament)
  const recent: DiscoverRow[] = [
    ...communityPages.flatMap((page) =>
      page.rosters.map((entry): DiscoverRow => ({
        source: 'community',
        key: `community:${entry.roster.id}`,
        at: entry.roster.updatedAt,
        activity: entry.activity,
        entry,
      })),
    ),
    ...battlePages.flatMap((page) =>
      page.armies.map((army): DiscoverRow => ({
        source: 'played',
        key: `played:${army.battle}:${army.player.id}`,
        at: army.activityAt,
        activity: army.activity,
        army,
      })),
    ),
    ...tournamentPages.flatMap((page) =>
      page.lists.map((list): DiscoverRow => ({
        source: 'tournament',
        key: `tournament:${list.id}`,
        at: Date.parse(list.event.date),
        activity: list.activity,
        list,
      })),
    ),
  ]
  const { ranked } = feeds
  const rankedRows: DiscoverRow[] = ranked?.data?.pages.flatMap((page) => page.rows) ?? []
  const rankFirst = Boolean(ranked && (ranked.isPending || ranked.hasNextPage))
  // Pages of ranked rows are read out before unranked ones are appended, and pages that could insert at or above the
  // newest unread time are waited for.
  const visible = rankFirst
    ? rankedRows
    : [...rankedRows, ...recent.filter((row) => row.at > before).sort((left, right) => right.at - left.at)]
  return { rows: uniqueBy(visible, (row) => row.key), rankFirst, unread, before }
}

type Query<Page> = ReturnType<typeof useInfiniteQuery<Page>>
type Queries = {
  community: Query<DiscoveredPage>
  battles: Query<QueryData<typeof playedArmiesQuery>>
  tournament: Query<QueryData<typeof discoveredTournamentListsQuery>>
  ranked: Query<QueryData<typeof trendingRostersQuery>>
}

/** Discover's rows as the page lists them, which its header follows, and the reads that fill it. `reads` names the feeds its filters keep. */
export function useDiscoverRows(queries: Queries, reads: Record<keyof Queries, boolean>) {
  const { community, battles, tournament, ranked } = queries
  const {
    rows: merged,
    rankFirst,
    unread,
    before,
  } = discoverRows({
    community: reads.community ? community : null,
    battles: reads.battles ? battles : null,
    tournament: reads.tournament ? tournament : null,
    ranked: reads.ranked ? ranked : null,
  })
  const recent = [reads.community && community, reads.battles && battles, reads.tournament && tournament]
  const awaited = rankFirst ? [ranked] : recent
  const pending = awaited.some((query) => query && query.isPending)
  const fetching = awaited.some((query) => query && query.isFetching)
  // Rows still showing the last filters' results load no more; a feed these filters leave out keeps its last results as
  // a placeholder forever, so only feeds read count.
  const updating = [...recent, reads.ranked && ranked].some((query) => query && query.isPlaceholderData)
  const canFetch = !updating && (rankFirst ? ranked.hasNextPage : before !== -Infinity)
  // Continue the source with the newest unread activity. A sparse page still advances its cursor.
  const next = rankFirst ? ranked : before === unread.community ? community : before === unread.battles ? battles : tournament
  const loadMore = () => void next.fetchNextPage({ cancelRefetch: false })
  // The feeds merge by date, so rows on screen stay until the new ones fill a screen or are all there are, or the list
  // would shrink to a row and regrow.
  const filled = !pending && !updating && (merged.length >= SCREEN_ROWS || !canFetch)
  const mergedKey = merged.map((row) => row.key).join(' ')
  const [held, setHeld] = useState({ key: '', rows: [] as DiscoverRow[] })
  if (filled && held.key !== mergedKey) setHeld({ key: mergedKey, rows: merged })
  const filling = !filled && !pending && !updating && canFetch && !fetching && !next.isFetchNextPageError
  useEffect(() => {
    if (filling) void next.fetchNextPage({ cancelRefetch: false })
  }, [filling, next])
  return { rows: filled ? merged : held.rows, rankFirst, pending, fetching, canFetch, filled, next, loadMore }
}
