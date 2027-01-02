import { Link } from '@tanstack/react-router'
import { ListChecks, PencilLine, Swords } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { leagueFixtureOverdue, leagueFixtureUnfinished } from '../../../core/groupLeague'
import { buttonClass } from '../../components/buttonClass'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { Problem } from '../../components/Problem'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../../components/Menu'
import { useMoment } from '../../dates'
import { reportFixtureResult, type groupLeague } from '../../functions'
import { nameColour } from '../../playerName'
import { PickListDialog } from './EliminationLeague'
import { EnterScoreDialog } from './EnterScore'
import { memberNameOf, UNTRACKED, useGroupRefresh, usePlayGroupGame, type Group } from './group'
import { scrollFade, useScrollFade } from '../../scrollEdges'

type League = NonNullable<Awaited<ReturnType<typeof groupLeague>>>
type Fixture = League['fixtures'][number]

const CELL = 'flex h-11 w-full min-w-14 flex-col items-center justify-center rounded-md border px-1 text-center leading-tight'

// The players' column stays in view, so only the far edge is cut.
const fadeRounds = scrollFade('x', { farOnly: true })

/**
 * A round robin as one table: a row for each player, in order of points, and a column for each round, so a row reads as how that player
 * got there. Each game shows in both its players' rows. A draft's is the organizer's preview, with no points yet. Last list standing
 * counts lists left instead, and gains a column with each round it pairs.
 */
