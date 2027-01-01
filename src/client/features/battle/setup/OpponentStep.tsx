import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PlayerTint } from '../battleColours'
import { Link } from '@tanstack/react-router'
import { Bell, Check, ChevronRight, type LucideIcon, QrCode, Smartphone, UserRoundPlus, Users } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import type { BattleView } from '../../../../core/battleView'
import { isPracticeSeat } from '../../../../core/newBattle'
import { battleInvitePath } from '../../../../core/notifications'
import { buttonClass } from '../../../components/buttonClass'
import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { PlayerAvatar } from '../../../components/PlayerAvatar'
import { Problem } from '../../../components/Problem'
import { SearchableSelect } from '../../../components/SearchableSelect'
import { seatOption } from '../../../components/Seats'
import { useQrCode } from '../../../components/useQrCode'
import {
  inviteToBattle,
  playBothSides,
  removeBattlePlayer,
  sealedEventBattleOptions,
  shareBattle,
  stopSharingBattle,
} from '../../../functions'
import { useNativeShare } from '../../../nativeBridge'
import { disambiguatedPlayerLabels } from '../../../playerLabels'
import { battleDraftQuery, battleQuery, opponentsQuery } from '../../../queries'
import { useOrigin } from '../../../useOrigin'
import { shareButtonLabel, useShareLink } from '../../../useShareLink'
import { cn } from '@/lib/utils'
import { tint } from '../battleTints'
import { PlayWithGroup } from './PlayWithGroup'
import { OUTLINE_TAG } from '../../../components/rosterSetup'

type Draft = NonNullable<ReturnType<typeof useDraft>['data']>

/** The draft state of a battle, read again whenever `table` changes; invalidating the battle's key reaches every version. */
export const useDraft = (token: string, table = '', enabled = true) => {
  const query = battleDraftQuery(token)
  return useQuery({ ...query, queryKey: [...query.queryKey, table], enabled })
}

/** Reads the table and its draft state again after someone joins or leaves. */
export const refreshTable = (queryClient: QueryClient, token: string) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: battleQuery(token).queryKey }),
    queryClient.invalidateQueries({ queryKey: battleDraftQuery(token).queryKey }),
  ])

export function useShareBattle(token: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => shareBattle({ data: { token } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: battleDraftQuery(token).queryKey }),
  })
}

export const playsEverySide = (view: BattleView) =>
  view.viewerId === view.creatorId && view.players.length > 1 && view.players.every((player) => player.isViewer || isPracticeSeat(player))

/** Gives every place the viewer plays back to the link, which the step and each played place's card offer. */
export function useInvitePlayersInstead(view: BattleView, onDone: () => Promise<unknown>) {
  return useMutation({
    mutationFn: async () => {
      for (const player of view.players.filter((candidate) => !candidate.isViewer && isPracticeSeat(candidate)))
        await removeBattlePlayer({ data: { token: view.token, playerId: player.id } })
    },
    onSettled: onDone,
  })
}

/** Fills every open place with one the viewer plays, which the step offers and an ally added while playing every side needs. */
export function usePlayEverySide(token: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => playBothSides({ data: { token } }),
    onSuccess: () => refreshTable(queryClient, token),
  })
}

export type Way = 'link' | 'friend' | 'both'

const WAYS = {
  link: { icon: QrCode, name: 'Share a link', detail: 'They scan a QR code or open the link, sign in and join' },
  friend: { icon: Users, name: 'Friends', detail: 'Invite a friend, or play with a group and keep score' },
  both: { icon: Smartphone, name: 'Track on this device', detail: 'You record both sides. It stays off the leaderboard' },
} as const satisfies Record<Way, { icon: LucideIcon; name: string; detail: string }>

function useInvitable(view: BattleView) {
  const { data: friends = [] } = useQuery(opponentsQuery())
  return friends.filter((friend) => !view.players.some((player) => player.id === friend.id))
}

