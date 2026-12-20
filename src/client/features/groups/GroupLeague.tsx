import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarClock,
  Check,
  EllipsisVertical,
  Lock,
  LogOut,
  Repeat,
  Send,
  Shuffle,
  Swords,
  Timer,
  Trash2,
  Trophy,
  UserPlus,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { GROUP_LEAGUE_PLAYERS_MIN, leagueFixtureOverdue } from '../../../core/groupLeague'
import { ClockLimitChoice, clockLimitLabel } from '../../components/ClockLimitChoice'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Problem } from '../../components/Problem'
import { ScoreFigure } from '../../components/ScoreFigure'
import { SectionHeading } from '../../components/SectionHeading'
import {
  deleteGroupLeague,
  drawGroupLeague,
  groupPastLeague,
  joinGroupLeague,
  leaveGroupLeague,
  nextGroupLeague,
  publishGroupLeague,
  reorderGroupLeagueRounds,
  reportFixtureResult,
  setGroupLeagueClock,
  setGroupLeagueDeadline,
  type groupLeague,
} from '../../functions'
import { groupLeagueQuery, groupPastLeaguesQuery } from '../../queries'
import { countLabel, formatList } from '../../text'
import { useNow } from '../../useNow'
import { EnterScore } from '../sealedEvents/ReportTableResult'
import { SealedEventResults } from '../sealedEvents/SealedEventResults'
import { leagueOutcome, useGroupRefresh, usePlayGroupGame, type Group } from './group'
import { LeagueSealing, useLeagueLists, leaguePoints, SealLeagueList, StartLeagueDialog } from './GroupLeagueLists'
import { useMoment, inputMoment, momentFromInput } from '../../dates'
import { DropdownMenuItem } from '../../components/Menu'
import { nameColour } from '../../playerName'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { DisclosureChevron } from '../../components/DisclosureChevron'

type League = NonNullable<Awaited<ReturnType<typeof groupLeague>>>
type Fixture = League['fixtures'][number]

/** A group's round robin: an organizer's prompt to start one, the draft everyone can join, or the published fixtures and table. */
export function GroupLeague({ group, viewerId, member }: { group: Group; viewerId: string | null; member: boolean }) {
  const { data: league } = useQuery(groupLeagueQuery(group.token))
  if (league === undefined) return null
  return (
    <>
      {league === null ? (
        group.organizer ? (
          <NoLeague group={group} />
        ) : null
      ) : league.published ? (
        <PublishedLeague group={group} league={league} viewerId={viewerId} />
      ) : (
        <DraftLeague group={group} league={league} viewerId={viewerId} member={member} />
      )}
      <PastLeagues group={group} />
    </>
  )
}

/** Ended leagues stay readable, so a group can run one after another and look back on them. */
function PastLeagues({ group }: { group: Group }) {
  const [opened, setOpened] = useState<string | null>(null)
  const { data: leagues } = useQuery(groupPastLeaguesQuery(group.token))
  const { data: table } = useQuery({
    queryKey: [...groupLeagueQuery(group.token).queryKey, 'past', opened],
    enabled: opened !== null,
    queryFn: () => groupPastLeague({ data: { token: group.token, leagueId: opened! } }),
  })
  const moment = useMoment()
  if (!leagues?.length) return null
  return (
    <details data-past-leagues className="group/past mt-6 phone-bleed border-y border-edge">
      <summary className={FOLD}>
        <DisclosureChevron />
        <span className="rubric">Past leagues</span>
        <span className="readout text-sm text-faint">{leagues.length}</span>
      </summary>
      {/* Inside a `phone-bleed` the entries and their tables keep to the gutter, as the page's other content does. */}
      <ul className="space-y-1 px-(--phone-bleed) pb-2">
        {leagues.map((past) => (
          <li key={past.id}>
            <Button
              variant="ghost"
              size="sm"
              className="h-auto min-h-8 max-w-full justify-start py-1.5 text-left whitespace-normal"
              aria-expanded={opened === past.id}
              onClick={() => setOpened(opened === past.id ? null : past.id)}
            >
              <DisclosureChevron open={opened === past.id} />
              {past.winners.length ? <Trophy aria-hidden className="text-parchment" /> : null}
              <span>
                {past.winners.length
                  ? `${formatList(past.winners)} ${past.winners.length > 1 ? 'shared it' : 'won'} · ended ${moment(past.endedAt)}`
                  : `Ended ${moment(past.endedAt)}`}
                {` · ${countLabel(past.players, 'player')}`}
              </span>
            </Button>
            {opened === past.id && table ? <LeagueTable group={group} league={table} title="Final table" viewerId={null} /> : null}
          </li>
        ))}
      </ul>
    </details>
  )
}

