import { uniqueBy } from '../../../core/collections'
import type { RosterActivity } from '../../../core/rosterTrending'
import type {
  discoveredRostersQuery,
  discoveredTournamentListsQuery,
  playedArmiesQuery,
  QueryData,
  trendingRostersQuery,
} from '../../queries'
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

/** Discover's rows in the order the page lists them, which its header follows; null for a feed its filters leave out. */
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
