import { GuideHelp } from '../onboarding/GuideHelp'
import type { ReactNode } from 'react'
import { ShelfLink } from '../../components/ShelfLink'
import { SectionHeading } from '../../components/SectionHeading'
import type { Battle } from '../battles/battle'
import { BattleCard } from '../battles/BattleCard'

/** Whose game a card shows. */
type Whose = 'mine' | 'friends' | 'public'

export type LatestBattle = { whose: Whose; battle: Battle }

/** How many games the shelf shows. */
const SHOWN = 3

const LABEL: Record<Whose, string> = { mine: 'Your game', friends: "Friend's game", public: 'Public game' }

/** A slot left over once each kind has its one game goes to the next public game, then a friend's, then the player's. */
const TOP_UP: readonly Whose[] = ['public', 'friends', 'mine']

/**
 * The latest game of each kind, the player's own last result, a friend's and a stranger's, topped up to three from
 * the kinds that have more when one has none.
 *
 * The player's games still going lead the page in In progress, so theirs are finished ones. A friend's game is usually
 * public too, so a public game a friend sits in is left to the friends' kind and the public kind holds strangers' games.
 */
export function latestBattles(finished: readonly Battle[], friends: readonly Battle[], open: readonly Battle[]): LatestBattle[] {
  const seen = new Set<string>()
  const unseen = (battles: readonly Battle[]) =>
    battles.filter((battle) => {
      if (seen.has(battle.token)) return false
      seen.add(battle.token)
      return true
    })
  const pools: Record<Whose, Battle[]> = { mine: unseen(finished), friends: unseen(friends), public: unseen(open) }
  const taken: Record<Whose, number> = {
    mine: Math.min(1, pools.mine.length),
    friends: Math.min(1, pools.friends.length),
    public: Math.min(1, pools.public.length),
  }
  for (const whose of TOP_UP) {
    const left = SHOWN - taken.mine - taken.friends - taken.public
    taken[whose] = Math.min(pools[whose].length, taken[whose] + left)
  }
  return (['mine', 'friends', 'public'] as const).flatMap((whose) =>
    pools[whose].slice(0, taken[whose]).map((battle) => ({ whose, battle })),
  )
}

/** How many pages of public games Home reads, at most, looking for a stranger's game for the shelf. */
export const PUBLIC_PAGES_READ = 3

/**
 * Whether Home should read the next page of public games: every one loaded is one the shelf already holds as the
 * player's or a friend's, so it has no stranger's game, and the feed has more within the cap. A friend who played the
 * ten newest public games would otherwise leave the public slot to another friend's game.
 */
export function needsNextPublicPage(
  known: readonly Battle[],
  open: readonly Battle[],
  feed: { pages: number; hasNextPage: boolean },
): boolean {
  if (!feed.hasNextPage || feed.pages >= PUBLIC_PAGES_READ) return false
  const tokens = new Set(known.map((battle) => battle.token))
  return open.every((battle) => tokens.has(battle.token))
}

/** The signed-in home page's one shelf of battles, each card saying whose game it is, or nothing when there are none. */
export function HomeBattles({ battles, viewerId, action }: { battles: readonly LatestBattle[]; viewerId: string; action?: ReactNode }) {
  if (!battles.length) return null
  const firstPublic = battles.find(({ whose }) => whose === 'public')
  return (
    <section data-battle-shelf="Latest battles">
      <SectionHeading title="Latest battles" action={action} />
      <div className="phone-bleed">
        <ul className="card-stack">
          {battles.map((latest) => (
            // The Community guide points at a stranger's game, which only the public kind holds.
            <li key={latest.battle.token} data-onboarding={latest === firstPublic ? 'home-public' : undefined}>
              <BattleCard battle={latest.battle} viewerId={viewerId} label={LABEL[latest.whose]} />
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ShelfLink to="/battles" className="mt-3">
          All battles
        </ShelfLink>
        {/* The Community guide's way in, which walks to the public card, so it shows only beside one. */}
        {firstPublic ? <GuideHelp task="community">Watching games</GuideHelp> : null}
      </div>
    </section>
  )
}