/** A league's table, each player's sealed list under their name, so who plays what reads beside how they are doing. */
function LeagueTable({
  group,
  league,
  title,
  viewerId,
  playerIds,
}: {
  group: Group
  league: Pick<League, 'table' | 'players' | 'game'>
  title: string
  viewerId: string | null
  playerIds?: readonly string[]
}) {
  const lists = useLeagueLists({ group, game: league.game, viewerId, playerIds })
  return (
    <div data-league-lists data-onboarding="league-table" className="space-y-3">
      {lists?.own}
      <SealedEventResults
        event={`${group.name} league`}
        title={title}
        rows={league.table}
        format="league"
        partial={false}
        entries={league.players}
        label={(player) => (player.withdrawn ? `${player.name} (withdrawn)` : player.name)}
        detail={lists?.detail}
        actions={lists?.actions}
      />
      {league.game ? (
        <p className="text-xs text-dim">Every game is played with these lists, sealed to {leaguePoints(league.game)}.</p>
      ) : null}
    </div>
  )
}

/** A folded section's heading row, opened with the same chevron as every other disclosure. */
const FOLD = 'flex min-h-12 cursor-pointer items-center gap-2 bleed-px-2 py-2 hover:bg-raised'

function NoLeague({ group }: { group: Group }) {
  const [starting, setStarting] = useState(false)
  return (
    <section data-group-league>
      <SectionHeading title="League" />
      <p className="text-sm text-dim">
        Run a round robin: every member who joins plays every other member once. You review the draw before you publish it.
      </p>
      <Button variant="outline" className="mt-3" data-onboarding="league-start" onClick={() => setStarting(true)}>
        <Trophy /> Start a league
      </Button>
      {starting ? <StartLeagueDialog group={group} open={starting} onClose={() => setStarting(false)} /> : null}
    </section>
  )
}