export function RoundPicture({
  group,
  league,
  viewerId,
  now,
  ended = false,
}: {
  group: Group
  league: Pick<League, 'fixtures' | 'players' | 'table' | 'published' | 'organizer' | 'deadlines' | 'game'> & {
    /** Last list standing, ranked by the lists everyone has left. */
    elimination?: Pick<NonNullable<League['elimination']>, 'table' | 'games'> | null
  }
  viewerId: string | null
  now: number
  /** Past, so its games can only be read. */
  ended?: boolean
}) {
  const play = usePlayGroupGame(group.token, league.game?.token)
  const refresh = useGroupRefresh(group.token)
  const moment = useMoment()
  const [scoring, setScoring] = useState<Fixture | null>(null)
  const [standIn, setStandIn] = useState<{ fixture: Fixture; userId: string } | null>(null)
  const players = new Map(league.players.map((player) => [player.userId, player]))
  const former = memberNameOf(group)
  const nameOf = (userId: string) => (userId === viewerId ? 'You' : (players.get(userId)?.name ?? former(userId)))
  const coloured = (userId: string) => (
    <span style={nameColour({ id: userId, colour: players.get(userId)?.colour })}>{players.get(userId)?.name ?? former(userId)}</span>
  )
  const rounds = [...new Set(league.fixtures.map((fixture) => fixture.round))].toSorted((a, b) => a - b)
  const elimination = league.elimination ?? null
  const figures = new Map(
    elimination
      ? elimination.table.map((row) => [row.userId, row.withdrawn ? 0 : row.remaining])
      : league.table.map((row) => [row.userId, row.points]),
  )
  const order = !league.published
    ? league.players.map((player) => player.userId)
    : (elimination?.table ?? league.table).map((row) => row.userId)
  // Rounds play in any order, so the earliest with a game still to finish is current.
  const current =
    league.published && !ended
      ? rounds.find((round) => league.fixtures.some((fixture) => fixture.round === round && leagueFixtureUnfinished(fixture.status)))
      : undefined
  const deadlineOf = (fixture: Fixture) => league.deadlines[fixture.round - 1] ?? null
  const overdue = (fixture: Fixture) => leagueFixtureOverdue(fixture.status, deadlineOf(fixture), now)
  /** Both still pick what they play a last list standing game with. */
  const choosing = (fixture: Fixture) => elimination !== null && fixture.status === 'open' && !fixture.lists
  const waiting = (fixture: Fixture) =>
    [fixture.aId, fixture.bId].some((userId, at) => {
      const game = elimination ? elimination.games[(fixture.lists?.[at as 0 | 1] ?? 0) - 1] : league.game
      return Boolean(userId && game && !game.sealedIds.includes(userId))
    })
  const mine = (fixture: Fixture) => fixture.aId === viewerId || fixture.bId === viewerId
  const startable = (fixture: Fixture) =>
    !ended && fixture.status === 'open' && fixture.key !== null && mine(fixture) && !waiting(fixture) && !choosing(fixture)
  const scorable = (fixture: Fixture) =>
    league.organizer &&
    fixture.key !== null &&
    leagueFixtureUnfinished(fixture.status) &&
    !choosing(fixture) &&
    // Its battle can't start without both lists.
    (fixture.battle !== null || !waiting(fixture))
  /** Players somebody outside the game may choose for, as nobody picks what they face. */
  const standIns = (fixture: Fixture) =>
    league.organizer && choosing(fixture) && fixture.bId !== null && !mine(fixture)
      ? [fixture.aId, fixture.bId].filter((userId) => !fixture.pickedIds.includes(userId))
      : []
  const start = (fixture: Fixture) => {
    const opponent = fixture.aId === viewerId ? fixture.bId : fixture.aId
    if (opponent && fixture.key) play.mutate({ opponentIds: [opponent], fixture: fixture.key })
  }
  // One already started leads until it is finished. Last list standing leads with the lists to choose from instead.
  const next = (elimination ? [] : league.fixtures)
    .filter((fixture) => startable(fixture) || (!ended && fixture.status === 'playing' && mine(fixture)))
    .toSorted((one, other) => Number(Boolean(other.battle)) - Number(Boolean(one.battle)) || one.round - other.round)[0]
  const due = rounds.filter((round) => league.deadlines[round - 1] != null && round !== next?.round && (current ?? Infinity) <= round)

  // A long schedule starts with the current round in view, beside who is playing.
  const scroller = useRef<HTMLDivElement>(null)
  const fadedRef = useScrollFade(fadeRounds, scroller)
  useEffect(() => {
    const box = scroller.current
    const heading = box?.querySelector<HTMLElement>(`[data-round="${current}"]`)
    if (!box || !heading || box.scrollWidth <= box.clientWidth) return
    const fixed = box.querySelector<HTMLElement>('thead th')?.offsetWidth ?? 0
    box.scrollLeft = heading.offsetLeft - fixed - heading.offsetWidth
  }, [current])

  const cell = (fixture: Fixture, userId: string) => {
    const home = fixture.aId === userId
    const opponent = home ? fixture.bId : fixture.aId
    if (!opponent) return <span className="text-xs text-faint">Bye</span>
    const against = <span className="w-full truncate text-2xs">{nameOf(opponent)}</span>
    const what = `Round ${fixture.round}, ${nameOf(userId)} v ${nameOf(opponent)}`
    const { battle, status } = fixture
    if (status === 'void')
      return (
        <span className={cn(CELL, 'border-transparent text-faint line-through')}>
          <span className="text-2xs">Void</span>
          {against}
        </span>
      )
    if (battle && status === 'finished') {
      const [own, theirs] = home ? battle.scores : [battle.scores[1], battle.scores[0]]
      // A concession can hand the win to the lower score. An answer saved before it said who won has only the scores.
      const fromA = battle.outcome ?? (battle.scores[0] > battle.scores[1] ? 'won' : battle.scores[0] < battle.scores[1] ? 'lost' : 'drawn')
      const outcome = home || fromA === 'drawn' ? fromA : fromA === 'won' ? 'lost' : 'won'
      return (
        <Link
          to="/battles/$token"
          params={{ token: battle.token }}
          aria-label={`${what}: ${outcome} ${own}–${theirs}`}
          className={cn(
            CELL,
            'hover:border-runner-hi',
            outcome === 'won' ? 'border-achieved/50 bg-achieved/15 text-bone' : 'border-edge bg-raised text-dim',
          )}
        >
          <span className="figure text-sm leading-none whitespace-nowrap">
            {own}–{theirs}
          </span>
          {against}
        </Link>
      )
    }
    const wait = overdue(fixture) ? 'Overdue' : choosing(fixture) ? 'Choosing' : waiting(fixture) ? 'No list' : 'v'
    const open = cn(
      CELL,
      'border-dashed',
      fixture === next ? 'border-parchment text-parchment' : 'border-runner text-dim',
      wait === 'Overdue' && 'border-discarded/60 text-discarded',
    )
    const battling = battle ? (battle.status === 'playing' ? 'Playing' : 'Setting up') : null
    const face = (
      <>
        <span className={cn('text-2xs', battling && 'font-bold text-parchment')}>{battling ?? wait}</span>
        {against}
      </>
    )
    if (!startable(fixture) && !scorable(fixture) && !standIns(fixture).length)
      return battle ? (
        <Link to="/battles/$token" params={{ token: battle.token }} className={cn(open, 'hover:bg-raised')}>
          {face}
        </Link>
      ) : (
        <span className={open}>{face}</span>
      )
    return (
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" aria-label={what} className={cn(open, 'hover:bg-raised')} />}>
          {face}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              Round {fixture.round}: {nameOf(userId)} v {nameOf(opponent)}
            </DropdownMenuLabel>
            {battle ? (
              <DropdownMenuItem render={<Link to="/battles/$token" params={{ token: battle.token }} />}>
                <Swords /> Open battle
              </DropdownMenuItem>
            ) : startable(fixture) ? (
              <DropdownMenuItem disabled={play.isPending} onClick={() => start(fixture)}>
                <Swords /> Start battle
              </DropdownMenuItem>
            ) : null}
            {standIns(fixture).map((player) => (
              <DropdownMenuItem key={player} onClick={() => setStandIn({ fixture, userId: player })}>
                <ListChecks /> Choose for {nameOf(player)}
              </DropdownMenuItem>
            ))}
            {scorable(fixture) ? (
              <DropdownMenuItem onClick={() => setScoring(fixture)}>
                <PencilLine /> Enter score
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  return (
    <div className="space-y-3">
      {next?.bId ? (
        <NextGame
          title={
            <>
              {coloured(next.aId)} <span className="font-normal text-dim">v</span> {coloured(next.bId)}
            </>
          }
          detail={[`Round ${next.round}`, deadlineOf(next) !== null && `due ${moment(deadlineOf(next)!)}`].filter(Boolean).join(', ')}
          overdue={overdue(next)}
        >
          {next.battle ? (
            <Link to="/battles/$token" params={{ token: next.battle.token }} className={buttonClass()}>
              <Swords /> Open battle
            </Link>
          ) : (
            <Button disabled={play.isPending} onClick={() => start(next)}>
              <Swords /> Start battle
            </Button>
          )}
        </NextGame>
      ) : null}
      {play.error ? <Problem error={play.error} /> : null}
      <div ref={fadedRef} className="phone-bleed relative overflow-x-auto border-y border-edge">
        <table data-round-picture className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="text-xs text-dim">
              <th
                scope="col"
                className="sticky left-0 z-10 bg-void py-2 pr-2 pl-[max(--spacing(2),var(--phone-bleed,0px))] text-left font-bold"
              >
                <span className="flex justify-between gap-2">
                  <span>Player</span>
                  {league.published ? <span>{elimination ? 'Lists' : 'Points'}</span> : null}
                </span>
              </th>
              {rounds.map((round) => (
                <th
                  key={round}
                  scope="col"
                  data-round={round}
                  className={cn('px-1 py-2 text-center font-bold', round === current && 'text-parchment')}
                >
                  <abbr title={`Round ${round}`} className="no-underline">
                    R{round}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {order.map((userId) => {
              const player = players.get(userId)
              const you = userId === viewerId
              return (
                <tr key={userId} data-league-player={player?.name} className={cn('*:border-t *:border-edge', you && 'bg-parchment/8')}>
                  <th
                    scope="row"
                    className={cn(
                      'sticky left-0 z-10 bg-void py-1.5 pr-2 pl-[max(--spacing(2),var(--phone-bleed,0px))] text-left',
                      // Solid, as the rounds slide under it.
                      you && 'bg-[color-mix(in_srgb,var(--color-parchment)_8%,var(--color-void))]',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <PlayerAvatar name={player?.name ?? former(userId)} image={player?.image} className="size-7 text-3xs max-sm:hidden" />
                      <span
                        className="w-18 min-w-0 flex-1 truncate text-sm font-bold sm:w-28"
                        style={nameColour({ id: userId, colour: player?.colour })}
                      >
                        {nameOf(userId)}
                      </span>
                      {league.published ? <span className="figure text-lg leading-none text-bone">{figures.get(userId) ?? 0}</span> : null}
                    </span>
                    {player?.withdrawn ? <span className="block text-2xs font-normal text-faint">Withdrawn</span> : null}
                  </th>
                  {rounds.map((round) => {
                    const fixture = league.fixtures.find((one) => one.round === round && (one.aId === userId || one.bId === userId))
                    return (
                      <td key={round} data-fixture={fixture && `${fixture.round}-${fixture.table}`} className="px-1 py-1.5 text-center">
                        {fixture ? cell(fixture, userId) : null}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {due.length ? (
        <p className="text-xs text-dim">{due.map((round) => `Round ${round} due ${moment(league.deadlines[round - 1]!)}`).join('. ')}.</p>
      ) : null}
      {standIn && elimination ? (
        <PickListDialog
          group={group}
          league={{ elimination }}
          fixture={standIn.fixture}
          userId={standIn.userId}
          viewerId={viewerId}
          open
          onClose={() => setStandIn(null)}
        />
      ) : null}
      {scoring?.bId ? (
        <EnterScoreDialog
          title={`Round ${scoring.round} score`}
          description={UNTRACKED}
          names={[coloured(scoring.aId), coloured(scoring.bId)]}
          save={async (vp, missionPackId) => {
            await reportFixtureResult({ data: { token: group.token, fixture: scoring.key!, vp, missionPackId } })
            await refresh()
          }}
          onClose={() => setScoring(null)}
        />
      ) : null}
    </div>
  )
}

function NextGame({ title, detail, overdue, children }: { title: ReactNode; detail: string; overdue: boolean; children: ReactNode }) {
  return (
    <div data-next-game className="part flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
      <span className="min-w-0 flex-1 basis-40">
        <span className="block truncate font-semibold">{title}</span>
        <span className={cn('block text-xs', overdue ? 'text-discarded' : 'text-dim')}>
          Your next game: {detail}
          {overdue ? ', overdue' : ''}
        </span>
      </span>
      {children}
    </div>
  )
}
