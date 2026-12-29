import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { Check, ChevronRight, EllipsisVertical, FileLock2, Link2, LogOut, Pencil, Swords, Trash2, UserPlus, X } from 'lucide-react'
import { Suspense, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { hiddenListGameOpen } from '../../../core/group'
import { FIXTURES_HASH, leagueFixtureOverdue } from '../../../core/groupLeague'
import { remainingSlots } from '../../../core/leagueElimination'
import { isTeamFormat, sealedEventSealingClosed } from '../../../core/sealedEvent'
import { averagePoints, winRate } from '../../../core/standings'
import { cn } from '@/lib/utils'
import { AvatarStack } from '../../components/AvatarStack'
import { buttonClass } from '../../components/buttonClass'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Dialog } from '../../components/Dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/Menu'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { Problem } from '../../components/Problem'
import { SectionHeading } from '../../components/SectionHeading'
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
import { AddPeople } from '../friends/PickFriends'
import { recordLabel } from '../friends/PlayedWith'
import { ConversationContent, ConversationHeader, ConversationPage } from '../friends/ConversationPage'
import { inviteFeedbackText, useInviteShare } from './inviteShare'
import { namesPhrase } from '../sealedEvents/sealedEvent'
import { gameName, leagueOutcome, memberNameOf, useGroupRefresh, type Group, type GroupTab } from './group'
import { chosenUnsealed, isElimination, latestRound, ownFixture, roundFinished, type EliminationOf } from './EliminationLeague'
import { GroupHiddenListGame, hiddenListGameAnchor, unplayedOpponents } from './GroupHiddenListGame'
import { GroupLeague, PastLeague } from './GroupLeague'
import { GroupRow } from './GroupRow'
import { stopNativeTabScroll } from '../shell/nativeTabScroll'
import type { GameKind } from './NewGame'
import { loadNewGameDialog, NewGameDialog } from './newGameDialog'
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
  // Stays drawn once used, so it can close as a dialog does.
  const [newGameUsed, setNewGameUsed] = useState(false)
  const [open, setOpen] = useState<'rename' | 'delete' | 'leave' | null>(null)
  const isOwner = viewerId === group.ownerId
  const own = group.members.find((member) => member.userId === viewerId) ?? null
  const member = own?.status === 'accepted'
  const accepted = group.members.filter((candidate) => candidate.status === 'accepted')
  const others = accepted.filter((candidate) => candidate.userId !== viewerId)
  const invite = useInviteShare(`/groups/${group.token}`, group.name)
  const shareLabel = shareButtonLabel(invite.feedback, useNativeShare(), 'invite')
  const now = useNow(group.games.map((game) => game.pastAt))
  const current = group.games.filter((game) => hiddenListGameOpen(game, now))
  const past = group.games.filter((game) => !hiddenListGameOpen(game, now))
  const fixturesLinked = useLocation({ select: (location) => location.hash === FIXTURES_HASH })
  const linked = group.games.find((game) => game.token === gameToken)
  // Another game may replace the one the address names while it is on the page, which then moves to the history without opening over it.
  const [heldInline, setHeldInline] = useState<string | null>(null)
  if (linked && hiddenListGameOpen(linked, now) && heldInline !== linked.token) setHeldInline(linked.token)
  const opened = linked && !hiddenListGameOpen(linked, now) && heldInline !== linked.token ? linked : undefined
  // Notices and links elsewhere name a part of the page, which is scrolled to once it is there. The history entry remembers that it
  // was, as somebody coming back to it returns to where they had scrolled since.
  const anchor =
    fixturesLinked && league
      ? FIXTURES_HASH
      : linked && hiddenListGameOpen(linked, now)
        ? hiddenListGameAnchor(linked.token)
        : tab && table?.table.rows.length
          ? tab
          : null
  const ledTo = useLocation({ select: (location) => location.state.ledTo })
  const leading = useRef<string | null>(null)
  useEffect(() => {
    if (newGame !== null || !anchor || ledTo === anchor) return
    // The page can't scroll under New battle, nor for a moment after it closes.
    const timer = setTimeout(() => {
      leading.current = anchor
      void navigate({
        to: '.',
        search: true,
        // Left in the address, the browser would scroll to it again whenever the reader came back.
        hash: '',
        replace: true,
        resetScroll: false,
        hashScrollIntoView: false,
        state: (state) => ({ ...state, ledTo: anchor }),
      })
    }, 50)
    return () => clearTimeout(timer)
  }, [anchor, ledTo, navigate, newGame])
  // Only once the entry says so, since a phone's tab puts its remembered place back whenever its entry changes.
  useEffect(() => {
    if (!ledTo || leading.current !== ledTo) return
    leading.current = null
    scrollToPart(ledTo)
  }, [ledTo])
  const show = ({ hash, ...search }: { game?: string; hash?: string }) =>
    navigate({
      to: '/groups/$token',
      params: { token: group.token },
      search,
      hash,
      // A dialog takes a history entry of its own.
      replace: true,
      resetScroll: false,
      state: (state) => ({ ...state, ledTo: undefined }),
    })
  const openGame = (game: Game) => {
    setHeldInline(null)
    void show({ game: game.token })
  }
  const { date } = useDateFormatting()
  const nameOf = memberNameOf(group)
  const running = [
    ...current.map((game) => {
      const todo = gameTodo(game, viewerId, now, nameOf)
      const status = <GameStatus todo={todo} progress={gameProgress(game)} />
      return {
        key: game.token,
        todo,
        content: <GroupHiddenListGame group={group} game={game} viewerId={viewerId} past={false} status={status} />,
      }
    }),
    ...(league
      ? [
          {
            key: FIXTURES_HASH,
            todo: leagueTodo(league, viewerId, now, nameOf),
            content: (
              <section id={FIXTURES_HASH} aria-label={gameName(league)} className="scroll-mt-24">
                <GroupLeague
                  group={group}
                  viewerId={viewerId}
                  member={member}
                  // A finished one says who won right below, and a running one names the reader's next game there.
                  status={
                    league.complete ? null : (
                      <GameStatus
                        todo={league.published && !listSentBack(league, viewerId) ? null : leagueTodo(league, viewerId, now, nameOf)}
                        progress={leagueProgress(league)}
                      />
                    )
                  }
                />
              </section>
            ),
          },
        ]
      : []),
    // What waits on the reader comes first.
  ].toSorted((one, other) => Number(Boolean(other.todo)) - Number(Boolean(one.todo)))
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
      content: <PastLeague group={group} past={ended} viewerId={viewerId} />,
    })),
    // Its battles say what they were part of, so only a game nobody played needs a line of its own.
    ...past
      .filter((game) => !game.battles)
      .map((game) => ({
        key: game.token,
        at: closedAt(game),
        content: (
          <GroupRow
            icon={FileLock2}
            title="Hidden lists"
            detail={`${date(closedAt(game))} · ${countLabel(game.players.length, 'list')}`}
            onOpen={() => openGame(game)}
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
    <ConversationPage>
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
            <Button
              data-onboarding="group-new-game"
              onPointerDown={() => void loadNewGameDialog().catch(() => {})}
              onClick={() => {
                setNewGameUsed(true)
                setNewGame('battle')
              }}
            >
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
          className="flex max-w-full items-center gap-1 text-left text-sm text-dim hover:text-bone"
          onClick={() => scrollToPart(PEOPLE_ANCHOR)}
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
          // Two columns on a wide screen. A phone has one, where the table comes before battles that may run on for years.
          <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-x-10">
            <div className="contents lg:block lg:min-w-0 lg:space-y-10">
              {running.length ? (
                <div data-group-games className="order-1 space-y-10">
                  {running.map(({ key, content }) => (
                    <div key={key}>{content}</div>
                  ))}
                </div>
              ) : null}
              <div className="order-3">
                <BattleHistory
                  battles={battles}
                  notes={notes}
                  viewerId={viewerId ?? undefined}
                  label={gameLabel}
                  // A running game above already says how to start.
                  empty={running.length ? null : 'No battles yet. Start the first with New battle.'}
                  more={feed}
                />
              </div>
            </div>
            <div className="contents lg:block lg:min-w-0 lg:space-y-8">
              {table?.table.rows.length ? (
                <div className="order-2">
                  <GroupLeaderboard table={table} viewerId={viewerId} whole={tab === 'leaderboard'} />
                </div>
              ) : null}
              <section id={PEOPLE_ANCHOR} data-onboarding="group-invite" className="order-4 scroll-mt-24 space-y-4">
                <Members group={group} viewerId={viewerId} isOwner={isOwner} />
                <AddPeople token={group.token} memberIds={accepted.map((person) => person.userId)} />
                <Button variant="outline" className="w-full" onClick={invite.share}>
                  {invite.feedback === 'copied' ? <Check /> : <Link2 />} {shareLabel}
                </Button>
              </section>
            </div>
          </div>
        ) : (
          <>
            <JoinGroup group={group} viewerId={viewerId} />
            <section id={PEOPLE_ANCHOR} className="scroll-mt-24 sm:max-w-xl">
              <Members group={group} viewerId={viewerId} isOwner={false} />
            </section>
          </>
        )}
      </ConversationContent>

      {member && viewerId ? (
        <>
          {newGameUsed ? (
            <Suspense>
              <NewGameDialog
                group={group}
                viewerId={viewerId}
                kind={newGame}
                onKindChange={setNewGame}
                onClose={() => setNewGame(null)}
                onOpenLeague={() => {
                  void show({ hash: FIXTURES_HASH })
                }}
              />
            </Suspense>
          ) : null}
          <RenameGroupDialog group={group} open={open === 'rename'} onOpenChange={(next) => setOpen(next ? 'rename' : null)} />
        </>
      ) : null}
      <Dialog sheet="tall" open={member && opened !== undefined} onOpenChange={() => void show({})}>
        {opened ? <GroupHiddenListGame group={group} game={opened} viewerId={viewerId} past /> : null}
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
    </ConversationPage>
  )
}