function DraftLeague({ group, league, viewerId, member }: { group: Group; league: League; viewerId: string | null; member: boolean }) {
  const refresh = useGroupRefresh(group.token)
  const [confirming, setConfirming] = useState<'publish' | 'discard' | null>(null)
  const done = { onSettled: refresh, onSuccess: () => setConfirming(null) }
  const join = useMutation({ mutationFn: () => joinGroupLeague({ data: { token: group.token } }), onSettled: refresh })
  const leave = useMutation({ mutationFn: () => leaveGroupLeague({ data: { token: group.token } }), onSettled: refresh })
  const draw = useMutation({ mutationFn: () => drawGroupLeague({ data: { token: group.token } }), onSettled: refresh })
  const publish = useMutation({
    mutationFn: (seed: number) =>
      publishGroupLeague({ data: { token: group.token, seed, playerIds: league.players.map((player) => player.userId) } }),
    ...done,
  })
  const discard = useMutation({ mutationFn: () => deleteGroupLeague({ data: { token: group.token } }), ...done })
  const joined = league.players.some((player) => player.userId === viewerId)
  const count = league.players.length
  const rounds = new Set(league.fixtures.map((fixture) => fixture.round)).size
  const ready = count >= GROUP_LEAGUE_PLAYERS_MIN
  const pending = join.isPending || leave.isPending || draw.isPending
  const error = join.error ?? leave.error ?? draw.error
  const [clocking, setClocking] = useState(false)
  const menu = league.organizer ? (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More for the league" />}>
        <EllipsisVertical />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onClick={() => setClocking(true)}>
          <Timer /> {league.clockLimitMinutes ? 'Change chess clock' : 'Set chess clock'}
        </DropdownMenuItem>
        {ready ? (
          <DropdownMenuItem disabled={pending} onClick={() => draw.mutate()}>
            <Shuffle /> Draw again
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => (discard.reset(), setConfirming('discard'))}>
          <Trash2 /> Discard league
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null
  const hint = [
    !league.organizer
      ? 'Everyone who joins before the organizers publish the league plays every other player once.'
      : !ready
        ? `At least ${GROUP_LEAGUE_PLAYERS_MIN} players need to join before you can publish.`
        : `${countLabel(rounds, 'round')}: each player meets every other once${count % 2 ? ' and sits out one round' : ''}. Only organizers see the draw until it’s published.`,
    league.clockLimitMinutes ? `Chess clock: ${clockLimitLabel(league.clockLimitMinutes)}.` : null,
  ]
    .filter(Boolean)
    .join(' ')
  const actions =
    member || league.organizer ? (
      <div data-onboarding="league-draft" className="flex flex-wrap items-center gap-2">
        {member && league.game ? <SealLeagueList group={group} game={league.game} sealed={joined} primary={!league.organizer} /> : null}
        {member && joined ? (
          <Button variant="ghost" disabled={pending} onClick={() => leave.mutate()}>
            <LogOut /> Leave league
          </Button>
        ) : member && !league.game ? (
          <Button variant={league.organizer ? 'outline' : 'default'} disabled={pending} onClick={() => join.mutate()}>
            <UserPlus /> Join league
          </Button>
        ) : null}
        {league.organizer ? (
          <Button disabled={pending || !ready} onClick={() => (publish.reset(), setConfirming('publish'))}>
            <Send /> Publish
          </Button>
        ) : null}
      </div>
    ) : null
  return (
    <section data-group-league>
      <SectionHeading title="League" detail={<span className={`${OUTLINE_TAG} border-edge text-dim`}>Draft</span>} action={menu} />
      <p className="mb-3 text-sm text-dim">
        {league.game
          ? `Lists are sealed to ${leaguePoints(league.game)} and revealed when the league is published.`
          : count
            ? `${formatList(league.players.map((player) => player.name))} ${count === 1 ? 'has joined' : 'have joined'}.`
            : 'Nobody has joined yet.'}
      </p>
      {/* Laid out as a hidden-list game is: its players as ruled rows, then what the reader can do and what it waits on. */}
      <div className="phone-bleed border-y border-edge">
        {league.game && count ? (
          <LeagueSealing group={group} league={league} game={league.game} viewerId={viewerId} />
        ) : league.game ? (
          <p className="px-4 py-2.5 text-sm text-dim max-sm:px-(--phone-bleed)">Nobody has sealed a list yet.</p>
        ) : null}
        <div className={`space-y-3 px-4 py-4 max-sm:px-(--phone-bleed) ${league.game ? 'border-t border-edge' : ''}`}>
          {actions}
          <p className="text-xs text-dim">{hint}</p>
          {error ? <Problem error={error} /> : null}
        </div>
      </div>
      {clocking ? <ClockDialog group={group} minutes={league.clockLimitMinutes} onClose={() => setClocking(false)} /> : null}
      {league.organizer && ready ? (
        <div className="mt-6">
          <Rounds group={group} league={league} viewerId={viewerId} now={0} />
        </div>
      ) : null}
      <ConfirmDialog
        open={confirming === 'publish'}
        title="Publish the league?"
        description={`${countLabel(count, 'player')}, ${countLabel(rounds, 'round')}. ${league.game ? 'Every sealed list is revealed. ' : ''}Nobody else can join, and the fixtures can’t be drawn again.`}
        cancel="Keep reviewing"
        confirm="Publish"
        pendingLabel="Publishing…"
        pending={publish.isPending}
        error={publish.error}
        onClose={() => setConfirming(null)}
        onConfirm={() => league.seed !== null && publish.mutate(league.seed)}
      />
      <ConfirmDialog
        open={confirming === 'discard'}
        title="Discard this league?"
        description={`Everyone who joined comes off it${league.game ? ', with their sealed lists' : ''}. You can start another.`}
        cancel="Keep"
        confirm="Discard"
        pendingLabel="Discarding…"
        destructive
        pending={discard.isPending}
        error={discard.error}
        onClose={() => setConfirming(null)}
        onConfirm={() => discard.mutate()}
      />
    </section>
  )
}

function PublishedLeague({ group, league, viewerId }: { group: Group; league: League; viewerId: string | null }) {
  const refresh = useGroupRefresh(group.token)
  const now = useNow(league.deadlines)
  const [confirming, setConfirming] = useState<'withdraw' | 'end' | null>(null)
  const [deadlineRound, setDeadlineRound] = useState<number | null>(null)
  const [clocking, setClocking] = useState(false)
  const [reordering, setReordering] = useState(false)
  const rounds = [...new Set(league.fixtures.map((fixture) => fixture.round))].toSorted((a, b) => a - b)
  const done = { onSettled: refresh, onSuccess: () => setConfirming(null) }
  const withdraw = useMutation({ mutationFn: () => leaveGroupLeague({ data: { token: group.token } }), ...done })
  const end = useMutation({ mutationFn: () => deleteGroupLeague({ data: { token: group.token } }), ...done })
  const playing = league.players.some((player) => player.userId === viewerId && !player.withdrawn)
  const games = league.fixtures.filter((fixture) => fixture.bId !== null && fixture.status !== 'void')
  const finished = games.filter((fixture) => fixture.status === 'finished').length
  const overdue = games.filter((fixture) => leagueFixtureOverdue(fixture.status, league.deadlines[fixture.round - 1] ?? null, now)).length
  const menu =
    league.organizer || playing ? (
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More for the league" />}>
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {league.organizer && !league.complete ? (
            <>
              <DropdownMenuItem onClick={() => setClocking(true)}>
                <Timer /> {league.clockLimitMinutes ? 'Change chess clock' : 'Set chess clock'}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setReordering(true)}>
                <ArrowUpDown /> Reorder rounds
              </DropdownMenuItem>
              {rounds.map((round) => (
                <DropdownMenuItem key={round} onClick={() => setDeadlineRound(round)}>
                  <CalendarClock /> {league.deadlines[round - 1] == null ? `Set round ${round} deadline` : `Change round ${round} deadline`}
                </DropdownMenuItem>
              ))}
            </>
          ) : null}
          {playing ? (
            <DropdownMenuItem variant="destructive" onClick={() => (withdraw.reset(), setConfirming('withdraw'))}>
              <LogOut /> Withdraw from league
            </DropdownMenuItem>
          ) : null}
          {league.organizer ? (
            <DropdownMenuItem variant="destructive" onClick={() => (end.reset(), setConfirming('end'))}>
              <Trash2 /> End league
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null
  return (
    <section data-group-league className="space-y-6">
      {league.complete ? <LeagueComplete group={group} league={league} /> : null}
      <LeagueTable
        group={group}
        league={league}
        title={league.complete ? 'Final table' : 'League table'}
        viewerId={viewerId}
        playerIds={league.complete ? undefined : league.players.map((player) => player.userId)}
      />
      <div data-onboarding="league-fixtures">
        <SectionHeading
          title="Fixtures"
          detail={reordering ? <span className={`${OUTLINE_TAG} border-edge text-dim`}>Reordering</span> : undefined}
          action={reordering ? undefined : menu}
        />
        <p className="text-sm text-dim">
          {finished} of {countLabel(games.length, 'game')} played
          {overdue ? (
            <>
              {' · '}
              <span className="text-discarded">{overdue} overdue</span>
            </>
          ) : null}
          {league.complete ? '.' : '. Play rounds in any order.'}
        </p>
        <LeagueClock group={group} league={league} editable={false} />
        {reordering ? (
          <ReorderRounds group={group} league={league} onClose={() => setReordering(false)} />
        ) : (
          <Rounds group={group} league={league} viewerId={viewerId} now={now} />
        )}
        {deadlineRound !== null ? (
          <DeadlineDialog
            group={group}
            round={deadlineRound}
            deadline={league.deadlines[deadlineRound - 1] ?? null}
            onClose={() => setDeadlineRound(null)}
          />
        ) : null}
        {clocking ? <ClockDialog group={group} minutes={league.clockLimitMinutes} onClose={() => setClocking(false)} /> : null}
      </div>
      <ConfirmDialog
        open={confirming === 'withdraw'}
        title="Withdraw from the league?"
        description="Your games still to play become void. Results you’ve already played stay on the table."
        cancel="Stay in"
        confirm="Withdraw"
        pendingLabel="Withdrawing…"
        destructive
        pending={withdraw.isPending}
        error={withdraw.error}
        onClose={() => setConfirming(null)}
        onConfirm={() => withdraw.mutate()}
      />
      <ConfirmDialog
        open={confirming === 'end'}
        title="End the league?"
        description="This removes its fixtures and table. Its battles stay on the group leaderboard."
        cancel="Keep league"
        confirm="End league"
        pendingLabel="Ending…"
        destructive
        pending={end.isPending}
        error={end.error}
        onClose={() => setConfirming(null)}
        onConfirm={() => end.mutate()}
      />
    </section>
  )
}

/**
 * A league with nothing left to play: who won, and for organizers the next league, which opens as a draft with the same
 * players so nobody has to join again.
 */
function LeagueComplete({ group, league }: { group: Group; league: League }) {
  const refresh = useGroupRefresh(group.token)
  const [confirming, setConfirming] = useState(false)
  const next = useMutation({
    mutationFn: () => nextGroupLeague({ data: { token: group.token } }),
    onSettled: refresh,
    onSuccess: () => setConfirming(false),
  })
  const members = new Set(group.members.filter((member) => member.status === 'accepted').map((member) => member.userId))
  const staying = league.players.filter((player) => !player.withdrawn && members.has(player.userId))
  return (
    <div data-league-complete className="phone-bleed flex flex-wrap items-center gap-x-4 gap-y-3 border-y border-edge bleed-px-2 py-4">
      <Trophy aria-hidden className="size-6 shrink-0 text-parchment" />
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="text-2xl leading-tight break-words">{leagueOutcome(league)}</h2>
        <p className="mt-1 text-sm text-dim">
          Every game is played, so the table below is final.
          {league.organizer ? ' Start the next league to run it again with the same players.' : null}
        </p>
      </div>
      {league.organizer ? (
        <Button className="pointer-coarse:h-11" onClick={() => (next.reset(), setConfirming(true))}>
          <Repeat /> Start the next league
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title="Start the next league?"
        description={
          league.game
            ? `This league ends and its final table moves to Past leagues. The next opens as a draft that seals lists to the same points and house rules${league.clockLimitMinutes ? ', with the same chess clock' : ''}. Everyone seals a new list to join, and you publish it once they have.`
            : `This league ends and its final table moves to Past leagues. The next opens as a draft with ${staying.length ? formatList(staying.map((player) => player.name)) : 'nobody'} already in${league.clockLimitMinutes ? ' and the same chess clock' : ''}. Anyone else in the group can join before you publish it.`
        }
        cancel="Not yet"
        confirm="Start the next league"
        pendingLabel="Starting…"
        pending={next.isPending}
        error={next.error}
        onClose={() => setConfirming(false)}
        onConfirm={() => next.mutate()}
      />
    </div>
  )
}

/**
 * Every round's fixtures with its deadline; a draft's are the organizer's preview. The current round and any round with
 * a game of the reader's still to play are open; the rest fold to their heading.
 */
function Rounds({ group, league, viewerId, now }: { group: Group; league: League; viewerId: string | null; now: number }) {
  const play = usePlayGroupGame(group.token, league.game?.token)
  const refresh = useGroupRefresh(group.token)
  const moment = useMoment()
  const names = new Map(league.players.map((player) => [player.userId, player]))
  const playerName = (userId: string) => {
    const player = names.get(userId)
    return player ? <span style={nameColour({ id: userId, colour: player.colour })}>{player.name}</span> : 'A player'
  }
  const rounds = [...new Set(league.fixtures.map((fixture) => fixture.round))].toSorted((a, b) => a - b)
  const unsealed = (userId: string | null) => Boolean(userId && league.game && !league.game.sealedIds.includes(userId))
  const unsettled = (round: number) =>
    league.fixtures.some((fixture) => fixture.round === round && (fixture.status === 'open' || fixture.status === 'playing'))
  // Rounds play in any order, so the earliest with a game still to finish is current and later unfinished ones wait.
  const current = league.published ? rounds.find(unsettled) : rounds[0]
  const gate = (round: number) => (!league.published ? 'pending' : round === current ? 'current' : unsettled(round) ? 'pending' : undefined)
  const yours = (round: number) =>
    league.fixtures.some(
      (fixture) =>
        fixture.round === round &&
        (fixture.status === 'open' || fixture.status === 'playing') &&
        (fixture.aId === viewerId || fixture.bId === viewerId),
    )
  // Which rounds open is settled on arrival; a round finishing while it is read stays open rather than folding under the reader.
  const [opened] = useState(() => new Set(rounds.filter((round) => round === current || yours(round))))
  return (
    <div className="mt-4 space-y-3">
      {play.error ? <Problem error={play.error} /> : null}
      <div className="phone-bleed border-t border-edge">
        {rounds.map((round) => {
          const deadline = league.deadlines[round - 1] ?? null
          const live = gate(round) === 'current'
          return (
            <details
              key={round}
              data-league-round={round}
              data-gate={gate(round)}
              className="group/round border-b border-edge"
              open={opened.has(round)}
            >
              <summary className={`${FOLD} justify-between`}>
                <span className="flex items-center gap-2">
                  <DisclosureChevron />
                  <span className={`text-sm font-semibold ${live ? 'text-parchment' : 'text-bone'}`}>Round {round}</span>
                </span>
                {deadline !== null ? <span className="text-xs text-dim">Due {moment(deadline)}</span> : null}
              </summary>
              <ol className="divide-y divide-edge border-t border-edge">
                {league.fixtures
                  .filter((fixture) => fixture.round === round)
                  .map((fixture) => (
                    <FixtureRow
                      key={fixture.table}
                      fixture={fixture}
                      name={playerName}
                      viewerId={viewerId}
                      waiting={unsealed(fixture.aId) || unsealed(fixture.bId)}
                      live={live}
                      overdue={leagueFixtureOverdue(fixture.status, deadline, now)}
                      pending={play.isPending}
                      onPlay={(opponentId) => fixture.key && play.mutate({ opponentIds: [opponentId], fixture: fixture.key })}
                      onScore={
                        league.organizer && fixture.key
                          ? async (vp, missionPackId) => {
                              await reportFixtureResult({ data: { token: group.token, fixture: fixture.key, vp, missionPackId } })
                              await refresh()
                            }
                          : null
                      }
                    />
                  ))}
              </ol>
            </details>
          )
        })}
      </div>
    </div>
  )
}

/**
 * An organizer's edit of a published league's round order, laid out as the draft's review is: every round and its
 * pairings, rearranged here and saved as one change. A round with a game started or scored stays where it is, and no
 * round moves past it, so nothing already played changes round.
 */
function ReorderRounds({ group, league, onClose }: { group: Group; league: League; onClose: () => void }) {
  const refresh = useGroupRefresh(group.token)
  const rounds = [...new Set(league.fixtures.map((fixture) => fixture.round))].toSorted((a, b) => a - b)
  const [order, setOrder] = useState(rounds)
  // What the page read when the edit opened, kept with the order it edits even if the league refreshes meanwhile, so the
  // server refuses a save that another organizer's reorder has overtaken.
  const [seen] = useState(() => rounds.map((round) => league.fixtures.find((fixture) => fixture.round === round)?.key ?? ''))
  const save = useMutation({
    mutationFn: () => reorderGroupLeagueRounds({ data: { token: group.token, order, seen } }),
    onSettled: refresh,
    onSuccess: onClose,
  })
  const moment = useMoment()
  const names = new Map(league.players.map((player) => [player.userId, player]))
  const playerName = (userId: string) => {
    const player = names.get(userId)
    return player ? <span style={nameColour({ id: userId, colour: player.colour })}>{player.name}</span> : 'A player'
  }
  const started = (round: number) =>
    league.fixtures.some((fixture) => fixture.round === round && (fixture.status === 'playing' || fixture.status === 'finished'))
  const swappable = (at: number) => at >= 0 && at + 1 < order.length && !started(order[at]!) && !started(order[at + 1]!)
  const swap = (at: number) => setOrder((current) => current.with(at, current[at + 1]!).with(at + 1, current[at]!))
  const moved = order.filter((round, at) => round !== rounds[at]).length
  // A deadline belongs to the place in the schedule, not to the games, so it stays put as rounds move past it.
  const deadline = (at: number) => league.deadlines[at] ?? null
  return (
    <div className="mt-4">
      <ol className="phone-bleed divide-y divide-edge border-y border-edge">
        {order.map((round, at) => {
          const locked = started(round)
          const shifted = round !== at + 1
          const due = deadline(at)
          return (
            <li
              key={round}
              data-reorder-round={round}
              className={`flex items-start gap-3 bleed-px-2 py-3 transition-colors ${
                locked ? 'text-dim' : shifted ? 'bg-parchment/5 shadow-[inset_3px_0_0_var(--color-parchment)]' : ''
              }`}
            >
              <span
                aria-hidden
                className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border text-sm font-semibold tabular-nums ${
                  locked ? 'border-edge text-faint' : shifted ? 'border-parchment/60 text-parchment' : 'border-edge text-bone'
                }`}
              >
                {at + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={`text-sm font-semibold ${locked ? 'text-dim' : 'text-bone'}`}>Round {at + 1}</span>
                  {shifted ? <span className={`${OUTLINE_TAG} border-parchment/50 text-parchment`}>Was round {round}</span> : null}
                  {locked ? (
                    <span className={`${OUTLINE_TAG} inline-flex items-center gap-1 border-edge text-dim`}>
                      <Lock aria-hidden className="size-3" /> Started
                    </span>
                  ) : null}
                  {due !== null ? (
                    <span className="flex items-center gap-1 text-xs text-dim">
                      <CalendarClock aria-hidden className="size-3.5" /> Due {moment(due)}
                    </span>
                  ) : null}
                </div>
                <ul className="mt-1.5 flex flex-col gap-y-1 text-sm sm:flex-row sm:flex-wrap sm:gap-x-6">
                  {league.fixtures
                    .filter((fixture) => fixture.round === round)
                    .map((fixture) => (
                      <li
                        key={fixture.table}
                        className={`flex min-w-0 items-center gap-1.5 ${locked ? 'opacity-70' : ''} ${fixture.status === 'void' ? 'text-faint line-through' : ''}`}
                      >
                        <span className="min-w-0 truncate font-medium">
                          {playerName(fixture.aId)}
                          {fixture.bId ? (
                            <>
                              <span className="font-normal text-dim"> vs </span>
                              {playerName(fixture.bId)}
                            </>
                          ) : null}
                        </span>
                        {fixture.bId ? null : <span className={`${OUTLINE_TAG} border-edge text-dim`}>Bye</span>}
                      </li>
                    ))}
                </ul>
              </div>
              {locked ? null : (
                <span className="flex shrink-0 flex-col gap-1">
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label={`Move round ${at + 1} up`}
                    disabled={save.isPending || !swappable(at - 1)}
                    onClick={() => swap(at - 1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label={`Move round ${at + 1} down`}
                    disabled={save.isPending || !swappable(at)}
                    onClick={() => swap(at)}
                  >
                    <ArrowDown />
                  </Button>
                </span>
              )}
            </li>
          )
        })}
      </ol>
      <p className="mt-3 text-xs text-dim">
        Each round keeps its games and byes. A round with a game started or scored stays put, and no round moves past it. Deadlines stay
        with the round number.
      </p>
      {save.error ? (
        <div className="mt-3">
          <Problem error={save.error} />
        </div>
      ) : null}
      {/* Kept in reach while a long schedule scrolls, above the phone's tab bar as the simulator's results are. */}
      <div className="phone-bleed sticky bottom-16 z-20 mt-4 flex flex-wrap items-center gap-2 border-t border-edge bg-sunken bleed-px-2 py-3 min-[860px]:bottom-0">
        <span className="mr-auto text-sm text-dim">{moved ? `${countLabel(moved, 'round')} moved` : 'Move rounds with the arrows'}</span>
        <Button variant="ghost" disabled={save.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!moved || save.isPending} onClick={() => save.mutate()}>
          <Check /> {save.isPending ? 'Saving…' : 'Save order'}
        </Button>
      </div>
    </div>
  )
}

function FixtureRow({
  fixture,
  name,
  viewerId,
  waiting,
  live,
  overdue,
  pending,
  onPlay,
  onScore,
}: {
  fixture: Fixture
  name: (userId: string) => ReactNode
  viewerId: string | null
  /** Whether a player's sealed list was unsealed, so the game waits for its replacement. */
  waiting: boolean
  /** Whether the fixture is in the current round, whose start is the one green action. */
  live: boolean
  overdue: boolean
  pending: boolean
  onPlay: (opponentId: string) => void
  /** How an organizer records a game played without tracking it here, or null for anyone else. */
  onScore: ((vp: [number, number], missionPackId: string | null) => Promise<unknown>) | null
}) {
  const own = fixture.aId === viewerId || fixture.bId === viewerId
  const opponent = fixture.aId === viewerId ? fixture.bId : fixture.aId
  const { battle, status } = fixture
  return (
    <li
      data-fixture={fixture.table}
      className={`flex min-h-13 min-w-0 flex-wrap items-center gap-x-2 gap-y-2 bleed-px-2 py-2 sm:gap-x-3 sm:px-3 ${own ? 'bg-parchment/5' : ''} ${status === 'void' ? 'text-faint' : ''}`}
    >
      <span
        className={`min-w-0 flex-[1_1_8rem] text-[0.9375rem] font-semibold break-words ${status === 'void' ? 'line-through decoration-discarded' : ''}`}
      >
        {name(fixture.aId)}
        {fixture.bId ? <span className="font-normal text-dim"> vs </span> : null}
        {fixture.bId ? name(fixture.bId) : null}
      </span>
      {overdue ? <span className={`${OUTLINE_TAG} border-discarded/60 text-discarded`}>Overdue</span> : null}
      {status === 'bye' ? (
        <span className={`${OUTLINE_TAG} border-edge text-dim`}>Bye</span>
      ) : status === 'void' ? (
        <span className={`${OUTLINE_TAG} border-edge text-faint`}>Void</span>
      ) : battle ? (
        <Link
          to="/battles/$token"
          params={{ token: battle.token }}
          className="shrink-0 text-sm font-semibold text-bone hover:text-parchment"
        >
          {status === 'finished' ? (
            <ScoreFigure a={battle.scores[0] ?? 0} b={battle.scores[1] ?? 0} />
          ) : battle.status === 'playing' ? (
            'Playing'
          ) : (
            'Setting up'
          )}
        </Link>
      ) : fixture.key && waiting ? (
        <span className="shrink-0 text-sm text-faint">Waiting for a list</span>
      ) : own && opponent && fixture.key ? (
        <Button size="sm" variant={live ? 'default' : 'outline'} disabled={pending} onClick={() => onPlay(opponent)}>
          <Swords /> Start battle
        </Button>
      ) : fixture.key ? (
        <span className="shrink-0 text-sm text-faint">Not started</span>
      ) : null}
      {onScore && fixture.bId && (status === 'open' || status === 'playing') ? (
        <EnterScore
          title={`Round ${fixture.round}, game ${fixture.table} score`}
          label={`Enter score for round ${fixture.round}, game ${fixture.table}`}
          description="For a game that wasn’t tracked here. It counts for the league table but not the leaderboard."
          names={[name(fixture.aId), name(fixture.bId)]}
          save={onScore}
        />
      ) : null}
    </li>
  )
}

/** The chess clock every fixture plays to, which only organizers set; a league without one leaves it to each table. */
function LeagueClock({ group, league, editable = true }: { group: Group; league: League; editable?: boolean }) {
  const [editing, setEditing] = useState(false)
  const minutes = league.clockLimitMinutes
  // A running league's organizer sets it from the fixtures' menu, so the line only reports a clock that's set.
  if (!minutes && (!league.organizer || !editable)) return null
  return (
    <div data-league-clock className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-dim">
      <span>{minutes ? `Chess clock: ${clockLimitLabel(minutes)}.` : 'Each table sets its own chess clock.'}</span>
      {league.organizer && editable ? (
        <Button variant="ghost" size="xs" onClick={() => setEditing(true)}>
          <Timer /> {minutes ? 'Change' : 'Set chess clock'}
        </Button>
      ) : null}
      {editing ? <ClockDialog group={group} minutes={minutes} onClose={() => setEditing(false)} /> : null}
    </div>
  )
}

function ClockDialog({ group, minutes, onClose }: { group: Group; minutes: number | null; onClose: () => void }) {
  const refresh = useGroupRefresh(group.token)
  const [value, setValue] = useState(minutes)
  const save = useMutation({
    mutationFn: () => setGroupLeagueClock({ data: { token: group.token, minutes: value } }),
    onSettled: refresh,
    onSuccess: onClose,
  })
  return (
    <ConfirmDialog
      title="League chess clock"
      description="Every fixture that hasn’t started plays to it, and its players can’t change it."
      cancel="Cancel"
      confirm="Save chess clock"
      pendingLabel="Saving…"
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onConfirm={() => save.mutate()}
    >
      <ClockLimitChoice
        value={value}
        none={{ name: 'Players choose', detail: 'Each table sets its own' }}
        disabled={save.isPending}
        onChange={setValue}
      />
    </ConfirmDialog>
  )
}

function DeadlineDialog({
  group,
  round,
  deadline,
  onClose,
}: {
  group: Group
  round: number
  deadline: number | null
  onClose: () => void
}) {
  const refresh = useGroupRefresh(group.token)
  const [value, setValue] = useState(inputMoment(deadline))
  const save = useMutation({
    mutationFn: () => setGroupLeagueDeadline({ data: { token: group.token, round, deadline: momentFromInput(value) } }),
    onSettled: refresh,
    onSuccess: onClose,
  })
  return (
    <ConfirmDialog
      title={`Round ${round} deadline`}
      description="Games still unfinished after it show as overdue. Nothing is scored for them."
      cancel="Cancel"
      confirm={value ? 'Save deadline' : 'Clear deadline'}
      pendingLabel="Saving…"
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onConfirm={() => save.mutate()}
    >
      <div className="space-y-1.5">
        <Label htmlFor="league-deadline">Finish by</Label>
        <Input id="league-deadline" type="datetime-local" value={value} onChange={(event) => setValue(event.target.value)} />
      </div>
    </ConfirmDialog>
  )
}
