import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { BattleView } from '../../../core/battleView'
import { isGuestSeat, isPracticeSeat } from '../../../core/newBattle'
import { friendshipsQuery, playerProfileQuery } from '../../queries'
import { useNewBattle } from '../battles/NewBattle'
import { FriendAction } from '../friends/FriendAction'
import { RosterSharingPrompt } from '../rosters/RosterSharingPrompt'
import { recordSummary } from '../profile/recordSummary'
import { tint } from './battleTints'

/**
 * Where a seated account now stands against the person they played, and the step towards being friends with the
 * people at the table or towards the next game with a friend, in one quiet panel showing only the parts that apply.
 */
export function AfterBattle({ view }: { view: BattleView }) {
  const viewer = view.players.find((player) => player.isViewer)
  const others = view.players.filter((player) => player !== viewer)
  const accounts = others.filter((player) => !isGuestSeat(player.id) && !isPracticeSeat(player))
  const opponents = others.filter((player) => player.side !== viewer?.side)
  // A practice seat keeps the whole battle out of the record, so it has no standing to show.
  const rival = opponents.length === 1 && accounts.includes(opponents[0]!) && !view.players.some(isPracticeSeat) ? opponents[0]! : null
  const seated = viewer !== undefined && !isGuestSeat(viewer.id)
  const friendships = useQuery({ ...friendshipsQuery(), enabled: seated && accounts.length > 0 })
  const profile = useQuery({ ...playerProfileQuery(view.viewerId), enabled: seated && rival !== null })
  const again = useNewBattle()
  if (!seated) return null
  const strangers = friendships.data ? accounts.filter((person) => !friendships.data.friends.some(({ id }) => id === person.id)) : []
  const against = rival ? profile.data?.record.opponents.find(({ id }) => id === rival.id) : undefined
  const recording = rival !== null && (profile.isPending || against !== undefined)
  // Only a friend can be invited straight into a battle, so a stranger is offered the friend request first.
  const friend = rival && friendships.data?.friends.some(({ id }) => id === rival.id) ? rival : null
  if (!recording && !strangers.length) return null

  return (
    <aside
      data-after-battle
      data-onboarding="replay-record"
      aria-label="After the battle"
      className="flex flex-wrap items-center gap-3 border-b border-edge pb-3"
    >
      <div className="min-w-0 flex-1 basis-60 space-y-0.5">
        {recording && !against ? (
          <Skeleton className="h-5 w-56" />
        ) : rival && against ? (
          <p className="text-sm font-semibold text-bone">
            {against.battles > 1 ? (
              <>
                Against <span className={tint(rival.side).text}>{rival.name}</span>: {recordSummary(against)}
              </>
            ) : (
              <>
                Your first battle against <span className={tint(rival.side).text}>{rival.name}</span>.
              </>
            )}{' '}
            <Link
              to="/users/$userId"
              params={{ userId: view.viewerId }}
              search={{ opponentId: rival.id }}
              className="font-normal whitespace-nowrap text-info hover:text-bone"
            >
              Your record
            </Link>
          </p>
        ) : null}
        {strangers.length ? <p className="text-xs text-dim">Once you are friends, you can start battles with each other.</p> : null}
      </div>
      <div className="flex flex-wrap gap-2 max-sm:[&>button]:h-11">
        {strangers.map((person) => (
          <FriendAction key={person.id} person={person} event="battle_friend_requested" />
        ))}
        {friend ? (
          <Button
            size="sm"
            variant="outline"
            disabled={again.isPending}
            onClick={() =>
              again.mutate({
                friendId: friend.id,
                rosterId: viewer?.roster?.lentBy ? undefined : viewer?.roster?.id,
                source: 'after-battle',
              })
            }
          >
            Play {friend.name} again
          </Button>
        ) : null}
      </div>
    </aside>
  )
}

/** Offers to publish the saved list the viewer fielded, once the battle is over. */
export function AfterBattleSharing({ view }: { view: BattleView }) {
  const roster = view.players.find((player) => player.isViewer)?.roster
  if (!roster?.id || roster.lentBy) return null
  return <RosterSharingPrompt rosterId={roster.id} />
}
