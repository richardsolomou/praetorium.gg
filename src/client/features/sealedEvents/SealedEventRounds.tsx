import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Dices, Download, Lock, RotateCcw, Shuffle, Swords } from 'lucide-react'
import { posthog } from 'posthog-js'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { IconAction } from './SealedEventEntrants'
import { swissRound, type SealedEventEntryView } from '../../../core/sealedEvent'
import { sealedEventRoundsCsv } from '../../../core/sealedEventResultsCsv'
import { rematches, type SwissMatch, type SwissTable } from '../../../core/swiss'
import { squadMeetingChoosing, squadTables } from '../../../core/squad'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Problem } from '../../components/Problem'
import { ScoreFigure } from '../../components/ScoreFigure'
import { pairSealedEventRound, reopenSwissTable, sealedEventResults, setTableBattlefield } from '../../functions'
import { useStartBattle } from '../battles/useStartBattle'
import type { Battle } from '../battles/battle'
import { SectionHeading } from '../../components/SectionHeading'
import { safeFileName } from '../../downloadFile'
import { countLabel } from '../../text'
import { CopyRefusal, useExportText } from '../../useCopyText'
import { eventName, useSealedEventRefresh, type SealedEvent } from './sealedEvent'
import { TableBattlefield } from './TableBattlefield'
import { ReportTableResult } from './ReportTableResult'
import { RoundClock, SwapSeats } from './RoundTools'
import { CheckIn, TiebreakChoice } from './CheckIn'
import { nameColour } from '../../playerName'
import { entrantLabels } from '../../playerLabels'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { SquadMeeting } from './SealedEventSquads'

type Pairing = SealedEvent['pairings'][number]
/** What the rounds read of a table's battle, which the sample tournament supplies without a real one. */
type TableBattle = Pick<Battle, 'token' | 'status' | 'scores' | 'playerIds'>

/** Whether a table is settled without a battle: one of its players dropped before it finished. */
export function forfeited(pairing: Pick<Pairing, 'aId' | 'bId'>, entries: readonly { userId: string; dropped: boolean }[]) {
  return entries.some((entry) => entry.dropped && (entry.userId === pairing.aId || entry.userId === pairing.bId))
}

/**
 * The rounds still to pair and whether the latest has every table finished, from the battles the page has loaded. At a
 * team tournament a round is its teams' meetings, and a meeting still choosing its pairings holds the round open too.
 */
export function swissProgress(
  sealedEvent: Pick<SealedEvent, 'pairings' | 'rounds' | 'entries' | 'teams' | 'squadMatches'>,
  battles: readonly TableBattle[],
) {
  const { teams } = sealedEvent
  const round = swissRound(sealedEvent)
  const current = sealedEvent.pairings.filter((pairing) => pairing.round === round)
  const finished = new Set(battles.filter((battle) => battle.status === 'finished').map((battle) => battle.token))
  const open = current.filter(
    (pairing) =>
      pairing.bId !== null && !(pairing.battleToken && finished.has(pairing.battleToken)) && !forfeited(pairing, sealedEvent.entries),
  )
  const choosing = teams ? sealedEvent.squadMatches.filter((match) => match.round === round && squadMeetingChoosing(match, teams.size)) : []
  return { round, rounds: sealedEvent.rounds ?? 0, current, open, choosing, complete: open.length === 0 && choosing.length === 0 }
}

/**
 * Swiss rounds, latest first: who sits at which table, how each battle stands, and the organizer's button to pair the
 * next round once every table has finished.
 */
