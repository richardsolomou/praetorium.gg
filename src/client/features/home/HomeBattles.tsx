import { Link } from '@tanstack/react-router'
import { Swords } from 'lucide-react'
import { playerOutcome } from '../../../core/standings'
import { RatingChange } from '../../components/RatingChange'
import { SectionHeading } from '../../components/SectionHeading'
import { ShelfLink } from '../../components/ShelfLink'
import { countLabel } from '../../text'
import type { Battle } from '../battles/battle'
import { readerSides, useBattleWhen } from '../battles/BattleCard'
import { ResultLetter } from '../battles/ResultLetter'
import { GuideHelp } from '../onboarding/GuideHelp'
import { HOME_LIST, HOME_ROW, RowChevron, SideMark, SideNames } from './homeRow'

const RESULTS_SHOWN = 3
const WATCHED_SHOWN = 3
/** How many of the watched games may be friends' while there are strangers' games to show too. */
const FRIENDS_SHOWN = 2

export type WatchedBattle = { whose: 'friends' | 'public'; battle: Battle }

const LABEL: Record<WatchedBattle['whose'], string> = { friends: "Friend's game", public: 'Public game' }

/** Two friends' games and a stranger's, either kind taking the other's empty places; a public game a friend sits in is the friend's. */
export function watchedBattles(mine: readonly Battle[], friends: readonly Battle[], open: readonly Battle[]): WatchedBattle[] {
  const seen = new Set(mine.map(({ token }) => token))
  const unseen = (battles: readonly Battle[]) =>
    battles.filter(({ token }) => {
      if (seen.has(token)) return false
      seen.add(token)
      return true
    })
  const theirs = unseen(friends)
  const strangers = unseen(open)
  const friendsShown = Math.max(FRIENDS_SHOWN, WATCHED_SHOWN - strangers.length)
  return [
    ...theirs.slice(0, friendsShown).map((battle) => ({ whose: 'friends' as const, battle })),
    ...strangers.map((battle) => ({ whose: 'public' as const, battle })),
  ].slice(0, WATCHED_SHOWN)
}

/** How many pages of public games Home reads, at most, looking for a stranger's game for the shelf. */
const PUBLIC_PAGES_READ = 3

/** Stalled while it reads, and after a failed read until a refetch succeeds. */
export type ReadFeed = { battles: readonly Battle[]; pages: number; hasNextPage: boolean; stalled: boolean }

/**
 * Both feeds run newest first ten at a time and every friend's game is public, so each public page needs one more friends'
 * page beside it to tell a stranger's game from a friend's.
 */
export function shelfPagesToRead(friends: ReadFeed, open: ReadFeed): { friends: boolean; open: boolean } {
  // A failed read waits for the feed's next good refetch, so a feed that is down is not asked again and again.
  if (friends.stalled || open.stalled) return { friends: false, open: false }
  const friendsCaughtUp = !friends.hasNextPage || friends.pages >= open.pages
  const tokens = new Set(friends.battles.map((battle) => battle.token))
  const readOpen =
    friendsCaughtUp && open.hasNextPage && open.pages < PUBLIC_PAGES_READ && open.battles.every((battle) => tokens.has(battle.token))
  return { friends: friends.hasNextPage && (readOpen || (!friendsCaughtUp && friends.pages < PUBLIC_PAGES_READ)), open: readOpen }
}

/**
 * A public page beyond the friends' pages read so far could hold a friend's game the shelf would call a stranger's, unless
 * the friends' feed has no more.
 */
export function shelfPublicPages<Page>(
  open: readonly Page[],
  friends: { pages: readonly unknown[] } | undefined,
  friendsHasNextPage: boolean,
): Page[] {
  return friends && !friendsHasNextPage ? [...open] : open.slice(0, friends?.pages.length ?? 0)
}

