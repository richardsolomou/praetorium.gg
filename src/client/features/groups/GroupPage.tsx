import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowRight, Check, ChevronRight, EllipsisVertical, Link2, LogOut, Pencil, Play, Swords, Trash2, UserPlus, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { hiddenListGameOpen } from '../../../core/group'
import { FIXTURES_HASH, leagueFixtureOverdue } from '../../../core/groupLeague'
import { sealedEventSealingClosed } from '../../../core/sealedEvent'
import { AvatarStack } from '../../components/AvatarStack'
import { buttonClass } from '../../components/buttonClass'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { DropdownMenuItem } from '../../components/Menu'
import { PageHeader } from '../../components/Page'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { Problem } from '../../components/Problem'
import { SectionHeading } from '../../components/SectionHeading'
import { useDateFormatting, useMoment } from '../../dates'
import { deleteGroup, joinGroup, joinGroupLeague, leaveGroup, moderateGroupMember, removeGroupMember } from '../../functions'
import { useNativeShare } from '../../nativeBridge'
import { nameColour } from '../../playerName'
import {
  battlesFrom,
  groupBattlesQuery,
  groupLeagueQuery,
  groupPastLeaguesQuery,
  groupQuery,
  groupStandingsQuery,
  meQuery,
  type QueryData,
} from '../../queries'
import { countLabel } from '../../text'
import { useNow } from '../../useNow'
import { shareButtonLabel } from '../../useShareLink'
import { BattleShelf } from '../battles/BattleShelf'
import type { Battle } from '../battles/battle'
import { BattleHistory, type HistoryNote } from '../friends/BattleHistory'
import { AddPeopleDialog } from '../friends/PickFriends'
import { recordLabel } from '../friends/PlayedWith'
import { PlayedWithLayout } from '../friends/PlayedWithLayout'
import { Standings } from '../leaderboard/Standings'
import { inviteFeedbackText, useInviteShare } from '../sealedEvents/SealedEventActions'
import { eventName, namesPhrase } from '../sealedEvents/sealedEvent'
import { memberNameOf, useGroupRefresh, usePlayGroupGame, type Group, type GroupTab } from './group'
import { GroupHiddenListGame, unplayedOpponents } from './GroupHiddenListGame'
import { GroupLeague, NoteButton, PastLeague } from './GroupLeague'
import { HeadToHead } from './HeadToHead'
import { NewGameDialog, type GameKind } from './NewGame'
import { RenameGroupDialog } from './RenameGroupDialog'
import { RunningFold } from './RunningFold'

type Member = Group['members'][number]
type GroupTable = NonNullable<QueryData<typeof groupStandingsQuery>>
type League = NonNullable<QueryData<typeof groupLeagueQuery>>
type Game = Group['games'][number]

export function GroupPage({ token, game, tab }: { token: string; game?: string; tab?: GroupTab }) {
  const navigate = useNavigate()
  const { data: me } = useQuery(meQuery())
  const { data: group } = useQuery(groupQuery(token))
  useEffect(() => {
    if (group === null) void navigate({ to: '/friends' })
  }, [group, navigate])
  if (!group) return null
  return <GroupScreen group={group} viewerId={me?.id ?? null} highlight={game} tab={tab} />
}

