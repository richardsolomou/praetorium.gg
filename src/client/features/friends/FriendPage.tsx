import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { EllipsisVertical, UserMinus, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { playerColour, sideColour } from '../../../core/playerColours'
import type { BattleOutcome } from '../../../core/standings'
import { fieldedIn } from '../../battleSummary'
import { AvatarStack } from '../../components/AvatarStack'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/Menu'
import { PageContent, PageHeader } from '../../components/Page'
import { SignInRequired } from '../../components/SignInRequired'
import { removeFriend } from '../../functions'
import { battlesFrom, friendshipsQuery, meQuery, playerProfileQuery } from '../../queries'
import { nameColour } from '../../playerName'
import { NewBattleButton } from '../battles/NewBattleButton'
import { BackToFriends } from './BackToFriends'
import { BattleHistory } from './BattleHistory'
import { FormDots, recordLabel } from './PlayedWith'
import { battlesWithQuery } from './playedWithQueries'
import { refreshFriends } from './refreshFriends'

export function FriendPage({ userId }: { userId: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: me } = useQuery(meQuery())
  const { data: friendships } = useQuery(friendshipsQuery())
  const { data: profile } = useQuery({ ...playerProfileQuery(me?.id ?? ''), enabled: Boolean(me) })
  const feed = useInfiniteQuery({ ...battlesWithQuery(userId), enabled: Boolean(me) })
  const [removing, setRemoving] = useState(false)
  const remove = useMutation({
    mutationFn: () => removeFriend({ data: { userId } }),
    onSuccess: async () => {
      await navigate({ to: '/friends' })
      await refreshFriends(queryClient)
    },
  })
  // The other player may end the friendship while the page is open.
  const gone = Boolean(friendships && !remove.isPending && !remove.isSuccess && !friendships.friends.some(({ id }) => id === userId))
  useEffect(() => {
    if (gone) void navigate({ to: '/users/$userId', params: { userId }, replace: true })
  }, [gone, navigate, userId])
  if (!me) return <SignInRequired title="Your friends" explanation="Sign in to see the battles you played together." />
  const friend = friendships?.friends.find((candidate) => candidate.id === userId)
  if (!friend) return null
  const record = profile?.record.opponents.find((opponent) => opponent.id === userId)
  return (
    <main className="w-full">
      <PageHeader
        icon={UserRound}
        listed={fieldedIn(battlesFrom(feed.data), (id) => id === userId)}
        colours={[sideColour(playerColour(friend)).text]}
        title={<span style={nameColour(friend)}>{friend.name}</span>}
        media={<AvatarStack people={[friend]} className="size-16 text-2xl sm:size-20" />}
        actions={
          <>
            <NewBattleButton source="friend" friend={friend} />
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`More for ${friend.name}`} />}>
                <EllipsisVertical />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem render={<Link to="/users/$userId" params={{ userId }} />}>
                  <UserRound /> View profile
                </DropdownMenuItem>
                <DropdownMenuItem opens variant="destructive" onClick={() => (remove.reset(), setRemoving(true))}>
                  <UserMinus /> Remove friend
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      <PageContent className="space-y-6">
        <BackToFriends />
        {record?.battles ? <HeadToHead friend={friend.name} record={record} /> : null}
        <BattleHistory
          battles={battlesFrom(feed.data)}
          viewerId={me.id}
          // A read that failed or is still on its way has not shown there are none.
          empty={feed.isSuccess ? 'No battles yet. Start the first with New battle.' : null}
          more={feed}
        />
      </PageContent>
      <ConfirmDialog
        open={removing}
        title={`Remove ${friend.name}?`}
        description="You stop seeing each other's friends-only battles, and rosters you lent each other go back to their owners."
        cancel="Keep friend"
        confirm="Remove friend"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onClose={() => setRemoving(false)}
        onConfirm={() => remove.mutate()}
      />
    </main>
  )
}

const STAT = 'min-w-0 px-2 py-2.5 max-sm:first:pl-(--phone-bleed) max-sm:last:pr-(--phone-bleed) sm:px-4 sm:py-3'

function HeadToHead({
  friend,
  record,
}: {
  friend: string
  record: { battles: number; won: number; lost: number; drawn: number; form: readonly BattleOutcome[] }
}) {
  return (
    <dl
      data-head-to-head
      aria-label={`You against ${friend}`}
      className="phone-bleed grid grid-cols-3 divide-x divide-edge border-y border-edge"
    >
      <div className={STAT}>
        <dt className="eyebrow">Your record</dt>
        <dd className="figure mt-1.5 text-3xl leading-none text-bone">{recordLabel(record)}</dd>
      </div>
      <div className={STAT}>
        <dt className="eyebrow">Battles</dt>
        <dd className="figure mt-1.5 text-3xl leading-none text-bone">{record.battles}</dd>
      </div>
      <div className={STAT}>
        <dt className="eyebrow">Latest</dt>
        <dd className="mt-1.5 flex h-7.5 items-center">
          <FormDots form={record.form} />
        </dd>
      </div>
    </dl>
  )
}