/** The rest of the player's games: those still going past the one the band leads with, then the latest results. */
export function HomeYourBattles({
  others,
  finished,
  viewerId,
}: {
  others: readonly Battle[]
  finished: readonly Battle[]
  viewerId: string
}) {
  if (!others.length && !finished.length) return null
  return (
    <section data-battle-shelf="Your battles">
      <SectionHeading title="Your battles" action={<ShelfLink to="/battles">All</ShelfLink>} />
      <ul className={HOME_LIST}>
        {others.length ? (
          <li>
            <OtherGames battles={others} viewerId={viewerId} />
          </li>
        ) : null}
        {finished.slice(0, RESULTS_SHOWN).map((battle) => (
          <li key={battle.token}>
            <ResultRow battle={battle} viewerId={viewerId} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function OtherGames({ battles, viewerId }: { battles: readonly Battle[]; viewerId: string }) {
  const opponents = [...new Set(battles.flatMap((battle) => readerSides(battle, viewerId)[1]?.players ?? []))]
  const only = battles.length === 1 ? battles[0] : undefined
  const row = (
    <>
      <Swords className="size-4 shrink-0 text-dim" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-bone/85">{countLabel(battles.length, 'other game')} in progress</span>
        {opponents.length ? <span className="block truncate text-xs text-dim">Against {opponents.join(', ')}</span> : null}
      </span>
      <RowChevron />
    </>
  )
  return only ? (
    <Link to="/battles/$token" params={{ token: only.token }} className={HOME_ROW}>
      {row}
    </Link>
  ) : (
    <Link to="/battles" className={HOME_ROW}>
      {row}
    </Link>
  )
}

function ResultRow({ battle, viewerId }: { battle: Battle; viewerId: string }) {
  const [ours, theirs] = readerSides(battle, viewerId)
  const { when } = useBattleWhen(battle)
  const outcome = playerOutcome(battle, viewerId)
  const change = battle.ratingChanges?.[viewerId]
  const faction = theirs?.seats.find((seat) => seat.faction)?.faction
  return (
    <Link to="/battles/$token" params={{ token: battle.token }} className={HOME_ROW}>
      {outcome ? <ResultLetter outcome={outcome} /> : null}
      <span className="min-w-0 flex-1">
        <SideNames side={theirs} className="text-sm leading-tight" />
        <span className="flex items-center gap-1.5 text-xs text-dim">
          <SideMark side={theirs} className="size-3.5" />
          <span className="truncate">
            {faction ? `${faction.displayName} · ` : null}
            {when}
          </span>
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="figure block text-base leading-tight whitespace-nowrap">
          {ours?.score ?? 0}–{theirs?.score ?? 0}
        </span>
        {change === undefined ? null : <RatingChange change={change} />}
      </span>
    </Link>
  )
}

/** Other players' latest games, each saying whether it is a friend's or a stranger's. */
export function HomeWatched({ battles }: { battles: readonly WatchedBattle[] }) {
  if (!battles.length) return null
  const firstPublic = battles.find(({ whose }) => whose === 'public')
  const title = !firstPublic
    ? "Friends' games"
    : battles.some(({ whose }) => whose === 'friends')
      ? 'Friends and public games'
      : 'Public games'
  return (
    <section data-battle-shelf={title}>
      <SectionHeading
        title={title}
        action={
          <span className="flex items-center gap-1">
            {/* The Community guide's way in, which walks to the public game, so it shows only beside one. */}
            {firstPublic ? <GuideHelp task="community">Watching games</GuideHelp> : null}
            <ShelfLink to="/battles" search={{ view: 'public' }}>
              All
            </ShelfLink>
          </span>
        }
      />
      <ul className={HOME_LIST}>
        {battles.map((watched) => (
          // The Community guide points at a stranger's game, which only the public kind holds.
          <li key={watched.battle.token} data-onboarding={watched === firstPublic ? 'home-public' : undefined}>
            <WatchedRow {...watched} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function WatchedRow({ whose, battle }: WatchedBattle) {
  const { idle, when } = useBattleWhen(battle)
  const live = battle.status === 'playing' && !idle
  return (
    <Link to="/battles/$token" params={{ token: battle.token }} className={HOME_ROW}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-2xs text-dim">
          {LABEL[whose]} · {live ? <span className="text-parchment">Live · Round {battle.round}</span> : when}
        </span>
        {readerSides(battle).map((side, at) => (
          <span key={side?.index ?? at} className="mt-0.5 flex items-center gap-2 text-sm">
            <SideMark side={side} className="size-4" />
            <SideNames side={side} className="min-w-0 flex-1" />
            {battle.status === 'setup' ? null : <span className="figure">{side?.score ?? 0}</span>}
          </span>
        ))}
      </span>
      <RowChevron />
    </Link>
  )
}