export function SealedEventRounds({
  sealedEvent,
  token,
  battles,
  viewerId,
  isOrganizer,
  entries,
  label,
  onPlay,
  playing,
  results,
  sample = false,
}: {
  sealedEvent: SealedEvent
  token: string
  battles: readonly TableBattle[]
  /**
   * The results read: each team meeting's result so far, every table, and whether that read was partial, which the rounds
   * export needs together. Absent while loading.
   */
  results?: { meetings: readonly SwissMatch[]; tables: readonly SwissTable[] | null; partial: boolean } | null
  viewerId: string | null
  isOrganizer: boolean
  entries: readonly SealedEventEntryView[]
  label: (entry: SealedEventEntryView) => string
  onPlay: (opponentId: string) => void
  playing: boolean
  /** The sample tournament's made-up battles, which have no page to open. */
  sample?: boolean
}) {
  const refresh = useSealedEventRefresh(token)
  const pair = useMutation({
    mutationFn: () => pairSealedEventRound({ data: { token, eventToken: sealedEvent.eventToken } }),
    onSettled: refresh,
  })
  const { defaultMissionPackId } = useStartBattle()
  const progress = swissProgress(sealedEvent, battles)
  const unset = progress.current.filter(
    (pairing) =>
      pairing.bId !== null &&
      !pairing.battleToken &&
      !forfeited(pairing, entries) &&
      !sealedEvent.battlefields.some(({ round, table }) => round === pairing.round && table === pairing.table),
  )
  // A table whose armies name no layouts stays for its players to choose, so one refusal doesn't stop the rest.
  const rollAll = useMutation({
    mutationFn: async () => {
      const missionPackId = await defaultMissionPackId()
      await Promise.allSettled(
        unset.map(({ round, table }) =>
          setTableBattlefield({ data: { token, eventToken: sealedEvent.eventToken, round, table, missionPackId, battlefield: 'roll' } }),
        ),
      )
    },
    onSettled: refresh,
  })
  const byToken = new Map(battles.map((battle) => [battle.token, battle]))
  const name = (userId: string) => {
    const entry = entries.find((candidate) => candidate.userId === userId)
    return (
      <>
        {entry ? <span style={nameColour({ id: entry.userId, colour: entry.colour })}>{label(entry)}</span> : 'A player'}
        {entry?.dropped ? <span className={`${OUTLINE_TAG} ml-1.5 align-middle border-edge text-dim`}>Dropped</span> : null}
      </>
    )
  }
  const rematch = rematches(sealedEvent.pairings)
  const seatLabel = (userId: string) => {
    const entry = entries.find((candidate) => candidate.userId === userId)
    return { value: userId, label: entry ? label(entry) : 'A player' }
  }
  const swappable = progress.current
    .filter((pairing) => !pairing.battleToken)
    .flatMap((pairing) => (pairing.bId ? [pairing.aId, pairing.bId] : [pairing.aId]))
    .map(seatLabel)
  const { teams } = sealedEvent
  const rounds = [...new Set((teams ? sealedEvent.squadMatches : sealedEvent.pairings).map((pairing) => pairing.round))].toSorted(
    (a, b) => b - a,
  )
  const viewerSquadId = sealedEvent.entries.find((entry) => entry.userId === viewerId)?.squadId ?? null
  const tableRow = (pairing: Pairing, round: number) => (
    <TableRow
      key={pairing.key}
      pairing={pairing}
      rematch={rematch.has(pairing)}
      battle={pairing.battleToken ? byToken.get(pairing.battleToken) : undefined}
      name={name}
      forfeit={!pairing.battleToken && forfeited(pairing, entries)}
      viewerId={viewerId}
      current={round === progress.round}
      onPlay={onPlay}
      playing={playing}
      sample={sample}
      reopen={isOrganizer ? { token, eventToken: sealedEvent.eventToken } : undefined}
      battlefield={sample ? undefined : { sealedEvent, token, organizes: isOrganizer }}
    />
  )
  const next = progress.round + 1
  const canPair = isOrganizer && next <= progress.rounds && progress.complete
  const roundAction = canPair ? (
    <Button size="sm" disabled={pair.isPending} onClick={() => pair.mutate()}>
      <Shuffle /> {pair.isPending ? 'Pairing…' : `Pair round ${next}`}
    </Button>
  ) : isOrganizer && unset.length ? (
    <Button size="sm" variant="outline" disabled={rollAll.isPending} onClick={() => rollAll.mutate()}>
      <Dices /> {rollAll.isPending ? 'Rolling…' : 'Roll battlefields'}
    </Button>
  ) : null
  const { exportText, native, copied, problem: exportProblem } = useExportText()
  const teamByes = teams ? sealedEvent.squadMatches.filter((match) => match.bId === null) : []
  // Offered only once results carrying every table have loaded; a server from before the export answers none.
  const exportable = !sample && results?.tables != null && results.tables.length + teamByes.length > 0
  /**
   * The file from one fresh read of the results, which carries its tables, who sits at them and the teams' byes together:
   * the page's results poll more slowly than its battles, so a table that just finished would otherwise go out as still in
   * progress, and a second read could straddle a withdrawal. Names are told apart within that read, not the page's.
   */
  const roundsCsv = async () => {
    const read = await sealedEventResults({ data: { token, eventToken: sealedEvent.eventToken } })
    if (!read?.tables || !read.entrants) throw new CopyRefusal('Round results are not available yet. Try again.')
    const labels = entrantLabels(read.entrants)
    const entrants = new Map(
      read.entrants.map((entrant) => [
        entrant.userId,
        { name: labels.get(entrant.userId) ?? entrant.name, dropped: entrant.dropped, team: entrant.team },
      ]),
    )
    const byes = read.teamByes ?? undefined
    posthog.capture('sealed_event_rounds_exported', {
      teams: byes !== undefined,
      partial: read.partial,
      rounds: new Set([...read.tables, ...(byes ?? [])].map((table) => table.round)).size,
      tables: read.tables.length + (byes?.length ?? 0),
    })
    return sealedEventRoundsCsv({
      event: eventName(sealedEvent),
      capturedAt: new Date(),
      partial: read.partial,
      tables: read.tables,
      entrants,
      teamByes: byes,
    })
  }
  // The export starts during the tap, so the app's copy keeps the tap's permission; the mutation only tracks it.
  const exported = useMutation({ mutationFn: (started: Promise<void>) => started })
  const exportRounds = () =>
    exported.mutate(
      exportText(roundsCsv(), {
        name: `${safeFileName(eventName(sealedEvent), 'tournament')}-rounds.csv`,
        type: 'text/csv;charset=utf-8',
        operation: 'sealed_event_rounds_export_copy',
      }),
    )
  const exportAction = exportable ? (
    <Button variant="outline" size="sm" disabled={exported.isPending} onClick={exportRounds}>
      <Download /> {native ? (copied ? 'Copied rounds' : 'Copy rounds') : 'Export rounds'}
    </Button>
  ) : null
  return (
    <section data-sealed-event-rounds>
      <SectionHeading
        title={progress.round ? `Round ${progress.round} of ${progress.rounds}` : `${progress.rounds} Swiss rounds`}
        action={
          roundAction && exportAction ? (
            <div className="flex flex-wrap items-center gap-2">
              {exportAction}
              {roundAction}
            </div>
          ) : (
            (roundAction ?? exportAction)
          )
        }
      />
      {pair.error ? <Problem error={pair.error} className="mb-2" /> : null}
      {exported.error ? <Problem error={exported.error} className="mb-2" /> : null}
      {exportProblem ? <Problem className="mb-2">{exportProblem}</Problem> : null}
      {isOrganizer && !canPair && unset.length ? (
        <p data-battlefields-unset className="mb-2 text-sm text-dim">
          Set this round’s battlefields so players can prepare. {countLabel(unset.length, 'table')} still to set.
        </p>
      ) : null}
      {!progress.round && !sample ? (
        <>
          <CheckIn
            token={token}
            eventToken={sealedEvent.eventToken}
            entries={entries}
            viewerId={viewerId}
            organizes={isOrganizer}
            label={label}
          />
          {isOrganizer ? (
            <TiebreakChoice token={token} eventToken={sealedEvent.eventToken} scheduleFirst={sealedEvent.scheduleFirst} />
          ) : null}
        </>
      ) : null}
      {progress.round && !progress.complete && !sample ? (
        <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
          <RoundClock token={token} eventToken={sealedEvent.eventToken} endsAt={sealedEvent.roundEndsAt} organizes={isOrganizer} />
          {isOrganizer && !teams && swappable.length >= 2 ? (
            <SwapSeats token={token} eventToken={sealedEvent.eventToken} players={swappable} />
          ) : null}
        </div>
      ) : null}
      {progress.rounds ? (
        <ol aria-hidden className="mb-4 flex gap-1.5">
          {Array.from({ length: progress.rounds }, (_, index) => {
            const round = index + 1
            const line =
              round < progress.round || (round === progress.round && progress.complete) ? 'done' : round === progress.round ? 'now' : 'todo'
            return (
              <li key={round} className="min-w-0 flex-1">
                <span data-line={line} className="line-segment" />
                <span
                  className={`mt-1.5 block text-2xs font-semibold ${line === 'now' ? 'text-parchment' : line === 'done' ? 'text-dim' : 'text-faint'}`}
                >
                  Round {round}
                </span>
              </li>
            )
          })}
        </ol>
      ) : null}
      {!rounds.length ? (
        <p className="text-sm text-dim">
          {teams
            ? `${isOrganizer ? 'Pair round 1 when everyone is ready.' : 'The organizer pairs each round.'} The first is drawn at random; after that, teams meet others on the same score. Each meeting’s two teams then choose who plays whom.`
            : isOrganizer
              ? 'Pair round 1 when everyone is ready. The first round is drawn at random; after that, players meet others on the same score.'
              : 'The organizer pairs each round. The first is drawn at random; after that, players meet others on the same score.'}
        </p>
      ) : (
        <div className="space-y-4">
          {!progress.complete ? (
            <p className="text-sm text-dim">
              {progress.choosing.length === 1
                ? 'One meeting is still choosing its pairings. '
                : progress.choosing.length
                  ? `${progress.choosing.length} meetings are still choosing their pairings. `
                  : null}
              {progress.open.length === 1
                ? 'One table is still playing.'
                : progress.open.length
                  ? `${progress.open.length} tables are still playing.`
                  : null}{' '}
              {isOrganizer && next <= progress.rounds ? `Round ${next} pairs once every table has finished.` : null}
            </p>
          ) : next > progress.rounds ? (
            <p className="text-sm text-dim">Every round is played. The results below are final.</p>
          ) : null}
          {rounds.length > 1 && next <= progress.rounds ? (
            <p className="text-sm text-dim">Results from earlier rounds are locked once the next round is paired.</p>
          ) : null}
          <div className="runner gap-5">
            {rounds.map((round) => {
              const live = round === progress.round && !progress.complete
              return (
                // On a phone an earlier round runs to the screen's edges; the live one stays a card.
                <div key={round} data-gate={live ? 'current' : undefined} className={live ? 'part' : 'phone-bleed'}>
                  {rounds.length > 1 ? (
                    <p className={`flex min-h-10 items-center gap-2 border-b border-edge ${live ? 'px-3' : 'bleed-px-2'}`}>
                      <span className="eyebrow">Round {round}</span>
                      {round < progress.round ? (
                        <span className="ml-auto flex items-center gap-1 text-2xs text-faint">
                          <Lock className="size-3" aria-hidden /> <span>Results locked</span>
                        </span>
                      ) : null}
                    </p>
                  ) : null}
                  {teams ? (
                    <ol className="divide-y divide-edge">
                      {sealedEvent.squadMatches
                        .filter((match) => match.round === round)
                        .map((match) => {
                          const { first, last } = squadTables(match.table, teams.size)
                          const tables = sealedEvent.pairings.filter(
                            (pairing) => pairing.round === round && pairing.table >= first && pairing.table <= last,
                          )
                          const result = results?.meetings.find((meeting) => meeting.round === round && meeting.a === match.aId)
                          return (
                            <SquadMeeting
                              key={match.table}
                              token={token}
                              sealedEvent={sealedEvent}
                              match={match}
                              viewerSquadId={viewerSquadId}
                              score={tables.length && result ? result.vp : null}
                              name={name}
                              label={(userId) => seatLabel(userId).label}
                            >
                              {tables.map((pairing) => tableRow(pairing, round))}
                            </SquadMeeting>
                          )
                        })}
                    </ol>
                  ) : (
                    <ol className={`divide-y divide-edge ${live ? '' : 'border-b border-edge'}`}>
                      {sealedEvent.pairings.filter((pairing) => pairing.round === round).map((pairing) => tableRow(pairing, round))}
                    </ol>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}

function TableRow({
  pairing,
  rematch,
  battle,
  name,
  forfeit,
  viewerId,
  current,
  onPlay,
  playing,
  sample,
  reopen,
  battlefield,
}: {
  pairing: Pairing
  rematch: boolean
  battle: TableBattle | undefined
  name: (userId: string) => ReactNode
  /** A player dropped before the table had a result, so it stands as a bye for the other. */
  forfeit: boolean
  viewerId: string | null
  current: boolean
  onPlay: (opponentId: string) => void
  playing: boolean
  sample: boolean
  /** The event an organizer reopens a finished result in, so its players can correct it. */
  reopen?: { token: string; eventToken: string }
  /** Absent in the sample tournament, which has no battlefields to read. */
  battlefield?: { sealedEvent: SealedEvent; token: string; organizes: boolean }
}) {
  const own = pairing.aId === viewerId || pairing.bId === viewerId
  const opponent = pairing.aId === viewerId ? pairing.bId : pairing.aId
  // An earlier round's table is unfinished only once reopened, and only the organizer may score it then.
  const reportable =
    battle?.status !== 'finished' && (current ? own || battlefield?.organizes : battlefield?.organizes && pairing.battleToken)
  return (
    <li
      data-table={pairing.table}
      className={`flex min-h-13 min-w-0 flex-wrap items-center gap-x-2 gap-y-2 bleed-px-2 py-2 sm:gap-x-3 sm:px-3 ${own ? 'bg-parchment/5' : ''}`}
    >
      <span className="part-tag">{pairing.table}</span>
      <span className="min-w-0 flex-[1_1_8rem] text-[0.9375rem] font-bold break-words">
        {name(pairing.aId)}
        {pairing.bId ? <span className="font-normal text-dim"> vs </span> : null}
        {pairing.bId ? name(pairing.bId) : null}
      </span>
      {rematch ? <span className={`${OUTLINE_TAG} border-edge text-dim`}>Rematch</span> : null}
      {!pairing.bId || forfeit ? (
        <span className={`${OUTLINE_TAG} border-edge text-dim`}>Bye</span>
      ) : pairing.battleToken && sample ? (
        <BattleState battle={battle} aId={pairing.aId} bId={pairing.bId} />
      ) : pairing.battleToken ? (
        <Link to="/battles/$token" params={{ token: pairing.battleToken }} className="shrink-0 hover:text-parchment">
          <BattleState battle={battle} aId={pairing.aId} bId={pairing.bId} />
        </Link>
      ) : own && current && opponent ? (
        <Button size="sm" disabled={playing} onClick={() => onPlay(opponent)}>
          <Swords /> Start battle
        </Button>
      ) : (
        <span className="shrink-0 text-sm text-faint">Not started</span>
      )}
      {battlefield && pairing.bId && !forfeit && reportable ? (
        <ReportTableResult
          token={battlefield.token}
          eventToken={battlefield.sealedEvent.eventToken}
          round={pairing.round}
          table={pairing.table}
          names={[name(pairing.aId), name(pairing.bId)]}
        />
      ) : null}
      {battlefield && pairing.bId && !forfeit ? (
        <TableBattlefield
          {...battlefield}
          round={pairing.round}
          table={pairing.table}
          canChange={battlefield.organizes && (!pairing.battleToken || battle?.status === 'setup')}
          label={`Table ${pairing.table} battlefield`}
        />
      ) : null}
      {reopen && pairing.battleToken && battle?.status === 'finished' ? (
        <ReopenTable {...reopen} battleToken={pairing.battleToken} table={pairing.table} />
      ) : null}
    </li>
  )
}

/** An organizer's way to reopen a table's finished battle, whether or not they played it, so its players can correct the result. */
function ReopenTable({ token, eventToken, battleToken, table }: { token: string; eventToken: string; battleToken: string; table: number }) {
  const refresh = useSealedEventRefresh(token)
  const [confirming, setConfirming] = useState(false)
  const reopen = useMutation({
    mutationFn: () => reopenSwissTable({ data: { token, eventToken, battleToken } }),
    onSuccess: async () => {
      setConfirming(false)
      await refresh()
    },
  })
  return (
    <>
      <IconAction
        tooltip="Reopen result"
        trigger={
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-dim pointer-coarse:size-11"
            aria-label={`Reopen table ${table}`}
            disabled={reopen.isPending}
            onClick={() => {
              reopen.reset()
              setConfirming(true)
            }}
          />
        }
      >
        <RotateCcw aria-hidden />
      </IconAction>
      <ConfirmDialog
        open={confirming}
        title={`Reopen table ${table}?`}
        description="The battle continues from its last turn, so its players can correct the score and finish it again. Until they do, the table has no result in the standings. No round is paired again."
        cancel="Keep result"
        confirm="Reopen result"
        pendingLabel="Reopening…"
        pending={reopen.isPending}
        error={reopen.error}
        onClose={() => {
          reopen.reset()
          setConfirming(false)
        }}
        onConfirm={() => reopen.mutate()}
      />
    </>
  )
}

/** A finished table's score as a figure, the losing side faded; otherwise how far its battle has got. */
function BattleState({ battle, aId, bId }: { battle: TableBattle | undefined; aId: string; bId: string }) {
  if (battle?.status !== 'finished')
    return <span className="shrink-0 text-sm font-semibold text-bone">{battle?.status === 'playing' ? 'Playing' : 'Setting up'}</span>
  return <ScoreFigure a={score(battle, aId)} b={score(battle, bId)} />
}

/** The victory points a player's side finished on, read in the table's order rather than the battle's seats. */
const score = (battle: TableBattle, userId: string) => battle.scores[battle.playerIds.indexOf(userId)] ?? 0
