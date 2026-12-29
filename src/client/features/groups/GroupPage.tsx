import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import {
  CalendarDays,
  Check,
  ChevronRight,
  EllipsisVertical,
  FileLock2,
  Link2,
  LogOut,
  Pencil,
  Swords,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { hiddenListGameOpen } from '../../../core/group'
import { FIXTURES_HASH, leagueFixtureOverdue } from '../../../core/groupLeague'
import { remainingSlots } from '../../../core/leagueElimination'
import { sealedEventSealingClosed } from '../../../core/sealedEvent'
import { averagePoints, winRate } from '../../../core/standings'
import { cn } from '@/lib/utils'
import { AvatarStack } from '../../components/AvatarStack'
import { buttonClass } from '../../components/buttonClass'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/Menu'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { Problem } from '../../components/Problem'
import { RankFigure } from '../../components/RankFigure'
import { useDateFormatting } from '../../dates'
import { deleteGroup, joinGroup, leaveGroup, removeGroupMember } from '../../functions'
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
import { countLabel, percentLabel } from '../../text'
import { useNow } from '../../useNow'
import { shareButtonLabel } from '../../useShareLink'
import type { Battle } from '../battles/battle'
import { BattleHistory, type HistoryNote } from '../friends/BattleHistory'
import { AddPeopleDialog } from '../friends/PickFriends'
import { recordLabel } from '../friends/PlayedWith'
import { ConversationContent, ConversationHeader } from '../friends/FriendsLayout'
import { inviteFeedbackText, useInviteShare } from './inviteShare'
import { namesPhrase } from '../sealedEvents/sealedEvent'
import { gameName, leagueOutcome, memberNameOf, useGroupRefresh, type Group, type GroupTab } from './group'
import { chosenUnsealed, isElimination, latestRound, ownFixture, roundFinished, type EliminationOf } from './EliminationLeague'
import { GroupHiddenListGame, unplayedOpponents } from './GroupHiddenListGame'
import { GroupLeague, PastLeague } from './GroupLeague'
import { GroupRow } from './GroupRow'
import { HeadToHead } from './HeadToHead'
import { NewGameDialog, type GameKind } from './NewGame'
import { RenameGroupDialog } from './RenameGroupDialog'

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
  return <GroupScreen group={group} viewerId={me?.id ?? null} gameToken={game} tab={tab} />
}

