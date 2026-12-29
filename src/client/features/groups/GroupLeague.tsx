import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarClock,
  Check,
  Download,
  EllipsisVertical,
  Lock,
  LogOut,
  Repeat,
  Send,
  Shuffle,
  Timer,
  Trash2,
  Trophy,
  UserPlus,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { GROUP_LEAGUE_PLAYERS_MIN, leagueFixtureOverdue } from '../../../core/groupLeague'
import { ClockLimitChoice, clockLimitLabel } from '../../components/ClockLimitChoice'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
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
  setGroupLeagueClock,
  setGroupLeagueDeadline,
  type groupLeague,
} from '../../functions'
import { AFTER_WRITE } from '../../productSignals'
import { groupLeagueQuery, sealedEventReadsKey, type groupPastLeaguesQuery, type QueryData } from '../../queries'
import { countLabel, formatList } from '../../text'
import { useNow } from '../../useNow'
import { RoundPicture } from './RoundPicture'
import { useExportResults } from '../sealedEvents/useExportResults'
import { GuideHelp } from '../onboarding/GuideHelp'
import { GroupRow } from './GroupRow'
import { gameName, leagueOutcome, useGroupRefresh, type Group } from './group'
import {
  eliminationHint,
  EliminationNow,
  eliminationReady,
  EliminationSealing,
  EliminationTable,
  isElimination,
  varietyRule,
} from './EliminationLeague'
import { LeagueSealing, useLeagueLists, leaguePoints, SealLeagueList } from './GroupLeagueLists'
import { useMoment, inputMoment, momentFromInput } from '../../dates'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/Menu'
import { nameColour } from '../../playerName'
import { OUTLINE_TAG } from '../../components/rosterSetup'

type League = NonNullable<Awaited<ReturnType<typeof groupLeague>>>

const leagueRounds = (league: Pick<League, 'fixtures'>) =>
  [...new Set(league.fixtures.map((fixture) => fixture.round))].toSorted((a, b) => a - b)

const playerNameIn = (league: League) => {
  const players = new Map(league.players.map((player) => [player.userId, player]))
  return (userId: string) => {
    const player = players.get(userId)
    return player ? <span style={nameColour({ id: userId, colour: player.colour })}>{player.name}</span> : 'A player'
  }
}

/** What the group is playing over several rounds. */
export function GroupLeague({
  group,
  viewerId,
  member,
  status,
}: {
  group: Group
  viewerId: string | null
  member: boolean
  status: ReactNode
}) {
  const { data: league } = useQuery(groupLeagueQuery(group.token))
  if (!league) return null
  return (
    <div data-onboarding="league-section">
      {league.published ? (
        <PublishedLeague group={group} league={league} viewerId={viewerId} member={member} status={status} />
      ) : (
        <DraftLeague group={group} league={league} viewerId={viewerId} member={member} status={status} />
      )}
    </div>
  )
}

type Past = NonNullable<QueryData<typeof groupPastLeaguesQuery>>[number]

