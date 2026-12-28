import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { EllipsisVertical, Swords, UserMinus, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { DropdownMenuItem } from '../../components/Menu'
import { PageHeader } from '../../components/Page'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { SignInRequired } from '../../components/SignInRequired'
import { removeFriend } from '../../functions'
import { battlesFrom, battlesQuery, friendshipsQuery, meQuery, playerProfileQuery } from '../../queries'
import { useNewBattle } from '../battles/NewBattle'
import { BattleHistory } from './BattleHistory'
import { PlayedWithLayout } from './PlayedWithLayout'
import { refreshFriends } from './refreshFriends'

export const battlesWithQuery = (userId: string) => battlesQuery({ player: { in: [userId], out: [] } })

export function FriendPage({ userId }: { userId: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: me } = useQuery(meQuery())
  const { data: friendships } = useQuery(friendshipsQuery())
  const { data: profile } = useQuery({ ...playerProfileQuery(me?.id ?? ''), enabled: Boolean(me) })
  const feed = useInfiniteQuery({ ...battlesWithQuery(userId), enabled: Boolean(me) })
  const startBattle = useNewBattle()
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
        title={friend.name}
        media={<PlayerAvatar name={friend.name} image={friend.image} className="size-14 text-lg" />}
        actions={
          <>
            <Button disabled={startBattle.isPending} onClick={() => startBattle.mutate({ friendId: userId })}>
              <Swords /> New battle
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`More for ${friend.name}`} />}>
                <EllipsisVertical />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem render={<Link to="/users/$userId" params={{ userId }} />}>
                  <UserRound /> View profile
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={() => (remove.reset(), setRemoving(true))}>
                  <UserMinus /> Remove friend
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      <PlayedWithLayout current={userId}>
        {record?.battles ? <HeadToHead you={record.won} them={record.lost} drawn={record.drawn} name={friend.name} /> : null}
        <BattleHistory
          battles={battlesFrom(feed.data)}
          viewerId={me.id}
          empty="No battles yet. Start the first with New battle."
          more={feed}
        />
      </PlayedWithLayout>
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

function HeadToHead({ you, them, drawn, name }: { you: number; them: number; drawn: number; name: string }) {
  const figure = (value: number, ahead: boolean) => (
    <dd className={cn('figure text-4xl leading-none', ahead ? 'text-bone' : 'text-dim')}>{value}</dd>
  )
  return (
    <dl data-head-to-head className="phone-bleed grid grid-cols-[1fr_auto_1fr] items-center gap-4 border-y border-edge bleed-px-2 py-4">
      <div className="flex min-w-0 flex-col-reverse items-center gap-1.5">
        <dt className="eyebrow max-w-full truncate text-dim">You</dt>
        {figure(you, you >= them)}
      </div>
      <div className="flex flex-col-reverse items-center gap-1.5">
        {drawn ? (
          <>
            <dt className="eyebrow text-dim">Drawn</dt>
            <dd className="figure text-xl leading-none text-dim">{drawn}</dd>
          </>
        ) : (
          <dt className="figure text-2xl leading-none text-faint">–</dt>
        )}
      </div>
      <div className="flex min-w-0 flex-col-reverse items-center gap-1.5">
        <dt className="eyebrow max-w-full truncate text-dim">{name}</dt>
        {figure(them, them >= you)}
      </div>
    </dl>
  )
}