function GroupScreen({
  group,
  viewerId,
  highlight,
  tab,
}: {
  group: Group
  viewerId: string | null
  highlight: string | undefined
  tab: GroupTab | undefined
}) {
  const navigate = useNavigate()
  const refresh = useGroupRefresh(group.token)
  const { data: table } = useQuery(groupStandingsQuery(group.token))
  const { data: league } = useQuery(groupLeagueQuery(group.token))
  const { data: pastLeagues } = useQuery(groupPastLeaguesQuery(group.token))
  const feed = useInfiniteQuery(groupBattlesQuery(group.token))
  const [newGame, setNewGame] = useState<GameKind | null>(null)
  const [open, setOpen] = useState<'add' | 'people' | 'rename' | 'delete' | 'leave' | null>(null)
  const isOwner = viewerId === group.ownerId
  const own = group.members.find((member) => member.userId === viewerId) ?? null
  const member = own?.status === 'accepted'
  const accepted = group.members.filter((candidate) => candidate.status === 'accepted')
  const others = accepted.filter((candidate) => candidate.userId !== viewerId)
  const invite = useInviteShare(`/groups/${group.token}`, group.name, 'group_invite_shared')
  const shareLabel = shareButtonLabel(invite.feedback, useNativeShare(), 'invite')
  const now = useNow(group.games.map((game) => game.pastAt))
  const playing = new Set(table?.playing)
  const current = group.games.filter((game) => hiddenListGameOpen(game, now))
  // A game whose day has ended still has a battle on, so it stays current, read only, until that battle ends.
  const live = group.games.filter((game) => !hiddenListGameOpen(game, now) && playing.has(game.token))
  const past = group.games.filter((game) => !hiddenListGameOpen(game, now) && !playing.has(game.token))
  const show = (next: GroupTab | undefined, game?: string, hash = game ? `game-${game}` : undefined) =>
    void navigate({
      to: '/groups/$token',
      params: { token: group.token },
      search: { tab: next, game },
      hash,
      replace: true,
      resetScroll: false,
    })
  const { date } = useDateFormatting()
  const rounds = new Map([
    ...(pastLeagues?.flatMap((ended) => ended.rounds) ?? []),
    ...(league?.fixtures.flatMap((fixture) => (fixture.battle ? [[fixture.battle.token, fixture.round] as const] : [])) ?? []),
  ])
  const games: Record<string, string> = Object.assign({}, table?.games, ...(feed.data?.pages.map((page) => page?.games) ?? []))
  const gameLabel = (battle: Battle) => {
    const round = rounds.get(battle.token)
    return games[battle.token] ? 'Hidden lists' : round === undefined ? undefined : `Round ${round}`
  }
  // Anything still being played is above the history, under what is on now.
  const onNow = new Set(table?.active.map((battle) => battle.token))
  const history = battlesFrom(feed.data).filter((battle) => !onNow.has(battle.token))
  const joinedByDay = Map.groupBy(
    accepted.filter((person) => person.userId !== group.ownerId),
    (person) => date(Number(person.joinedAt)),
  )
  // A game can close ahead of the day it was planned for, and the history holds nothing from the future.
  const closedAt = (game: Game) => (game.playsAt && game.playsAt <= now ? game.playsAt : (game.revealedAt ?? game.createdAt))
  const notes: HistoryNote[] = [
    ...[...joinedByDay].map(([day, people]) => ({
      key: `joined-${day}`,
      at: Math.max(...people.map((person) => Number(person.joinedAt))),
      content: `${namesPhrase(people.map((person) => (person.userId === viewerId ? 'You' : person.name)))} joined`,
    })),
    // Friends picked with a new group join in the same moment it starts, and an equal moment keeps this order.
    { key: 'made', at: group.createdAt, content: `${viewerId === group.ownerId ? 'You' : group.ownerName} started this group` },
    ...(pastLeagues ?? []).map((ended) => ({
      key: ended.id,
      at: ended.endedAt,
      content: <PastLeague group={group} past={ended} />,
    })),
    ...past.map((game) => ({
      key: game.token,
      at: closedAt(game),
      content: (
        <PastHiddenListGame
          group={group}
          game={game}
          viewerId={viewerId}
          open={game.token === highlight}
          title={`Hidden lists · ${date(closedAt(game))} · ${countLabel(game.players.length, 'list')}`}
        />
      ),
    })),
  ]
  const remove = useMutation({
    mutationFn: () => deleteGroup({ data: { token: group.token } }),
    onSettled: refresh,
    onSuccess: () => navigate({ to: '/friends' }),
  })
  const leave = useMutation({
    mutationFn: () => leaveGroup({ data: { token: group.token } }),
    onSettled: refresh,
    onSuccess: () => setOpen(null),
  })

  return (
    <main className="w-full">
      <PageHeader
        title={group.name}
        media={
          <AvatarStack
            className="size-14 text-sm"
            people={(others.length ? others : accepted).map(({ userId, name, image }) => ({ id: userId, name, image }))}
          />
        }
        actions={
          member ? (
            <>
              <Button data-onboarding="group-new-game" onClick={() => setNewGame('battle')}>
                <Swords /> New battle
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`More for ${group.name}`} />}>
                  <EllipsisVertical />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem onClick={() => setOpen('add')}>
                    <UserPlus /> Add people
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={invite.share}>
                    <Link2 /> {shareLabel}
                  </DropdownMenuItem>
                  {group.organizer ? (
                    <DropdownMenuItem onClick={() => setOpen('rename')}>
                      <Pencil /> Rename
                    </DropdownMenuItem>
                  ) : null}
                  {isOwner ? (
                    <DropdownMenuItem variant="destructive" onClick={() => (remove.reset(), setOpen('delete'))}>
                      <Trash2 /> Delete group
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem variant="destructive" onClick={() => (leave.reset(), setOpen('leave'))}>
                      <LogOut /> Leave group
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : null
        }
      >
        <button
          type="button"
          className="-my-1 flex max-w-full items-center gap-1 py-1 text-left text-sm text-dim hover:text-bone"
          onClick={() => setOpen('people')}
        >
          <span className="truncate">{[...(member ? ['You'] : []), ...others.map((person) => person.name)].join(', ')}</span>
          <ChevronRight className="size-4 shrink-0" aria-hidden />
        </button>
        {invite.feedback ? (
          <p aria-live="polite" className="mt-2 text-xs text-dim">
            {inviteFeedbackText(invite.feedback)}
          </p>
        ) : null}
      </PageHeader>

      <PlayedWithLayout current={group.token}>
        {member && viewerId ? (
          <GroupNext
            group={group}
            table={table}
            league={league}
            viewerId={viewerId}
            games={current}
            now={now}
            label={(battle) => gameLabel(battle) ?? 'Battle'}
            onShow={(game, hash) => show(undefined, game, hash)}
          />
        ) : (
          <JoinGroup group={group} viewerId={viewerId} own={own} onWithdraw={() => (leave.reset(), setOpen('leave'))} />
        )}
        <JoinRequests group={group} />
        {table ? <ScoreStrip table={table} viewerId={viewerId} onAll={() => show('leaderboard')} /> : null}
        <OnNow
          group={group}
          open={current}
          live={live}
          league={league}
          table={table}
          member={member}
          viewerId={viewerId}
          label={gameLabel}
        />
        <BattleHistory
          battles={history}
          notes={notes}
          viewerId={viewerId ?? undefined}
          label={gameLabel}
          empty={onNow.size ? null : member ? 'No battles yet. Start the first with New battle.' : 'No battles yet.'}
          more={feed}
        />
      </PlayedWithLayout>

      {member && viewerId ? (
        <>
          <NewGameDialog
            group={group}
            viewerId={viewerId}
            kind={newGame}
            onKindChange={setNewGame}
            onClose={() => setNewGame(null)}
            onLeagueStarted={() => show(undefined, undefined, FIXTURES_HASH)}
          />
          <AddPeopleDialog
            token={group.token}
            memberIds={accepted.map((person) => person.userId)}
            open={open === 'add'}
            onOpenChange={(next) => setOpen(next ? 'add' : null)}
          />
          <RenameGroupDialog group={group} open={open === 'rename'} onOpenChange={(next) => setOpen(next ? 'rename' : null)} />
        </>
      ) : null}
      <Dialog open={open === 'people'} onOpenChange={(next) => setOpen(next ? 'people' : null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle className="text-2xl">{countLabel(accepted.length, 'person', 'people')}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <Members group={group} viewerId={viewerId} isOwner={isOwner} />
          </DialogBody>
          {member ? (
            <DialogFooter>
              <Button variant="outline" onClick={invite.share}>
                {invite.feedback === 'copied' ? <Check /> : <Link2 />} {shareLabel}
              </Button>
              <Button onClick={() => setOpen('add')}>
                <UserPlus /> Add people
              </Button>
            </DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog open={tab === 'leaderboard'} onOpenChange={(next) => show(next ? 'leaderboard' : undefined)}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle className="text-2xl">{group.name}</DialogTitle>
            <DialogDescription>Everyone starts at 1000, and beating a higher-rated player gains more.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-8">
            <GroupLeaderboard table={table} viewerId={viewerId} />
            {table ? <HeadToHead summary={table.summary} members={group.members} /> : null}
          </DialogBody>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={open === 'delete'}
        title={`Delete ${group.name}?`}
        description="This removes the group and its score for everyone in it. Your battles stay."
        cancel="Keep group"
        confirm="Delete group"
        pendingLabel="Deleting…"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onClose={() => setOpen(null)}
        onConfirm={() => remove.mutate()}
      />
      <ConfirmDialog
        open={open === 'leave'}
        title={member ? `Leave ${group.name}?` : 'Withdraw your request?'}
        description={member ? 'You come off its leaderboard. Rejoin and your results come back.' : 'You can ask again later.'}
        cancel="Stay"
        confirm={member ? 'Leave group' : 'Withdraw'}
        pendingLabel="Leaving…"
        destructive
        pending={leave.isPending}
        error={leave.error}
        onClose={() => setOpen(null)}
        onConfirm={() => leave.mutate()}
      />
    </main>
  )
}

const STRIP_SHOWN = 4

/** The group's score at a glance; pressing it opens the whole table. */
function ScoreStrip({ table, viewerId, onAll }: { table: GroupTable; viewerId: string | null; onAll: () => void }) {
  const { rows } = table.table
  if (!rows.length) return null
  const head = rows.slice(0, STRIP_SHOWN)
  const own = rows.find((row) => row.id === viewerId)
  const shown = own && !head.includes(own) ? [...head.slice(0, -1), own] : head
  return (
    <button
      type="button"
      data-group-score
      aria-label="Open the leaderboard"
      className="phone-bleed group flex items-center border-y border-edge text-left hover:bg-raised max-sm:w-[calc(100%+2*var(--gutter))] sm:w-full"
      onClick={onAll}
    >
      <span className="grid min-w-0 flex-1 auto-cols-fr grid-flow-col divide-x divide-edge">
        {shown.map((row) => (
          <span key={row.id} className="flex min-w-0 flex-col items-center gap-1 px-1.5 py-3">
            <span className="flex max-w-full items-center gap-1.5 text-xs">
              <span className="readout text-faint">{rows.indexOf(row) + 1}</span>
              <span className="truncate font-semibold" style={nameColour(row)}>
                {row.id === viewerId ? 'You' : row.name}
              </span>
            </span>
            <span className="figure text-2xl leading-none text-bone">{recordLabel(row)}</span>
          </span>
        ))}
      </span>
      <ChevronRight className="mr-3 size-4 shrink-0 text-faint group-hover:text-parchment" aria-hidden />
    </button>
  )
}

function JoinGroup({
  group,
  viewerId,
  own,
  onWithdraw,
}: {
  group: Group
  viewerId: string | null
  own: Member | null
  onWithdraw: () => void
}) {
  const refresh = useGroupRefresh(group.token)
  const join = useMutation({ mutationFn: () => joinGroup({ data: { token: group.token } }), onSettled: refresh })
  const detail = own
    ? `${group.ownerName} or an admin needs to accept you.`
    : group.admission === 'approval'
      ? 'An organizer accepts each request. Once you’re in, your games against members go on the leaderboard.'
      : 'Once you’re in, your games against members go on the leaderboard.'
  return (
    // First under the page's header on a phone, it sits on the header's bottom rule rather than drawing a second one under it.
    <section
      data-group-status
      aria-labelledby="group-status"
      className="phone-bleed border-y border-edge bleed-px-0 py-4 max-sm:-mt-4 max-sm:border-t-0"
    >
      <h2 id="group-status" className="text-2xl leading-tight">
        {own ? 'Request sent' : 'Join this group'}
      </h2>
      <p className="mt-1.5 text-sm text-dim">{detail}</p>
      {own ? (
        <Button variant="outline" className="mt-4 w-full pointer-coarse:h-11" onClick={onWithdraw}>
          <LogOut /> Withdraw request
        </Button>
      ) : viewerId ? (
        <Button size="lg" className="mt-4 w-full pointer-coarse:h-11" disabled={join.isPending} onClick={() => join.mutate()}>
          <UserPlus /> {group.admission === 'approval' ? 'Ask to join' : 'Join group'}
        </Button>
      ) : (
        <Link
          to="/sign-in"
          search={{ next: `/groups/${group.token}` }}
          className={buttonClass({ size: 'lg', className: 'mt-4 w-full pointer-coarse:h-11' })}
        >
          Sign in to join
        </Link>
      )}
      {join.error ? <Problem error={join.error} className="mt-2" /> : null}
    </section>
  )
}

/** What the group has going, a line each, then the reader's battles the card above doesn't already show. */
function OnNow({
  group,
  open,
  live,
  league,
  table,
  member,
  viewerId,
  label,
}: {
  group: Group
  open: Game[]
  live: Game[]
  league: League | null | undefined
  table: GroupTable | null | undefined
  member: boolean
  viewerId: string | null
  label: (battle: Battle) => string | undefined
}) {
  // A current game lists its own battles, so they aren't repeated beneath it.
  const shown = new Set([...open, ...live].map((game) => game.token))
  const active = (table?.active ?? []).slice(member ? 1 : 0).filter((battle) => !shown.has(table?.games[battle.token] ?? ''))
  if (!shown.size && !league && !active.length) return null
  return (
    <section>
      <SectionHeading title="On now" />
      <div className="phone-bleed">
        {[...open, ...live].map((game) => (
          <RunningFold key={game.token} hash={`game-${game.token}`} title="Hidden lists" detail={gameProgress(game)}>
            <GroupHiddenListGame group={group} game={game} viewerId={viewerId} embedded={live.includes(game)} />
          </RunningFold>
        ))}
        {league ? (
          <RunningFold
            hash={FIXTURES_HASH}
            title="Fixtures"
            detail={leagueProgress(league)}
            openAtFirst={!league.published || league.complete}
          >
            <GroupLeague group={group} viewerId={viewerId} member={member} />
          </RunningFold>
        ) : null}
        {active.length ? (
          <div className="-mt-px">
            <BattleShelf
              name="Your group battles"
              battles={active}
              viewerId={viewerId ?? undefined}
              label={(battle) => label(battle) ?? ''}
            />
          </div>
        ) : null}
      </div>
    </section>
  )
}

const gameProgress = (game: Game) =>
  game.revealedAt === null
    ? `${countLabel(game.players.filter((player) => player.sealed).length, 'list')} sealed`
    : game.battles
      ? `${countLabel(game.battles, 'battle')} played`
      : 'Lists are out'

function leagueProgress(league: League) {
  if (!league.published) return `${countLabel(league.players.length, 'player')} so far`
  if (league.complete) return 'Finished'
  const games = league.fixtures.filter((fixture) => fixture.bId !== null && fixture.status !== 'void')
  return `${games.filter((fixture) => fixture.status === 'finished').length} of ${countLabel(games.length, 'game')} played`
}

/**
 * In the order they hold the group up: a battle under way, a list to seal, revealed lists to play, then the next
 * fixture.
 */
function GroupNext({
  group,
  table,
  league,
  viewerId,
  games,
  now,
  label,
  onShow,
}: {
  group: Group
  table: GroupTable | null | undefined
  league: League | null | undefined
  viewerId: string
  games: Game[]
  now: number
  label: (battle: Battle) => string
  onShow: (game?: string, hash?: string) => void
}) {
  const play = usePlayGroupGame(group.token, league?.game?.token)
  const refresh = useGroupRefresh(group.token)
  const join = useMutation({ mutationFn: () => joinGroupLeague({ data: { token: group.token } }), onSettled: refresh })
  const moment = useMoment()
  const nameOf = memberNameOf(group)
  const battle = table?.active[0]
  const toSeal = games.find(
    (game) =>
      game.revealedAt === null &&
      !sealedEventSealingClosed(game, now) &&
      !game.players.some((player) => player.userId === viewerId && player.sealed),
  )
  const toPlay = games.find((game) => game.revealedAt !== null && unplayedOpponents(game, viewerId).length)
  const fixture = league?.published
    ? league.fixtures
        .filter((candidate) => candidate.status === 'open' && candidate.key && (candidate.aId === viewerId || candidate.bId === viewerId))
        .toSorted((a, b) => a.round - b.round)[0]
    : undefined
  // Fixtures published just before the reader joins refuse them, so the card stays up to say why.
  const outside = league && !league.players.some((player) => player.userId === viewerId)
  const joinable = outside && !league.published
  const goTo = (text: string, game?: string) => (
    <Button
      variant="outline"
      className="w-full pointer-coarse:h-11 sm:w-auto"
      onClick={() => onShow(game, game ? undefined : FIXTURES_HASH)}
    >
      <ArrowRight /> {text}
    </Button>
  )

  let next: { context?: string; title: string; detail: string; action: ReactNode }
  if (battle) {
    const side = battle.sides[battle.playerIds.indexOf(viewerId)]
    const allies = battle.players.filter((_, index) => battle.playerIds[index] !== viewerId && battle.sides[index] === side)
    const opponents = namesPhrase(battle.players.filter((_, index) => battle.sides[index] !== side))
    next = {
      context: label(battle),
      title: 'Your battle is on',
      detail: allies.length ? `With ${namesPhrase(allies)}, against ${opponents}.` : `Against ${opponents}.`,
      action: (
        <Link
          to="/battles/$token"
          params={{ token: battle.token }}
          className={buttonClass({ className: 'w-full pointer-coarse:h-11 sm:w-auto' })}
        >
          <Play /> Resume battle
        </Link>
      ),
    }
  } else if (toSeal) {
    next = {
      context: 'Hidden-list game',
      title: 'Seal your list',
      detail: `${eventName({ ...toSeal, tournament: null, group })}. ${toSeal.sealBy ? `Lists are due ${moment(toSeal.sealBy)}.` : 'The lists are revealed together once everyone has sealed.'}`,
      action: goTo('Go to the game', toSeal.token),
    }
  } else if (toPlay) {
    next = {
      context: 'Hidden-list game',
      title: 'The lists are out',
      detail: `Play ${namesPhrase(unplayedOpponents(toPlay, viewerId).map((player) => nameOf(player.userId)))} from ${eventName({ ...toPlay, tournament: null, group })}.`,
      action: goTo('Go to the game', toPlay.token),
    }
  } else if (fixture && league?.game && !league.game.sealedIds.includes(viewerId)) {
    next = {
      context: `Round ${fixture.round}`,
      title: 'Seal a replacement list',
      detail: 'An organizer unsealed your list. Your games start once you seal a corrected one.',
      action: goTo('Go to your list'),
    }
  } else if (fixture && league) {
    const deadline = league.deadlines[fixture.round - 1] ?? null
    const opponent = fixture.aId === viewerId ? fixture.bId! : fixture.aId
    next = {
      context: `Round ${fixture.round}`,
      title: `Play ${nameOf(opponent)}`,
      detail:
        deadline === null
          ? 'Rounds can be played in any order.'
          : leagueFixtureOverdue(fixture.status, deadline, now)
            ? `This was due ${moment(deadline)}. Nothing is scored for it until it’s played.`
            : `Due ${moment(deadline)}.`,
      action: (
        <Button
          className="w-full pointer-coarse:h-11 sm:w-auto"
          disabled={play.isPending}
          onClick={() => play.mutate({ opponentIds: [opponent], fixture: fixture.key! })}
        >
          <Swords /> Start battle
        </Button>
      ),
    }
  } else if (joinable || (outside && join.error)) {
    next = {
      title: 'Join the next game',
      detail: 'Everyone who joins before the fixtures are published plays every other player once.',
      action: league.game ? (
        goTo('Go to seal a list')
      ) : (
        <>
          <Button className="w-full pointer-coarse:h-11 sm:w-auto" disabled={!joinable || join.isPending} onClick={() => join.mutate()}>
            <UserPlus /> Join
          </Button>
          {join.error ? <Problem error={join.error} /> : null}
        </>
      ),
    }
  } else return null
  return (
    // First under the page's header on a phone, it sits on the header's bottom rule rather than drawing a second one under it.
    <section data-group-next aria-labelledby="group-next" className="phone-bleed border-y border-edge max-sm:-mt-4 max-sm:border-t-0">
      <div className="gap-x-6 gap-y-3 bleed-px-0 py-4 max-sm:space-y-3 sm:flex sm:flex-wrap sm:items-center">
        <div className="min-w-0 sm:flex-1">
          <p className="eyebrow flex flex-wrap gap-x-1.5">
            <span>Up next for you</span>
            {next.context ? <span className="text-dim">· {next.context}</span> : null}
          </p>
          <h2 id="group-next" className="mt-1.5 text-2xl leading-tight break-words">
            {next.title}
          </h2>
          <p className="mt-1.5 text-sm text-dim">{next.detail}</p>
        </div>
        <div className="sm:shrink-0">{next.action}</div>
        {play.error ? <Problem error={play.error} /> : null}
      </div>
    </section>
  )
}

function GroupLeaderboard({ table, viewerId }: { table: GroupTable | null | undefined; viewerId: string | null }) {
  if (!table) return null
  return (
    <div className="space-y-4">
      <Standings table={table.table} viewerId={viewerId ?? undefined} title="Leaderboard" empty="No games finished yet." />
      <p className="text-sm text-faint">
        Guest and practice games, and games scored by hand, don’t count.
        {table.partial ? ' Only the latest 10,000 games are counted.' : ''}
      </p>
    </div>
  )
}

function PastHiddenListGame({
  group,
  game,
  viewerId,
  open: named,
  title,
}: {
  group: Group
  game: Game
  viewerId: string | null
  /** Whether a link names this game, which then opens on its lists. */
  open: boolean
  title: string
}) {
  const [open, setOpen] = useState(named)
  return (
    <div id={`game-${game.token}`} className="scroll-mt-20">
      <NoteButton open={open} onClick={() => setOpen(!open)}>
        {title}
      </NoteButton>
      {open ? (
        <div className="mt-3 text-left text-sm">
          <GroupHiddenListGame group={group} game={game} viewerId={viewerId} embedded />
        </div>
      ) : null}
    </div>
  )
}

function JoinRequests({ group }: { group: Group }) {
  const refresh = useGroupRefresh(group.token)
  const moderate = useMutation({
    mutationFn: (input: { userId: string; accept: boolean }) => moderateGroupMember({ data: { token: group.token, ...input } }),
    onSettled: refresh,
  })
  const [declining, setDeclining] = useState<Member | null>(null)
  const pending = group.members.filter((member) => member.status === 'pending')
  if (!group.organizer || !pending.length) return null
  return (
    <section>
      <SectionHeading title="Asking to join" count={pending.length} />
      <ul className="phone-bleed divide-y divide-edge border-y border-edge">
        {pending.map((member) => (
          <li
            key={member.userId}
            data-person={member.name}
            className="flex min-h-14 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 bleed-px-2 py-2"
          >
            <MemberLink member={member} />
            <div className="flex shrink-0 gap-2">
              <Button
                size="sm"
                variant="outline"
                className="pointer-coarse:h-11"
                disabled={moderate.isPending}
                onClick={() => moderate.mutate({ userId: member.userId, accept: true })}
              >
                <Check /> Let in
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="pointer-coarse:h-11"
                disabled={moderate.isPending}
                onClick={() => (moderate.reset(), setDeclining(member))}
              >
                <X /> Decline
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {moderate.error && !declining ? <Problem error={moderate.error} className="mt-2" /> : null}
      <ConfirmDialog
        open={declining !== null}
        title={`Decline ${declining?.name ?? ''}?`}
        description="They won’t join the group. They can ask again later."
        cancel="Keep"
        confirm="Decline"
        pendingLabel="Declining…"
        destructive
        pending={moderate.isPending}
        error={moderate.error}
        onClose={() => setDeclining(null)}
        onConfirm={() => declining && moderate.mutate({ userId: declining.userId, accept: false }, { onSuccess: () => setDeclining(null) })}
      />
    </section>
  )
}

function Members({ group, viewerId, isOwner }: { group: Group; viewerId: string | null; isOwner: boolean }) {
  const refresh = useGroupRefresh(group.token)
  const remove = useMutation({
    mutationFn: (userId: string) => removeGroupMember({ data: { token: group.token, userId } }),
    onSettled: refresh,
    onSuccess: () => setRemoving(null),
  })
  const [removing, setRemoving] = useState<Member | null>(null)
  const accepted = group.members.filter((member) => member.status === 'accepted').toSorted((a, b) => rank(group, a) - rank(group, b))
  return (
    <section>
      <ul className="phone-bleed divide-y divide-edge border-y border-edge">
        {accepted.map((member) => {
          const role = member.userId === group.ownerId ? 'Owner' : member.role === 'admin' ? 'Admin' : null
          const removable =
            group.organizer && member.userId !== group.ownerId && member.userId !== viewerId && (member.role !== 'admin' || isOwner)
          return (
            <li
              key={member.userId}
              data-person={member.name}
              className="flex min-h-12 min-w-0 items-center gap-2 py-1.5 pr-[max(--spacing(1),var(--phone-bleed,0px))] pl-[max(--spacing(2),var(--phone-bleed,0px))]"
            >
              <MemberLink member={member} you={member.userId === viewerId} />
              {role ? <span className="shrink-0 text-2xs font-semibold text-dim">{role}</span> : null}
              {removable ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="text-faint hover:text-destructive pointer-coarse:size-11"
                  aria-label={`Remove ${member.name} from the group`}
                  disabled={remove.isPending}
                  onClick={() => (remove.reset(), setRemoving(member))}
                >
                  <X />
                </Button>
              ) : null}
            </li>
          )
        })}
      </ul>
      <ConfirmDialog
        open={removing !== null}
        title={`Remove ${removing?.name ?? ''}?`}
        description="They come off the group leaderboard. They can join again later, and their results come back."
        cancel="Keep"
        confirm="Remove"
        pendingLabel="Removing…"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing.userId)}
      />
    </section>
  )
}

function MemberLink({ member, you = false }: { member: Member; you?: boolean }) {
  return (
    <Link to="/users/$userId" params={{ userId: member.userId }} className="group flex min-w-0 flex-1 items-center gap-2.5">
      <PlayerAvatar name={member.name} image={member.image} className="size-8 text-xs" />
      <span className="truncate font-bold group-hover:underline" style={nameColour({ id: member.userId, colour: member.colour })}>
        {member.name}
      </span>
      {you ? <span className="eyebrow shrink-0">You</span> : null}
    </Link>
  )
}

const rank = (group: Group, member: Member) => (member.userId === group.ownerId ? 0 : member.role === 'admin' ? 1 : 2)