export function PastLeague({ group, past, viewerId }: { group: Group; past: Past; viewerId: string | null }) {
  const [open, setOpen] = useState(false)
  const { data: league } = useQuery({
    // Apart from the answers an older release saved, which hold no games.
    queryKey: [...groupLeagueQuery(group.token).queryKey, 'ended', past.id],
    enabled: open,
    queryFn: () => groupPastLeague({ data: { token: group.token, leagueId: past.id } }),
  })
  const title = past.winners.length
    ? `${formatList(past.winners)} ${past.winners.length > 1 ? 'shared' : 'won'} ${past.elimination ? 'last list standing' : 'the round robin'}`
    : `${past.elimination ? 'Last list standing' : 'The round robin'} ended with no winner`
  return (
    <div data-past-league>
      <GroupRow icon={Trophy} title={title} onOpen={() => setOpen(true)} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle className="text-2xl">{title}</DialogTitle>
          </DialogHeader>
          <DialogBody>{league ? <EndedLeague group={group} league={league} viewerId={viewerId} /> : null}</DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function EndedLeague({
  group,
  league,
  viewerId,
}: {
  group: Group
  league: NonNullable<Awaited<ReturnType<typeof groupPastLeague>>>
  viewerId: string | null
}) {
  const results = useExportResults({ event: group.name, rows: league.table, entries: league.players, label: resultsName })
  // A server still on an older release answers without them, while a deploy or a rollback is under way.
  const fixtures = (league as Partial<typeof league>).fixtures ?? []
  return (
    <div className="space-y-4">
      <RoundPicture
        group={group}
        league={{ ...league, fixtures, published: true, organizer: false, deadlines: [] }}
        viewerId={viewerId}
        now={0}
        ended
      />
      {isElimination(league) ? (
        <EliminationTable group={group} league={league} title="Lists left" viewerId={viewerId} running={false} />
      ) : league.game ? (
        <LeagueLists group={group} players={league.players} game={league.game} viewerId={null} />
      ) : null}
      {league.elimination ? null : (
        <Button variant="outline" onClick={() => void results.exportFile()}>
          <Download /> {results.native ? (results.copied ? 'Copied results' : 'Copy results') : 'Export results'}
        </Button>
      )}
      {results.problem ? <Problem>{results.problem}</Problem> : null}
    </div>
  )
}

const resultsName = (player: League['players'][number]) => (player.withdrawn ? `${player.name} (withdrawn)` : player.name)

/** The lists everyone plays with, which a published round robin shows to all of them. */
function LeagueLists({
  group,
  players,
  game,
  viewerId,
  running = false,
}: {
  group: Group
  players: League['players']
  game: NonNullable<League['game']>
  viewerId: string | null
  running?: boolean
}) {
  const playerIds = running ? players.map((player) => player.userId) : undefined
  const lists = useLeagueLists({ group, game, viewerId, playerIds })
  return (
    <div data-league-lists className="space-y-3">
      {lists?.own}
      <h3 className="text-xs font-bold text-dim">Lists, sealed to {leaguePoints(game)}</h3>
      <ul className="phone-bleed divide-y divide-edge border-y border-edge">
        {players.map((player) => (
          <li key={player.userId} data-list-of={player.name} className="flex min-h-11 min-w-0 items-center gap-3 bleed-px-2 py-1.5">
            <span
              className="w-24 shrink-0 truncate text-sm font-semibold sm:w-36"
              style={nameColour({ id: player.userId, colour: player.colour })}
            >
              {player.name}
            </span>
            <span className="min-w-0 flex-1">{lists?.detail(player.userId)}</span>
            {lists?.actions(player.userId)}
          </li>
        ))}
      </ul>
    </div>
  )
}

function LeagueMenu({ children }: { children?: ReactNode }) {
  return (
    <span className="flex items-center gap-1">
      <GuideHelp task="league">Fixtures guide</GuideHelp>
      {children ? (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More for the fixtures" />}>
            <EllipsisVertical />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {children}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </span>
  )
}

function ClockItem({ minutes, onClick }: { minutes: number | null; onClick: () => void }) {
  return (
    <DropdownMenuItem opens onClick={onClick}>
      <Timer /> {minutes ? 'Change chess clock' : 'Set chess clock'}
    </DropdownMenuItem>
  )
}

type LeagueProps = { group: Group; league: League; viewerId: string | null; member: boolean; status: ReactNode }

function DraftLeague({ group, league, viewerId, member, status }: LeagueProps) {
  const refresh = useGroupRefresh(group.token)
  const [confirming, setConfirming] = useState<'publish' | 'discard' | null>(null)
  const done = { onSettled: refresh, onSuccess: () => setConfirming(null) }
  const join = useMutation({ mutationFn: () => joinGroupLeague({ data: { token: group.token } }), onSettled: refresh })
  const leave = useMutation({ mutationFn: () => leaveGroupLeague({ data: { token: group.token } }), onSettled: refresh })
  const draw = useMutation({ mutationFn: () => drawGroupLeague({ data: { token: group.token } }), onSettled: refresh })
  const queryClient = useQueryClient()
  const refreshLists = () =>
    Promise.all(
      (league.elimination?.games ?? (league.game ? [league.game] : [])).map((game) =>
        queryClient.invalidateQueries({ queryKey: sealedEventReadsKey(game.token) }, AFTER_WRITE),
      ),
    )
  const publish = useMutation({
    mutationFn: (seed: number) =>
      publishGroupLeague({ data: { token: group.token, seed, playerIds: league.players.map((player) => player.userId) } }),
    ...done,
    // Publishing reveals the sealed lists, which the page shows straight away.
    onSettled: () => Promise.all([refresh(), refreshLists()]),
  })
  const discard = useMutation({ mutationFn: () => deleteGroupLeague({ data: { token: group.token } }), ...done })
  const joined = league.players.some((player) => player.userId === viewerId)
  const count = league.players.length
  const rounds = new Set(league.fixtures.map((fixture) => fixture.round)).size
  const elimination = isElimination(league) ? league : null
  const ready = elimination ? eliminationReady(elimination) : count >= GROUP_LEAGUE_PLAYERS_MIN
  const pending = join.isPending || leave.isPending || draw.isPending
  const error = join.error ?? leave.error ?? draw.error
  const [clocking, setClocking] = useState(false)
  const menu = league.organizer ? (
    <LeagueMenu>
      <ClockItem minutes={league.clockLimitMinutes} onClick={() => setClocking(true)} />
      {ready && !elimination ? (
        <DropdownMenuItem disabled={pending} onClick={() => draw.mutate()}>
          <Shuffle /> Draw again
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem opens variant="destructive" disabled={pending} onClick={() => (discard.reset(), setConfirming('discard'))}>
        <Trash2 /> Discard
      </DropdownMenuItem>
    </LeagueMenu>
  ) : member ? (
    <LeagueMenu />
  ) : null
  const hint = [
    elimination
      ? eliminationHint(elimination)
      : !league.organizer
        ? 'Everyone who joins before the fixtures are published plays every other player once.'
        : !ready
          ? `At least ${GROUP_LEAGUE_PLAYERS_MIN} players need to join before you can publish.`
          : `${countLabel(rounds, 'round')}: each player meets every other once${count % 2 ? ' and sits out one round' : ''}.`,
    league.clockLimitMinutes ? `Chess clock: ${clockLimitLabel(league.clockLimitMinutes)}.` : null,
  ]
    .filter(Boolean)
    .join(' ')
  const actions =
    member || league.organizer ? (
      <div data-onboarding="league-draft" className="flex flex-wrap items-center gap-2">
        {member && league.game && !elimination ? (
          <SealLeagueList group={group} game={league.game} sealed={joined} primary={!league.organizer} />
        ) : null}
        {member && joined ? (
          <Button variant="ghost" disabled={pending} onClick={() => leave.mutate()}>
            <LogOut /> Leave
          </Button>
        ) : member && !league.game ? (
          <Button variant={league.organizer ? 'outline' : 'default'} disabled={pending} onClick={() => join.mutate()}>
            <UserPlus /> Join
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
      <SectionHeading title={gameName(league)} detail={status} action={menu ?? <></>} />
      <p className="mb-3 text-sm text-dim">
        {league.game
          ? elimination
            ? `Seal ${elimination.elimination.listsEach} lists of ${leaguePoints(league.game)}${varietyRule(elimination.elimination.variety)}. A list that loses is out, and the last player with a list wins.`
            : `Lists are sealed to ${leaguePoints(league.game)} and revealed when the fixtures are published.`
          : count
            ? `${formatList(league.players.map((player) => player.name))} ${count === 1 ? 'has joined' : 'have joined'}.`
            : 'Nobody has joined yet.'}
      </p>
      <div className="phone-bleed border-y border-edge">
        {elimination ? (
          <EliminationSealing group={group} league={elimination} viewerId={viewerId} member={member} />
        ) : league.game && count ? (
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
      {league.organizer && ready && !elimination ? (
        <div className="mt-6">
          <RoundPicture group={group} league={league} viewerId={viewerId} now={0} />
        </div>
      ) : null}
      <ConfirmDialog
        open={confirming === 'publish'}
        // A list taken back, or a player joining with some still to seal, can end that while this is open.
        disabled={!ready}
        title={elimination ? 'Publish round 1?' : 'Publish the fixtures?'}
        description={
          elimination
            ? `${countLabel(count, 'player')} with ${countLabel(elimination.elimination.listsEach, 'list')} each. Every list is revealed, round 1 is paired and nobody else can join.`
            : `${countLabel(count, 'player')}, ${countLabel(rounds, 'round')}. ${league.game ? 'Every sealed list is revealed. ' : ''}Nobody else can join, and the fixtures can’t be drawn again.`
        }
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
        title="Discard this game?"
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

function PublishedLeague({ group, league, viewerId, member, status }: LeagueProps) {
  const refresh = useGroupRefresh(group.token)
  const now = useNow(league.deadlines)
  const [confirming, setConfirming] = useState<'withdraw' | 'end' | null>(null)
  const [deadlineRound, setDeadlineRound] = useState<number | null>(null)
  const [clocking, setClocking] = useState(false)
  const [reordering, setReordering] = useState(false)
  const rounds = leagueRounds(league)
  const elimination = isElimination(league) ? league : null
  const done = { onSettled: refresh, onSuccess: () => setConfirming(null) }
  const withdraw = useMutation({ mutationFn: () => leaveGroupLeague({ data: { token: group.token } }), ...done })
  const end = useMutation({ mutationFn: () => deleteGroupLeague({ data: { token: group.token } }), ...done })
  const results = useExportResults({
    event: group.name,
    rows: league.table,
    entries: league.players,
    label: resultsName,
  })
  const playing = league.players.some((player) => player.userId === viewerId && !player.withdrawn)
  const games = league.fixtures.filter((fixture) => fixture.bId !== null && fixture.status !== 'void')
  const overdue = games.filter((fixture) => leagueFixtureOverdue(fixture.status, league.deadlines[fixture.round - 1] ?? null, now)).length
  const menu =
    league.organizer || playing ? (
      <LeagueMenu>
        {league.organizer && !league.complete ? (
          <>
            <ClockItem minutes={league.clockLimitMinutes} onClick={() => setClocking(true)} />
            {elimination ? null : (
              <DropdownMenuItem opens onClick={() => setReordering(true)}>
                <ArrowUpDown /> Reorder rounds
              </DropdownMenuItem>
            )}
            {(elimination ? rounds.slice(-1) : rounds).map((round) => (
              <DropdownMenuItem key={round} opens onClick={() => setDeadlineRound(round)}>
                <CalendarClock /> {league.deadlines[round - 1] == null ? `Set round ${round} deadline` : `Change round ${round} deadline`}
              </DropdownMenuItem>
            ))}
          </>
        ) : null}
        {elimination ? null : (
          <DropdownMenuItem onClick={() => void results.exportFile()}>
            <Download /> {results.native ? 'Copy results' : 'Export results'}
          </DropdownMenuItem>
        )}
        {playing ? (
          <DropdownMenuItem opens variant="destructive" onClick={() => (withdraw.reset(), setConfirming('withdraw'))}>
            <LogOut /> Withdraw
          </DropdownMenuItem>
        ) : null}
        {league.organizer ? (
          <DropdownMenuItem opens variant="destructive" onClick={() => (end.reset(), setConfirming('end'))}>
            <Trash2 /> End game
          </DropdownMenuItem>
        ) : null}
      </LeagueMenu>
    ) : member ? (
      <LeagueMenu />
    ) : null
  return (
    <section data-group-league className="space-y-4">
      <SectionHeading
        title={gameName(league)}
        detail={reordering ? <span className={`${OUTLINE_TAG} border-edge text-dim`}>Reordering</span> : status}
        action={reordering ? <></> : (menu ?? <></>)}
        className="mb-0 flex-nowrap"
      />
      {results.problem ? <Problem>{results.problem}</Problem> : null}
      {results.copied ? <output className="block text-sm text-dim">Copied the results.</output> : null}
      {league.complete ? <LeagueComplete group={group} league={league} /> : null}
      {elimination ? <EliminationNow group={group} league={elimination} viewerId={viewerId} /> : null}
      <div data-onboarding="league-fixtures">
        {reordering ? (
          <ReorderRounds group={group} league={league} onClose={() => setReordering(false)} />
        ) : (
          <RoundPicture group={group} league={league} viewerId={viewerId} now={now} />
        )}
        {league.complete ? null : (
          <p className="mt-2 text-xs text-dim">
            {elimination ? 'A list that loses is out.' : 'Rounds play in any order.'}
            {overdue ? <span className="text-discarded"> {overdue} overdue.</span> : null}
            {league.clockLimitMinutes ? (
              <span data-league-clock>{` Chess clock: ${clockLimitLabel(league.clockLimitMinutes)}.`}</span>
            ) : null}
          </p>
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
      {elimination ? (
        <EliminationTable group={group} league={elimination} title="Lists left" viewerId={viewerId} running={!league.complete} />
      ) : league.game ? (
        <LeagueLists group={group} players={league.players} game={league.game} viewerId={viewerId} running={!league.complete} />
      ) : null}
      <ConfirmDialog
        open={confirming === 'withdraw'}
        title="Withdraw from this game?"
        description={`${elimination ? 'You’re out, with every list you have left.' : 'Your games still to play become void.'} Results you’ve already played stay on the table.`}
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
        title="End this game?"
        description={
          elimination && !league.complete
            ? 'It ends as it stands, and whoever has the most lists left wins. Its table and battles stay in your history together.'
            : 'No more of its fixtures can be played. Its table and battles stay in your history together.'
        }
        cancel="Keep playing"
        confirm="End game"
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

/** Playing again opens a draft with the same players, so nobody has to join again. */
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
          {league.elimination ? 'Nobody else has a list left, so this is final.' : 'Every game is played, so these points are final.'}
          {league.organizer ? ' Play again to start over with the same players.' : null}
        </p>
      </div>
      {league.organizer ? (
        <Button className="pointer-coarse:h-11" onClick={() => (next.reset(), setConfirming(true))}>
          <Repeat /> Play again
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title="Play again?"
        description={
          league.game
            ? `This game ends and its final table stays in your history together. The next opens as a draft that seals ${league.elimination ? `${league.elimination.listsEach} lists each` : 'lists'} to the same points and house rules${league.clockLimitMinutes ? ', with the same chess clock' : ''}. Everyone seals ${league.elimination ? 'new lists' : 'a new list'} to join, and you publish it once they have.`
            : `This game ends and its final table stays in your history together. The next opens as a draft with ${staying.length ? formatList(staying.map((player) => player.name)) : 'nobody'} already in${league.clockLimitMinutes ? ' and the same chess clock' : ''}. Anyone else in the group can join before you publish it.`
        }
        cancel="Not yet"
        confirm="Play again"
        pendingLabel="Starting…"
        pending={next.isPending}
        error={next.error}
        onClose={() => setConfirming(false)}
        onConfirm={() => next.mutate()}
      />
    </div>
  )
}

/** A round with a game started or scored stays put, and no round moves past it, so nothing already played changes round. */
function ReorderRounds({ group, league, onClose }: { group: Group; league: League; onClose: () => void }) {
  const refresh = useGroupRefresh(group.token)
  const rounds = leagueRounds(league)
  const [order, setOrder] = useState(rounds)
  // Kept from when the edit opened, so the server refuses a save that another organizer's reorder has overtaken.
  const [seen] = useState(() => rounds.map((round) => league.fixtures.find((fixture) => fixture.round === round)?.key ?? ''))
  const save = useMutation({
    mutationFn: () => reorderGroupLeagueRounds({ data: { token: group.token, order, seen } }),
    onSettled: refresh,
    onSuccess: onClose,
  })
  const moment = useMoment()
  const playerName = playerNameIn(league)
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
      title="Chess clock"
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
