import { GuideHelp } from '../onboarding/GuideHelp'
import type { ReactNode } from 'react'
import { ShelfLink } from '../../components/ShelfLink'
import { SectionHeading } from '../../components/SectionHeading'
import type { Battle } from '../battles/battle'
import { BattleCard } from '../battles/BattleCard'
import { BattleLines } from '../battles/BattleLines'

/** How many games each shelf shows. */
const SHOWN = 4
/** How many of the watched games may be friends' while there are strangers' games to show too. */
const FRIENDS_SHOWN = 2

export type WatchedBattle = { whose: 'friends' | 'public'; battle: Battle }

const LABEL: Record<WatchedBattle['whose'], string> = { friends: "Friend's game", public: 'Public game' }

/**
 * Other players' latest games: two friends' and two strangers', either kind taking the places the other leaves empty.
 *
 * A friend's game is usually public too, so a public game a friend sits in counts as the friend's, and a game the
 * player sits in is left to their own shelves.
 */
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
  const friendsShown = Math.max(FRIENDS_SHOWN, SHOWN - strangers.length)
  return [
    ...theirs.slice(0, friendsShown).map((battle) => ({ whose: 'friends' as const, battle })),
    ...strangers.map((battle) => ({ whose: 'public' as const, battle })),
  ].slice(0, SHOWN)
}

/** How many pages of public games Home reads, at most, looking for a stranger's game for the shelf. */
const PUBLIC_PAGES_READ = 3

/** A feed as Home has read it so far; stalled while it reads, and after a failed read until a refetch succeeds. */
export type ReadFeed = { battles: readonly Battle[]; pages: number; hasNextPage: boolean; stalled: boolean }

/**
 * Which feeds Home reads another page of, so the shelf finds a stranger's game when friends played all of the newest
 * public ones: the public feed while every game loaded from it is a friend's, up to the cap.
 *
 * Both feeds run newest first ten at a time, and every friend's game is a public one, so the friends' feed reaches as
 * deep as the public one only with as many pages. It reads one more beside each public page, up to the same cap, since
 * a public game past the loaded friends' games could be a friend's that the shelf would call a stranger's.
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
 * The public pages the shelf may take a stranger's game from. Every friend's game is a public one, in the same order ten
 * a page, so the first n public pages hold no friend's game past the first n friends' pages. A public page beyond the
 * friends' pages read so far, such as after a failed friends' read, could hold a friend's game the shelf would call a
 * stranger's; all of them are safe once the friends' feed has loaded and has no more. Before it loads, none is.
 */
export function shelfPublicPages<Page>(
  open: readonly Page[],
  friends: { pages: readonly unknown[] } | undefined,
  friendsHasNextPage: boolean,
): Page[] {
  return friends && !friendsHasNextPage ? [...open] : open.slice(0, friends?.pages.length ?? 0)
}

/** The player's latest finished games; the ones still going lead the page in In progress. */
export function HomeResults({ battles, viewerId, action }: { battles: readonly Battle[]; viewerId: string; action?: ReactNode }) {
  if (!battles.length) return null
  return (
    <section data-battle-shelf="Your results">
      <SectionHeading title="Your results" action={action} />
      <div className="phone-bleed">
        <BattleLines battles={battles.slice(0, SHOWN)} viewerId={viewerId} />
      </div>
      <ShelfLink to="/battles" className="mt-3">
        All my battles
      </ShelfLink>
    </section>
  )
}

/** Other players' latest games, each card saying whether it is a friend's or a stranger's. */
export function HomeWatched({ battles, viewerId, action }: { battles: readonly WatchedBattle[]; viewerId: string; action?: ReactNode }) {
  if (!battles.length) return null
  const firstPublic = battles.find(({ whose }) => whose === 'public')
  const title = battles.some(({ whose }) => whose === 'friends') ? 'Friends and public games' : 'Public games'
  return (
    <section data-battle-shelf={title}>
      <SectionHeading title={title} action={action} />
      <div className="phone-bleed">
        <ul className="card-stack">
          {battles.map((watched) => (
            // The Community guide points at a stranger's game, which only the public kind holds.
            <li key={watched.battle.token} data-onboarding={watched === firstPublic ? 'home-public' : undefined}>
              <BattleCard battle={watched.battle} viewerId={viewerId} label={LABEL[watched.whose]} compact />
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ShelfLink to="/battles" search={{ view: 'public' }} className="mt-3">
          All public games
        </ShelfLink>
        {/* The Community guide's way in, which walks to the public card, so it shows only beside one. */}
        {firstPublic ? <GuideHelp task="community">Watching games</GuideHelp> : null}
      </div>
    </section>
  )
}