export function OpponentStep({
  view,
  open: places,
  draft,
  both,
  asked = null,
  onFilled,
}: {
  view: BattleView
  /** Open places on each side. */
  open: readonly number[]
  draft: Draft | undefined
  both: ReturnType<typeof usePlayEverySide>
  asked?: Way | null
  /** Runs once every place is taken from here, which leaves nothing more to choose. */
  onFilled: () => void
}) {
  const queryClient = useQueryClient()
  const token = view.token
  const open = places.reduce((sum, count) => sum + count, 0)
  const refresh = () => refreshTable(queryClient, token)
  const people = useInvitable(view)
  const share = useShareBattle(token)
  const stop = useMutation({ mutationFn: () => stopSharingBattle({ data: { token } }), onSuccess: refresh })
  const playingAll = playsEverySide(view)
  const invite = draft?.invite ?? null
  const [groupToken, setGroupToken] = useState<string | null>(null)
  const [chosenWay, setWay] = useState<Way | 'none' | null>(null)
  const others = view.players.filter((player) => !player.isViewer)
  const removable = view.viewerId === view.creatorId
  // Playing both sides takes every open place, so it is offered only before anyone else has joined.
  const alone = view.players.length === 1 && open > 0
  const ways: Way[] = ['link', 'friend', ...(alone ? (['both'] as const) : [])]
  // A battle started from a friend, or already shared, opens on the invite that is out.
  const sent = invite?.invited.length ? 'friend' : invite ? 'link' : null
  const wanted = chosenWay === 'none' ? null : (chosenWay ?? asked ?? sent)
  const friends =
    people.length || invite?.invited.length ? (
      <InviteFriend token={token} people={people} invited={invite?.invited ?? []} onInvited={refresh} />
    ) : (
      <section className="space-y-3">
        <p className="text-sm text-dim">No friends to invite yet. Add one, and you can invite them to any battle.</p>
        <Link to="/friends" className={buttonClass({ className: 'h-11 w-full sm:w-auto' })}>
          <UserRoundPlus /> Add a friend
        </Link>
      </section>
    )
  // A way the table no longer offers goes back to the list.
  const way = wanted && ways.includes(wanted) ? wanted : null
  // The press belongs to the page and goes on once this is dismissed, when closing would shut whatever opened since.
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => void (here.current = false)
  }, [])
  const choose = (next: Way) => {
    setWay(next)
    if (next === 'link' && !invite) share.mutate()
    if (next === 'both')
      both.mutate(undefined, {
        onSuccess: () => {
          posthog.capture('battle_both_sides_played')
          if (here.current) onFilled()
        },
      })
  }
  // The table fills before the press that filled it is done, so the way back to inviting players doesn't show in between.
  if (chosenWay === 'both' && both.isPending) return <output className="block text-sm text-dim">Setting up every side…</output>
  if (playingAll) return <PlayingEverySide view={view} pending={both.isPending} error={both.error} onStopped={refresh} />
  return (
    <div className="space-y-4">
      {others.length ? <Joined view={view} removable={removable} onRemoved={refresh} /> : null}
      {open && !way ? (
        // Inside a dialog's body the rows run to its edges on a phone, their text on the gutter.
        <ul className="phone-bleed divide-y divide-edge border-y border-edge max-sm:first:border-t-0">
          {ways.map((candidate) => {
            const { icon: Icon, name, detail } = WAYS[candidate]
            return (
              <li key={candidate}>
                <button
                  type="button"
                  className="flex min-h-16 w-full items-center gap-3 bleed-px-0 py-2.5 text-left hover:bg-raised disabled:opacity-60"
                  disabled={both.isPending}
                  onClick={() => choose(candidate)}
                >
                  <Icon className="size-5 shrink-0 text-dim" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-bone">{name}</span>
                    <span className="block text-xs text-dim">
                      {candidate === 'both' && view.settings.teamBattle
                        ? 'You record every side and choose every army. It stays off the leaderboard'
                        : detail}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-parchment" aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      ) : open && way ? (
        <>
          {way === 'friend' ? (
            <div className="space-y-6">
              {/* Only who opened the battle seats people in it. */}
              {removable ? (
                <PlayWithGroup view={view} open={places} picked={groupToken} onPick={setGroupToken} onSeated={refresh} onFull={onFilled}>
                  {friends}
                </PlayWithGroup>
              ) : (
                friends
              )}
            </div>
          ) : way === 'both' ? (
            both.error ? (
              <Problem error={both.error} />
            ) : (
              <output className="block text-sm text-dim">Setting up every side…</output>
            )
          ) : invite ? (
            <SharedLink invite={invite.invite} open={open} stopping={stop.isPending} onStop={() => stop.mutate()} />
          ) : (
            <Button variant="outline" className="h-11 w-full sm:w-auto" disabled={share.isPending} onClick={() => share.mutate()}>
              <QrCode /> Show the QR code and link
            </Button>
          )}
          {share.error ? <Problem error={share.error} /> : stop.error ? <Problem error={stop.error} /> : null}
          {/* One way opened straight from the setup list goes back to it, which offers the others. */}
          {!asked && ways.length > 1 && !both.isPending ? (
            <Button variant="outline" size="sm" onClick={() => setWay('none')}>
              Add them another way
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

function PlayingEverySide({
  view,
  pending,
  error,
  onStopped,
}: {
  view: BattleView
  pending: boolean
  error: Error | null
  onStopped: () => Promise<unknown>
}) {
  const stop = useInvitePlayersInstead(view, onStopped)
  return (
    <div className="space-y-3">
      <p className="text-sm text-dim">
        You record every side and choose every army on this device. A battle tracked this way stays out of your record and the leaderboard.
      </p>
      {pending ? <output className="block text-sm text-dim">Adding your place…</output> : null}
      {error ? <Problem error={error} /> : null}
      <Button variant="outline" size="sm" disabled={stop.isPending || pending} onClick={() => stop.mutate()}>
        Invite players instead
      </Button>
      {stop.error ? <Problem error={stop.error} /> : null}
    </div>
  )
}

function Joined({ view, removable, onRemoved }: { view: BattleView; removable: boolean; onRemoved: () => Promise<unknown> }) {
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null)
  return (
    <ul className="space-y-2">
      {view.players
        .filter((player) => !player.isViewer)
        .map((player) => (
          <li key={player.id} className="flex flex-wrap items-center justify-between gap-3">
            <span className={cn('inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold', tint(player.side).text)}>
              <PlayerAvatar name={player.name} image={player.image ?? null} className="size-6 text-xs" />
              <PlayerTint playerId={player.id} className="break-words">
                {player.name}
              </PlayerTint>
              {player.automated ? (
                <span className={`${OUTLINE_TAG} ml-1 align-middle border-edge font-normal text-dim`}>On this device</span>
              ) : null}
            </span>
            {removable ? (
              <Button variant="outline" size="sm" onClick={() => setRemoving({ id: player.id, name: player.name })}>
                Remove
              </Button>
            ) : null}
          </li>
        ))}
      <RemovePlayerDialog token={view.token} player={removing} onClose={() => setRemoving(null)} onRemoved={onRemoved} />
    </ul>
  )
}

export function RemovePlayerDialog({
  token,
  player,
  onClose,
  onRemoved,
}: {
  token: string
  player: { id: string; name: string } | null
  onClose: () => void
  onRemoved: () => Promise<unknown>
}) {
  const remove = useMutation({
    mutationFn: (playerId: string) => removeBattlePlayer({ data: { token, playerId } }),
    onSuccess: async () => {
      onClose()
      await onRemoved()
    },
  })
  return (
    <ConfirmDialog
      open={player !== null}
      title={`Remove ${player?.name ?? 'them'}?`}
      description="Their place opens again and the link they used stops working. Share a new one to fill it."
      cancel="Keep them"
      confirm="Remove"
      destructive
      pending={remove.isPending}
      error={remove.error}
      onClose={() => {
        remove.reset()
        onClose()
      }}
      onConfirm={() => player && remove.mutate(player.id)}
    />
  )
}

function SharedLink({ invite, open, stopping, onStop }: { invite: string; open: number; stopping: boolean; onStop: () => void }) {
  const origin = useOrigin()
  const nativeShare = useNativeShare()
  const link = useShareLink('battle_link_shared')
  const url = origin ? `${origin}${battleInvitePath(invite)}` : null
  const { image, failed } = useQrCode(url, 176)
  return (
    <div className="grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
      {image ? (
        <img src={image} alt="QR code to join the battle" className="mx-auto size-44 rounded-lg bg-white sm:mx-0" />
      ) : (
        <div className="mx-auto grid size-44 place-items-center rounded-lg border border-edge bg-sunken sm:mx-0">
          {failed ? (
            <span className="px-3 text-center text-xs text-dim">No QR code. Share the link instead.</span>
          ) : (
            <QrCode className="size-8 text-faint" aria-hidden />
          )}
        </div>
      )}
      <div className="min-w-0 space-y-3">
        <p className="text-sm text-pretty text-dim">
          {open > 1 ? 'Whoever opens it signs in and picks a side.' : 'Whoever opens it signs in, joins and lands here.'}
        </p>
        <div className="flex min-w-0 items-center gap-2">
          <p className="min-w-0 flex-1 truncate rounded-lg border border-input bg-input/30 px-3 py-2.5 font-mono text-xs text-dim">
            {url ?? 'Preparing the link…'}
          </p>
          <Button
            variant="outline"
            className="h-10 shrink-0"
            disabled={!url}
            onClick={() => url && void link.share(url, 'Join my battle on Praetorium')}
          >
            {shareButtonLabel(link.shared, nativeShare, 'link')}
          </Button>
        </div>
        {link.problem ? <Problem error={link.problem} /> : null}
        <Button variant="ghost" size="sm" className="-mx-2 text-dim" disabled={stopping} onClick={onStop}>
          Stop sharing
        </Button>
      </div>
    </div>
  )
}

function InviteFriend({
  token,
  people,
  invited,
  onInvited,
}: {
  token: string
  people: { id: string; name: string; image: string | null }[]
  invited: { id: string; name: string }[]
  onInvited: () => Promise<unknown>
}) {
  // Opens on a friend already invited, such as one a battle was started for, so a shared hidden-list game is offered for them too.
  const [friendId, setFriendId] = useState(invited[0]?.id ?? '')
  const send = useMutation({
    mutationFn: (id: string) => inviteToBattle({ data: { token, friendId: id } }),
    onSuccess: onInvited,
  })
  // A friend in a hidden-list game with you may owe you that game instead, which is started from its group.
  const { data: games = [] } = useQuery({
    queryKey: ['sealed-event-battle-options', friendId],
    queryFn: () => sealedEventBattleOptions({ data: { opponentIds: [friendId] } }),
    enabled: Boolean(friendId),
  })
  const labels = disambiguatedPlayerLabels(people)
  const sent = invited.some((friend) => friend.id === friendId)
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="battle-friend" className="text-sm font-medium text-dim">
          Friend
        </Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <SearchableSelect
            id="battle-friend"
            ariaLabel="Friend"
            groups={[{ label: 'Friends', items: people.map((friend) => seatOption(friend, labels)) }]}
            value={friendId}
            onValueChange={setFriendId}
            placeholder="Choose a friend"
            searchPlaceholder="Search friends…"
            className="h-11 sm:flex-1"
          />
          <Button className="h-11" disabled={!friendId || sent || send.isPending} onClick={() => send.mutate(friendId)}>
            {sent ? <Check /> : <Bell />} {sent ? 'Invited' : 'Send invite'}
          </Button>
        </div>
      </div>
      {send.error ? <Problem error={send.error} /> : null}
      {invited.length ? (
        <p className="text-xs text-dim">
          Invited {invited.map((friend) => friend.name).join(', ')}. They join from their notification; until then the place stays open.
        </p>
      ) : null}
      {games.map((match) => (
        <Link
          key={match.eventToken}
          to="/tournaments/$token"
          params={{ token: match.token }}
          search={{ event: match.eventToken }}
          className="phone-bleed flex items-center gap-3 border-y border-edge px-[calc(--spacing(1)+var(--phone-bleed,0px))] py-3 hover:bg-raised"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{match.name}</span>
            <span className="block text-xs text-dim">You are both in this hidden-list game. Play it there instead.</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-parchment" aria-hidden />
        </Link>
      ))}
    </div>
  )
}
