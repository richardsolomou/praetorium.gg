import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { EllipsisVertical, UserMinus, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { BattleOutcome } from '../../../core/standings'
import { AvatarStack } from '../../components/AvatarStack'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { DropdownMenuItem } from '../../components/Menu'
import { SignInRequired } from '../../components/SignInRequired'
import { removeFriend } from '../../functions'
import { battlesFrom, friendshipsQuery, meQuery, playerProfileQuery } from '../../queries'
import { nameColour } from '../../playerName'
import { countLabel } from '../../text'
import { NewBattleButton } from '../battles/NewBattleButton'
import { BattleHistory } from './BattleHistory'
import { ConversationContent, ConversationHeader } from './FriendsLayout'
import { battlesWithQuery, FormDots } from './PlayedWith'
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
      <ConversationHeader
        title={friend.name}
        media={<AvatarStack people={[friend]} className="size-10" />}
        primary={<NewBattleButton source="friend" friend={friend} />}
        actions={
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
        }
      />
      <ConversationContent>
        {record?.battles ? <HeadToHead me={me} friend={friend} record={record} /> : null}
        <BattleHistory
          battles={battlesFrom(feed.data)}
          viewerId={me.id}
          empty="No battles yet. Start the first with New battle."
          more={feed}
        />
      </ConversationContent>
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

type Person = { id: string; name: string; image?: string | null; colour?: string | null }

function HeadToHead({
  me,
  friend,
  record,
}: {
  me: Person
  friend: Person
  record: { won: number; lost: number; drawn: number; form: readonly BattleOutcome[] }
}) {
  const figure = (value: number, ahead: boolean) => <span className={cn(!ahead && 'text-faint')}>{value}</span>
  const side = (person: Person, name: string) => (
    <span className="flex min-w-0 flex-col items-center gap-2">
      <AvatarStack people={[person]} className="size-14 text-lg" />
      <span className="max-w-full truncate text-sm font-semibold" style={nameColour(person)}>
        {name}
      </span>
    </span>
  )
  return (
    <section
      data-head-to-head
      aria-label={`You against ${friend.name}`}
      className="phone-bleed grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-y border-edge py-5 max-sm:-mt-4 max-sm:border-t-0"
    >
      {side(me, 'You')}
      <span className="flex flex-col items-center gap-2.5">
        <span className="figure text-5xl leading-none">
          {figure(record.won, record.won >= record.lost)}
          <span className="px-1.5 text-faint">–</span>
          {figure(record.lost, record.lost >= record.won)}
        </span>
        <FormDots form={record.form} />
        {record.drawn ? <span className="text-xs text-dim">{countLabel(record.drawn, 'draw')}</span> : null}
      </span>
      {side(friend, friend.name)}
    </section>
  )
}