const PEOPLE_ANCHOR = 'people'
const scrollToPart = (id: string) => {
  stopNativeTabScroll()
  document.getElementById(id)?.scrollIntoView({ block: 'start' })
}

/** Rows a big group's table and list of people each show before the rest are asked for. */
const ROWS_SHOWN = 8

/** What a running game waits on the reader for, or how far along it is. */
const GameStatus = ({ todo, progress }: { todo: string | null; progress: string }) => (
  <span className={cn('text-sm', todo ? 'font-semibold text-parchment' : 'text-dim')}>{todo ?? progress}</span>
)

function ShowAll({ count, onShow }: { count: string; onShow: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={onShow}>
      Show all {count}
    </Button>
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
  if (isElimination(league)) return `Round ${latestRound(league)}`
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
      : isTeamFormat(game.format) && !game.players.some((player) => player.userId === viewerId)
        ? 'Pick a side'
        : 'Seal your list'
  const opponents = unplayedOpponents(game, viewerId)
  return opponents.length ? `Play ${namesPhrase(opponents.map((player) => nameOf(player.userId)))}` : null
}

/** Whether an organizer unsealed the list the reader plays a running round robin with. */
const listSentBack = (league: League, viewerId: string | null) =>
  league.published &&
  !league.complete &&
  !league.elimination &&
  league.game !== null &&
  league.players.some((player) => player.userId === viewerId && !player.withdrawn) &&
  !league.game.sealedIds.includes(viewerId ?? '')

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
  if (listSentBack(league, viewerId)) return 'Seal a replacement list'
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

/** The top of the table and the reader's own place; `whole` starts with everyone. */
function GroupLeaderboard({ table, viewerId, whole }: { table: GroupTable; viewerId: string | null; whole: boolean }) {
  const { rows } = table.table
  const [expanded, setExpanded] = useState(false)
  const all = expanded || whole || rows.length <= ROWS_SHOWN
  return (
    <section id="leaderboard" data-standings className="scroll-mt-24">
      <SectionHeading title="Leaderboard" detail={<span className="text-sm text-dim">All battles</span>} />
      <ol className="phone-bleed divide-y divide-edge border-y border-edge">
        {rows.map((row, place) =>
          all || place < ROWS_SHOWN || row.id === viewerId ? (
            <li
              key={row.id}
              data-standing={row.id}
              className={cn('flex min-h-12 items-center gap-2.5 bleed-px-2 py-2', row.id === viewerId && 'bg-parchment/8')}
            >
              <span className="w-5 shrink-0">
                <RankFigure place={place + 1} />
              </span>
              <MemberLink member={{ ...row, userId: row.id }} you={row.id === viewerId} />
              <span className={cn(SCORE_CELL, 'max-sm:hidden lg:hidden')}>{Math.round(averagePoints(row))} VP</span>
              <span className={cn(SCORE_CELL, 'w-10')}>{percentLabel(winRate(row))}</span>
              <span className="figure min-w-10 shrink-0 text-right text-xl leading-none text-bone">{recordLabel(row)}</span>
            </li>
          ) : null,
        )}
      </ol>
      {all ? null : <ShowAll count={countLabel(rows.length, 'player')} onShow={() => setExpanded(true)} />}
      <p className="mt-2 text-xs text-faint">
        Ranked by wins over losses. Practice battles and battles scored by hand don’t count.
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
  const [all, setAll] = useState(accepted.length <= ROWS_SHOWN)
  return (
    <div>
      <SectionHeading title="People" count={accepted.length} />
      <ul className="phone-bleed divide-y divide-edge border-y border-edge">
        {(all ? accepted : accepted.slice(0, ROWS_SHOWN)).map((member) => {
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
      {all ? null : <ShowAll count={countLabel(accepted.length, 'person', 'people')} onShow={() => setAll(true)} />}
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
    </div>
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