function GroupScreen({
  group,
  viewerId,
  gameToken,
  tab,
}: {
  group: Group
  viewerId: string | null
  gameToken: string | undefined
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
  const invite = useInviteShare(`/groups/${group.token}`, group.name)
  const shareLabel = shareButtonLabel(invite.feedback, useNativeShare(), 'invite')
  const now = useNow(group.games.map((game) => game.pastAt))
  const playing = new Set(table?.playing)
  const current = group.games.filter((game) => hiddenListGameOpen(game, now))
  // A game whose day has ended still has a battle on, so it stays current, read only, until that battle ends.
  const running = [...current, ...group.games.filter((game) => !current.includes(game) && playing.has(game.token))]
  const past = group.games.filter((game) => !hiddenListGameOpen(game, now) && !playing.has(game.token))
  // What is open over the page is in its address, so notices and links elsewhere open it too.
  const fixturesOpen = useLocation({ select: (location) => location.hash === FIXTURES_HASH })
  const opened = group.games.find((game) => game.token === gameToken)
  const show = ({ hash, ...search }: { tab?: GroupTab; game?: string; hash?: string }) =>
    void navigate({
      to: '/groups/$token',
      params: { token: group.token },
      search,
      hash,
      // The dialog takes a history entry of its own.
      replace: true,
      resetScroll: false,
      state: true,
    })
  const close = () => show({})
  const { date } = useDateFormatting()
  const nameOf = memberNameOf(group)
  const underWay = [
    ...running.map((game) => ({
      key: `game-${game.token}`,
      icon: FileLock2,
      title: 'Hidden lists',
      detail: gameProgress(game),
      todo: gameTodo(game, viewerId, now, nameOf),
      onOpen: () => show({ game: game.token }),
    })),
    ...(league
      ? [
          {
            key: FIXTURES_HASH,
            icon: CalendarDays,
            title: gameName(league),
            detail: leagueProgress(league),
            todo: leagueTodo(league, viewerId, now, nameOf),
            onOpen: () => show({ hash: FIXTURES_HASH }),
          },
        ]
      : []),
  ]
  const waiting = underWay.filter((entry) => entry.todo)
  const rounds = new Map([
    ...(pastLeagues?.flatMap((ended) => ended.rounds) ?? []),
    ...(league?.fixtures.flatMap((fixture) => (fixture.battle ? [[fixture.battle.token, fixture.round] as const] : [])) ?? []),
  ])
  const games: Record<string, string> = Object.assign({}, table?.games, ...(feed.data?.pages.map((page) => page?.games) ?? []))
  const gameLabel = (battle: Battle) => {
    const round = rounds.get(battle.token)
    return games[battle.token] ? 'Hidden lists' : round === undefined ? undefined : `Round ${round}`
  }
  // The reader's battle under way may be older than the feed's first page.
  const feedBattles = battlesFrom(feed.data)
  const inFeed = new Set(feedBattles.map((battle) => battle.token))
  const battles = [...(table?.active ?? []).filter((battle) => !inFeed.has(battle.token)), ...feedBattles]
  // A game can close ahead of the day it was planned for, and the history holds nothing from the future.
  const closedAt = (game: Game) => (game.playsAt && game.playsAt <= now ? game.playsAt : (game.revealedAt ?? game.createdAt))
  const notes: HistoryNote[] = [
    ...(pastLeagues ?? []).map((ended) => ({
      key: ended.id,
      at: ended.endedAt,
      content: <PastLeague group={group} past={ended} />,
    })),
    ...past.map((game) => ({
      key: game.token,
      at: closedAt(game),
      content: (
        <GroupRow
          icon={FileLock2}
          title="Hidden lists"
          detail={`${date(closedAt(game))} · ${countLabel(game.players.length, 'list')}`}
          onOpen={() => show({ game: game.token })}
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
      <ConversationHeader
        title={group.name}
        media={
          <AvatarStack
            className="size-10 text-xs"
            people={(others.length ? others : accepted).map(({ userId, name, image, colour }) => ({ id: userId, name, image, colour }))}
          />
        }
        primary={
          member ? (
            <Button data-onboarding="group-new-game" onClick={() => setNewGame('battle')}>
              <Swords /> New battle
            </Button>
          ) : null
        }
        actions={
          member ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`More for ${group.name}`} />}>
                <EllipsisVertical />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem opens onClick={() => setOpen('add')}>
                  <UserPlus /> Add people
                </DropdownMenuItem>
                <DropdownMenuItem onClick={invite.share}>
                  <Link2 /> {shareLabel}
                </DropdownMenuItem>
                <DropdownMenuItem opens onClick={() => setOpen('rename')}>
                  <Pencil /> Rename
                </DropdownMenuItem>
                {isOwner ? (
                  <DropdownMenuItem opens variant="destructive" onClick={() => (remove.reset(), setOpen('delete'))}>
                    <Trash2 /> Delete group
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem opens variant="destructive" onClick={() => (leave.reset(), setOpen('leave'))}>
                    <LogOut /> Leave group
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
      >
        <button
          type="button"
          data-onboarding="group-invite"
          className="flex max-w-full items-center gap-1 text-left text-sm text-dim hover:text-bone"
          onClick={() => setOpen('people')}
        >
          <span className="truncate">{[...(member ? ['You'] : []), ...others.map((person) => person.name)].join(', ')}</span>
          <ChevronRight className="size-4 shrink-0" aria-hidden />
        </button>
        {invite.feedback ? (
          <p aria-live="polite" className="mt-1 text-xs text-dim">
            {inviteFeedbackText(invite.feedback)}
          </p>
        ) : null}
      </ConversationHeader>

      <ConversationContent>
        {/* A read from before they were removed may still hold the group's score and battles. */}
        {member ? (
          <>
            {waiting.length ? (
              <section>
                <h2 className="mb-2 text-xs font-bold text-parchment">Your turn</h2>
                <ul className="part divide-y divide-edge overflow-hidden">
                  {waiting.map(({ key, icon, title, todo, onOpen }) => (
                    <li key={key}>
                      <GroupRow data-running={key} icon={icon} title={todo!} detail={title} className="px-3 py-3.5" onOpen={onOpen} />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {table ? <GroupPlaces table={table} viewerId={viewerId} onAll={() => show({ tab: 'leaderboard' })} /> : null}
            <BattleHistory
              battles={battles}
              notes={notes}
              running={
                waiting.length < underWay.length
                  ? underWay
                      .filter((entry) => !entry.todo)
                      .map(({ key, icon, title, detail, onOpen }) => (
                        <li key={key}>
                          <GroupRow data-running={key} icon={icon} title={title} detail={detail} onOpen={onOpen} />
                        </li>
                      ))
                  : null
              }
              viewerId={viewerId ?? undefined}
              label={gameLabel}
              empty="No battles yet. Start the first with New battle."
              more={feed}
            />
          </>
        ) : (
          <JoinGroup group={group} viewerId={viewerId} />
        )}
      </ConversationContent>

      {member && viewerId ? (
        <>
          <NewGameDialog
            group={group}
            viewerId={viewerId}
            kind={newGame}
            onKindChange={setNewGame}
            onClose={() => setNewGame(null)}
            onOpenLeague={() => show({ hash: FIXTURES_HASH })}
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
      <Dialog open={member && tab === 'leaderboard'} onOpenChange={close}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle className="text-2xl">{group.name}</DialogTitle>
            <DialogDescription>Ranked by wins over losses.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-8">
            <GroupLeaderboard table={table} viewerId={viewerId} />
            {table ? <HeadToHead summary={table.summary} members={group.members} /> : null}
          </DialogBody>
        </DialogContent>
      </Dialog>
      <Dialog sheet="tall" open={member && opened !== undefined} onOpenChange={close}>
        {opened ? <GroupHiddenListGame group={group} game={opened} viewerId={viewerId} past={!current.includes(opened)} /> : null}
      </Dialog>
      <Dialog open={member && fixturesOpen && Boolean(league)} onOpenChange={close}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle className="text-2xl">{league ? gameName(league) : null}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <GroupLeague group={group} viewerId={viewerId} member={member} />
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
        title={`Leave ${group.name}?`}
        description="You come off the score. Rejoin and your results come back."
        cancel="Stay"
        confirm="Leave group"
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

const PLACES_SHOWN = 3

/** The top of the group's table and the reader's own place; pressing it opens the whole table. */
function GroupPlaces({ table, viewerId, onAll }: { table: GroupTable; viewerId: string | null; onAll: () => void }) {
  const { rows } = table.table
  if (!rows.length) return null
  const shown = rows.filter((row, place) => place < PLACES_SHOWN || row.id === viewerId)
  return (
    <button type="button" data-group-score aria-label="Open the leaderboard" className="group block w-full text-left" onClick={onAll}>
      <span className="mb-2 flex items-center justify-between gap-2 text-xs text-dim group-hover:text-bone">
        <span className="font-bold">Leaderboard</span>
        <span className="flex items-center gap-1">
          {countLabel(rows.length, 'player')}
          <ChevronRight className="size-4" aria-hidden />
        </span>
      </span>
      <span className="phone-bleed block divide-y divide-edge border-y border-edge">
        {shown.map((row) => {
          const you = row.id === viewerId
          return (
            <span
              key={row.id}
              className={cn(
                'flex min-w-0 items-center gap-2 bleed-px-2 py-2 transition-colors group-hover:bg-raised',
                you && 'bg-parchment/8',
              )}
            >
              <AvatarStack people={[row]} className="size-6 text-3xs" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold" style={nameColour(row)}>
                {you ? 'You' : row.name}
              </span>
              <span className="readout shrink-0 text-xs text-faint">#{rows.indexOf(row) + 1}</span>
              <span className="figure min-w-10 text-right text-lg leading-none">{recordLabel(row)}</span>
            </span>
          )
        })}
      </span>
    </button>
  )
}

function JoinGroup({ group, viewerId }: { group: Group; viewerId: string | null }) {
  const refresh = useGroupRefresh(group.token)
  const join = useMutation({ mutationFn: () => joinGroup({ data: { token: group.token } }), onSettled: refresh })
  return (
    // First under the page's header on a phone, it sits on the header's bottom rule rather than drawing a second one under it.
    <section
      data-group-status
      aria-labelledby="group-status"
      className="phone-bleed border-y border-edge bleed-px-0 py-4 max-sm:-mt-4 max-sm:border-t-0 sm:max-w-xl"
    >
      <h2 id="group-status" className="text-2xl leading-tight">
        Join this group
      </h2>
      <p className="mt-1.5 text-sm text-dim">It keeps score of the battles you play together.</p>
      {viewerId ? (
        <Button size="lg" className="mt-4 w-full pointer-coarse:h-11" disabled={join.isPending} onClick={() => join.mutate()}>
          <UserPlus /> Join group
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

const gameProgress = (game: Game) =>
  game.revealedAt === null
    ? `${countLabel(game.players.filter((player) => player.sealed).length, 'list')} sealed`
    : game.battles
      ? `${countLabel(game.battles, 'battle')} played`
      : 'Lists are out'

function leagueProgress(league: League) {
  if (!league.published) return `${countLabel(league.players.length, 'player')} so far`
  if (league.complete) return leagueOutcome(league)
  if (isElimination(league)) {
    const left = league.elimination.table.filter((row) => !row.withdrawn && row.remaining > 0).length
    return `Round ${latestRound(league)} · ${countLabel(left, 'player')} left`
  }
  const games = league.fixtures.filter((fixture) => fixture.bId !== null && fixture.status !== 'void')
  return `${games.filter((fixture) => fixture.status === 'finished').length} of ${countLabel(games.length, 'game')} played`
}

type NameOf = (userId: string) => string

/** What a hidden-list game waits on the reader for. */
function gameTodo(game: Game, viewerId: string | null, now: number, nameOf: NameOf) {
  if (!viewerId || !hiddenListGameOpen(game, now)) return null
  if (game.revealedAt === null)
    return sealedEventSealingClosed(game, now) || game.players.some((player) => player.userId === viewerId && player.sealed)
      ? null
      : 'Seal your list'
  const opponents = unplayedOpponents(game, viewerId)
  return opponents.length ? `Play ${namesPhrase(opponents.map((player) => nameOf(player.userId)))}` : null
}

/** What the fixtures wait on the reader for: a place in them, a list, or their next game. */
function leagueTodo(league: League, viewerId: string | null, now: number, nameOf: NameOf) {
  if (!viewerId) return null
  if (isElimination(league)) return eliminationTodo(league, viewerId, now, nameOf)
  if (!league.published)
    return league.players.some((player) => player.userId === viewerId) ? null : league.game ? 'Seal a list to join' : 'Join in'
  const next = league.fixtures
    .filter((fixture) => fixture.status === 'open' && fixture.key && (fixture.aId === viewerId || fixture.bId === viewerId))
    .toSorted((one, other) => one.round - other.round)[0]
  if (!next) return null
  if (league.game && !league.game.sealedIds.includes(viewerId)) return 'Seal a replacement list'
  const overdue = leagueFixtureOverdue(next.status, league.deadlines[next.round - 1] ?? null, now)
  return `Play ${nameOf(next.aId === viewerId ? next.bId! : next.aId)}${overdue ? ', overdue' : ' next'}`
}

function eliminationTodo(league: EliminationOf<League>, viewerId: string, now: number, nameOf: NameOf) {
  const { games, listsEach, table } = league.elimination
  if (!league.published) {
    const missing = games.filter((game) => !game.sealedIds.includes(viewerId)).length
    if (!missing) return null
    return missing === listsEach
      ? `Seal ${countLabel(listsEach, 'list')} to join`
      : `Seal ${missing} more ${missing > 1 ? 'lists' : 'list'}`
  }
  const row = table.find((candidate) => candidate.userId === viewerId)
  if (!league.complete && row && !row.withdrawn && remainingSlots(row).some((slot) => !games[slot - 1]!.sealedIds.includes(viewerId)))
    return 'Seal a replacement list'
  if (roundFinished(league)) return `Start round ${latestRound(league) + 1}`
  const fixture = ownFixture(league, viewerId)
  if (fixture?.status !== 'open' || fixture.bId === null || chosenUnsealed(league, fixture)) return null
  const opponent = nameOf(fixture.aId === viewerId ? fixture.bId : fixture.aId)
  const overdue = leagueFixtureOverdue(fixture.status, league.deadlines[fixture.round - 1] ?? null, now) ? ', overdue' : ''
  if (fixture.lists) return `Play ${opponent}${overdue || ' next'}`
  return fixture.ownList === null ? `Choose your list against ${opponent}${overdue}` : null
}

const SCORE_CELL = 'readout shrink-0 text-right text-sm text-dim'

function GroupLeaderboard({ table, viewerId }: { table: GroupTable | null | undefined; viewerId: string | null }) {
  if (!table) return null
  const { rows } = table.table
  return (
    <section data-standings className="space-y-4">
      {rows.length ? (
        <ol className="phone-bleed divide-y divide-edge border-y border-edge">
          {rows.map((row, place) => (
            <li
              key={row.id}
              data-standing={row.id}
              className={cn('flex min-h-14 items-center gap-3 bleed-px-2 py-2', row.id === viewerId && 'bg-parchment/8')}
            >
              <span className="w-6 shrink-0">
                <RankFigure place={place + 1} />
              </span>
              <MemberLink member={{ ...row, userId: row.id }} you={row.id === viewerId} />
              <span className={cn(SCORE_CELL, 'max-sm:hidden')}>{Math.round(averagePoints(row))} VP</span>
              <span className={cn(SCORE_CELL, 'w-10')}>{percentLabel(winRate(row))}</span>
              <span className="figure min-w-12 shrink-0 text-right text-2xl leading-none text-bone">{recordLabel(row)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="phone-bleed border-y border-edge bleed-px-2 py-6 text-sm text-dim">No battles finished yet.</p>
      )}
      <p className="text-sm text-faint">
        Practice battles and battles scored by hand don’t count.
        {table.partial ? ' Only the latest 10,000 battles are counted.' : ''}
      </p>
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
  const accepted = group.members.filter((member) => member.status === 'accepted')
  return (
    <section>
      <ul className="phone-bleed divide-y divide-edge border-y border-edge">
        {accepted.map((member) => {
          return (
            <li
              key={member.userId}
              data-person={member.name}
              className="flex min-h-12 min-w-0 items-center gap-2 py-1.5 pr-[max(--spacing(1),var(--phone-bleed,0px))] pl-[max(--spacing(2),var(--phone-bleed,0px))]"
            >
              <MemberLink member={member} you={member.userId === viewerId} />
              {isOwner && member.userId !== viewerId ? (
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
        description="They come off the score. They can join again from the invite link, and their results come back."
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

function MemberLink({
  member,
  you = false,
}: {
  member: { userId: string; name: string; image: string | null; colour?: string | null }
  you?: boolean
}) {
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
