import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Skeleton } from '@/components/ui/skeleton'
import { adminLeaderboardChecksQuery, adminLeaderboardExclusionsQuery } from '../../queries'
import { uniqueBy } from '../../../core/collections'
import { LoadMore } from '../../components/LoadMore'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { Problem } from '../../components/Problem'
import { SectionHeading } from '../../components/SectionHeading'
import { nameColour } from '../../playerName'
import { AdminBattleRow } from './AdminBattleRow'
import { AdminPlayerRanking } from './AdminPlayerRanking'

/** Battles on the leaderboard that look unusual, for an administrator to open and judge, above everything already kept off it. */
export function AdminLeaderboard() {
  const checks = useInfiniteQuery(adminLeaderboardChecksQuery())
  const exclusions = useQuery(adminLeaderboardExclusionsQuery())
  // A battle can move onto a later page while an earlier one is on screen.
  const listed = uniqueBy(checks.data?.pages.flatMap((page) => page.checks) ?? [], (check) => check.battle.token)
  const { players = [], battles = [] } = exclusions.data ?? {}
  const nothingKeptOff = exclusions.isSuccess && !players.length && !battles.length
  return (
    <div className="space-y-8">
      <section aria-labelledby="leaderboard-check">
        <SectionHeading id="leaderboard-check" title="Leaderboard check" count={checks.data?.pages[0]?.total} />
        <p className="text-sm text-dim">
          {checks.isSuccess && !listed.length
            ? 'No battle on the leaderboard looks unusual.'
            : 'Finished battles that count and look unusual, the most unusual first. These are hints: open the battle and decide. One that looks fine leaves the list until a new reason applies.'}
        </p>
        <div className="mt-4">
          {checks.isPending ? <Skeleton className="h-14 w-full" /> : null}
          {listed.map(({ battle, hints }) => (
            <AdminBattleRow key={battle.token} battle={battle} hints={hints} />
          ))}
          {checks.hasNextPage ? (
            <LoadMore loading={checks.isFetchingNextPage} onLoad={() => void checks.fetchNextPage()} className="mt-3 w-full">
              Show more battles
            </LoadMore>
          ) : null}
        </div>
        {checks.error ? <Problem error={checks.error} /> : null}
      </section>
      <section aria-labelledby="kept-off-leaderboard">
        <SectionHeading id="kept-off-leaderboard" title="Kept off the leaderboard" />
        <p className="text-sm text-dim">
          {nothingKeptOff ? 'Every battle and player counts.' : 'Put a battle or a player back and the ratings return to what they were.'}
        </p>
        <div className="mt-4">
          {players.map(({ keptOff, ...player }) => (
            <AdminPlayerRanking
              key={player.id}
              player={player}
              keptOff={keptOff}
              icon={<PlayerAvatar name={player.name} image={player.image} className="size-9 text-2xs" />}
              tile={false}
              title={
                <Link to="/users/$userId" params={{ userId: player.id }} className="hover:text-info" style={nameColour(player)}>
                  {player.name}
                </Link>
              }
            />
          ))}
          {battles.map((battle) => (
            <AdminBattleRow key={battle.token} battle={battle} />
          ))}
        </div>
        {exclusions.error ? <Problem error={exclusions.error} /> : null}
      </section>
    </div>
  )
}
