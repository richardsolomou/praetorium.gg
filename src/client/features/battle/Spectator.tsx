import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { posthog } from 'posthog-js'
import type { Command } from '../../../core/battle'
import { battleSizeText } from '../../../core/battleFormat'
import type { BattleClock } from '../../../core/battleClock'
import type { ReportEntry } from '../../../core/battleReport'
import type { ReplayPoint } from '../../../core/battleReplay'
import { expandReplayFrames } from '../../../core/replayFrames'
import type { BattleView } from '../../../core/battleView'
import { requestNativeHaptic } from '../../nativeBridge'
import { replayBattleBatch } from '../../functions'
import { deploymentFor } from '../../battleSummary'
import { replayPreloadBatches } from '../../replayPrefetch'
import { missionCardsByKey } from './missionDeck'
import { battleGroupsQuery, battleReplayKey, deploymentsQuery, gameReferencesQuery, replayAtQuery } from '../../queries'
import { formatName, sides, takesPart, type Side, type SideMission } from '../../sides'
import { ArmyIdentity } from './ArmyIdentity'
import { PlayerName } from './PlayerName'
import { PlayerRatingChange } from './PlayerRatingChange'
import { reportPlayers } from './Report'
import { BattleEvents } from './BattleEvents'
import type { BattleCombatSelection } from '../simulator/BattleCombatDialog'
import { BattleCombatDialog } from '../simulator/lazyBattleSimulator'
import { useCombatSelection } from '../simulator/useCombatSelection'
import { ArmyRoster } from './ArmyRoster'
import { ArmyChoiceUses } from './ArmyChoiceUses'
import { PrimaryMission, type ReferenceCard, SecondaryMissions } from './MissionCards'
import { Scoreboard } from './Scoreboard'
import { SideTabs } from './SideTabs'
import { type Focus, useSwipe, VIEWS } from './useTrackerFocus'
import { RoundSummary, useRoundSummary } from './RoundSummary'
import { tint } from './battleTints'
import { Fact } from '../../components/Fact'
import { BattlefieldFact } from './BattlefieldFact'
import { ManualScore } from './ManualScore'
import { OffLeaderboardNote } from './OffLeaderboardNote'
import { MANUAL_TRACKING_LIMITS } from './manualTracking'
import { SpectatorInvite } from './SpectatorInvite'
import { chunks } from '../../../core/collections'
import { useWatchBattle } from './useWatchBattle'
import { usePatrolPack } from './setup/patrol'

type Props = {
  view: BattleView
  clock: BattleClock
  missions: { side: number; mission: SideMission | null }[]
  report?: readonly ReportEntry[]
  timeline?: readonly ReplayPoint[]
  /** Shown under the scoreboard of a finished game, for what the seated player can do next. */
  lead?: ReactNode
}

const ignoreCommand = (_command: Command) => {}

export function useSpectated(view: BattleView, table: Side[]) {
  const captured = useRef(false)
  const watching = !takesPart(view)
  useEffect(() => {
    if (captured.current || !watching) return
    captured.current = true
    posthog.capture('battle_spectated', {
      status: view.status,
      format: formatName(table),
      player_count: view.players.length,
      sealedEvent: Boolean(view.sealedEventToken),
    })
  }, [table, watching, view.sealedEventToken, view.players, view.status])
}
const emptyTimeline: readonly ReplayPoint[] = []
const noReference = () => undefined
const noPrompts: never[] = []

export function Spectator({
  view: currentView,
  clock: currentClock,
  missions: currentMissions,
  report: currentReport,
  timeline = emptyTimeline,
  lead,
}: Props) {
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null)
  const replayUsed = useRef(false)
  const seq = selectedSeq ?? timeline.at(-1)?.seq ?? currentView.seq
  const selectedIndex = Math.max(
    0,
    timeline.findIndex((point) => point.seq === seq),
  )
  const queryClient = useQueryClient()
  const replay = useQuery(replayAtQuery(currentView.token, seq, seq < currentView.seq))
  useEffect(() => () => queryClient.removeQueries({ queryKey: battleReplayKey(currentView.token) }), [currentView.token, queryClient])
  useEffect(() => {
    let active = true
    void (async () => {
      for (const batch of replayPreloadBatches(timeline, currentView.seq)) {
        if (!active) return
        const missing = batch.filter(
          (nextSeq) => queryClient.getQueryData(replayAtQuery(currentView.token, nextSeq, true).queryKey) === undefined,
        )
        if (!missing.length) continue
        try {
          const result = await replayBattleBatch({ data: { token: currentView.token, seqs: missing } })
          if (!active || result.kind === 'unavailable') return
          const frames = expandReplayFrames(result.first, result.deltas)
          if (frames.length !== missing.length) return
          for (const [index, frame] of frames.entries()) {
            queryClient.setQueryData(replayAtQuery(currentView.token, missing[index]!, true).queryKey, frame)
          }
        } catch {
          return
        }
      }
    })()
    return () => {
      active = false
    }
  }, [currentView.seq, currentView.token, queryClient, timeline])
  const frame = seq < currentView.seq && replay.data?.kind === 'replay' ? replay.data : null
  const view = frame?.view ?? currentView
  const clock = frame?.clock ?? currentClock
  const missions = frame?.missions ?? currentMissions
  const report = frame?.report ?? currentReport
  const { combatSelection, simulate, keepSimulation, closeSimulator } = useCombatSelection()
  const table = useMemo(() => sides(view, missions), [missions, view])
  const { data: deployments } = useQuery(deploymentsQuery())
  const { data: references } = useQuery(gameReferencesQuery())
  const deployment = deploymentFor(view.deploymentId, deployments)
  const missionPack = references?.packs.find((entry) => entry.id === view.settings.missionPackId)
  const patrol = usePatrolPack(view.settings)
  const cardsByKey = useMemo(() => missionCardsByKey(references), [references])
  const referenceFor = (key: string) => cardsByKey.get(key)
  useWatchBattle(currentView, currentClock, currentMissions, noReference, noPrompts)
  useSpectated(view, table)
  // Follows the live battle, never a replayed moment, so scrubbing back through a game shows no summaries.
  const roundSummary = useRoundSummary(currentView)
  const liveTable = useMemo(() => sides(currentView, currentMissions), [currentMissions, currentView])
  // The panel a narrow screen shows: a finished battle opens on what comes after it, a live one on the armies as its players see it.
  const [focus, setFocus] = useState<Focus>(currentView.status === 'finished' ? 'battle' : 'yours')
  const home = table.find((side) => side.isViewer) ?? table[0]
  const theirs = table.find((side) => side !== home)
  const swipe = useSwipe((step) => {
    const views = theirs ? VIEWS : VIEWS.slice(0, 2)
    const next = views[views.indexOf(focus) + step]
    if (next) setFocus(next)
  })
  const onBattle = focus === 'battle' ? '' : 'max-lg:hidden'

  return (
    <>
      {/* Its phone gutter is named, so the sides' rules can run out over it to the screen's edges. */}
      <main className="w-full space-y-2 px-3 pb-28 [--gutter:--spacing(3)]">
        {combatSelection ? (
          <BattleCombatDialog view={view} selection={combatSelection} onKeep={keepSimulation} onClose={closeSimulator} />
        ) : null}
        <RoundSummary mark={roundSummary.mark} view={currentView} sides={liveTable} onClose={roundSummary.close} />
        <div data-battle-sticky-header className="sticky top-(--app-header) z-20 space-y-2 bg-void/95 pb-2 backdrop-blur lg:contents">
          <Scoreboard view={view} clock={clock} sides={table} />
          <SideTabs focus={focus} onFocus={setFocus} home={home} theirs={theirs} oneSided={!theirs} />
        </div>
        {currentView.status === 'finished' ? (
          <SpectatorInvite
            view={currentView}
            className={cn('phone-bleed max-w-7xl border-y border-edge bleed-px-0 py-3 max-sm:border-t-0 sm:mx-auto', onBattle)}
          />
        ) : null}
        {currentView.status === 'finished' && lead ? <div className={cn('mx-auto w-full max-w-7xl', onBattle)}>{lead}</div> : null}

        <div
          {...swipe}
          className="mx-auto grid max-w-7xl items-start gap-x-6 gap-y-8 pt-3 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,22rem)_minmax(0,1fr)]"
        >
          {table.map((side) => (
            <SpectatorSide
              key={side.index}
              view={view}
              side={side}
              onSimulate={simulate}
              referenceFor={referenceFor}
              className={cn(
                side.index === 0 ? 'lg:col-start-1' : 'lg:col-start-3 lg:row-start-1',
                focus !== (side === home ? 'yours' : 'theirs') && 'max-lg:hidden',
              )}
            />
          ))}

          <section className={cn('min-w-0 space-y-5 lg:col-start-2 lg:row-start-1 lg:border-x lg:border-edge lg:px-5', onBattle)}>
            {view.sealedEventToken || view.groupId ? (
              <div className="flex min-w-0 items-center gap-3 text-xs">
                {view.sealedEventToken ? (
                  <Link
                    to="/tournaments/$token"
                    params={{ token: view.sealedEventToken }}
                    search={view.eventToken ? { event: view.eventToken } : {}}
                    className="inline-flex shrink-0 items-center gap-1 text-info hover:text-bone"
                  >
                    <ArrowLeft className="size-3.5" /> Event
                  </Link>
                ) : null}
                {view.groupId ? <GroupLink token={view.token} /> : null}
              </div>
            ) : null}
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              {view.settings.manual ? (
                <Fact label="Mission pack" value={missionPack?.name ?? 'None'} />
              ) : (
                <>
                  <Fact label="Mission pack" value={missionPack?.name ?? patrol?.name ?? 'Not chosen'} />
                  <BattlefieldFact view={view} deployment={deployment} />
                  <Fact label="Attacker" value={view.players.find((player) => player.id === view.attackerId)?.name ?? 'Not chosen'} />
                </>
              )}
              <Fact label="Battle size" value={battleSizeText(view) ?? 'Not set'} />
              {view.referee ? <Fact label="Referee" value={view.referee.name} /> : null}
            </dl>
            {view.settings.manual ? (
              <p className="text-xs text-dim">
                {view.status === 'finished'
                  ? 'Scored by hand, without mission cards.'
                  : view.settings.missionsLater && missionPack
                    ? 'Scored by hand until both armies are in and the mission cards are dealt.'
                    : MANUAL_TRACKING_LIMITS}
              </p>
            ) : null}
            <OffLeaderboardNote view={currentView} />
            {currentView.status === 'finished' ? null : (
              <SpectatorInvite view={currentView} className="phone-bleed border-t border-edge bleed-px-0 pt-3" />
            )}
            <div className="phone-bleed border-t border-edge bleed-px-0 pt-4">
              <BattleEvents token={view.token} players={reportPlayers(view.players)} sides={table} entries={report} clock={clock} />
            </div>
          </section>
        </div>
      </main>
      {/* The latest event is not pinned, so a live battle keeps following new events until someone scrubs back. */}
      <ReplayTimeline
        points={timeline}
        index={selectedIndex}
        onSelect={(next) => {
          const historical = next !== timeline.at(-1)?.seq
          if (historical && !replayUsed.current) {
            replayUsed.current = true
            posthog.capture('battle_replay_used', { status: currentView.status })
          }
          setSelectedSeq(historical ? next : null)
        }}
        loading={replay.isFetching}
        error={replay.isError || replay.data?.kind === 'unavailable'}
      />
    </>
  )
}

function ReplayTimeline({
  points,
  index,
  onSelect,
  loading,
  error,
}: {
  points: readonly ReplayPoint[]
  index: number
  onSelect: (seq: number) => void
  loading: boolean
  error: boolean
}) {
  if (!points.length) return null
  const selected = points[index]!
  const roundStarts = [...new Set(points.map((point) => point.round).filter((round) => round > 0))].map((round) => ({
    round,
    position: points.findIndex((point) => point.round === round),
  }))
  const roundName = selected.round > 0 ? `Round ${selected.round}` : 'Setup'
  const bucketSize = Math.max(1, Math.ceil(points.length / 100))
  const choose = (next: number) => onSelect(points[next]!.seq)
  const chooseAt = (clientX: number, input: HTMLInputElement) => {
    const bounds = input.getBoundingClientRect()
    const at = Math.round(((clientX - bounds.left) / bounds.width) * (points.length - 1))
    const next = Math.max(0, Math.min(points.length - 1, at))
    // By the bar, as a long battle has an event under every pixel.
    if (Math.floor(next / bucketSize) !== Math.floor(index / bucketSize)) requestNativeHaptic('selection')
    choose(next)
  }
  const bars = chunks(points, bucketSize)
  return (
    <nav
      data-replay-timeline
      aria-label="Battle replay timeline"
      className="fixed right-0 bottom-0 left-(--app-chrome-left) z-40 border-t border-edge bg-panel/95 px-3 py-1.5 shadow-xl backdrop-blur"
    >
      <div className="mx-auto max-w-3xl space-y-1">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <p className="shrink-0 text-xs font-medium text-dim">Battle timeline</p>
            {loading ? <span className="truncate text-3xs text-dim">Loading…</span> : null}
            {error ? <span className="truncate text-3xs text-destructive">Could not load</span> : null}
          </div>
          <p className="text-xs font-semibold text-parchment">{roundName}</p>
          <p className="readout justify-self-end text-xs text-dim">
            {index + 1}/{points.length}
          </p>
        </div>
        <div className="relative h-8">
          <div aria-hidden className="absolute inset-x-0 bottom-0 flex h-5 items-end gap-px border-b border-edge">
            {bars.map((bar, bucket) => {
              const active = bar.some((point) => point.activity === 'action')
              const reached = bucket * bucketSize <= index
              return (
                <span
                  key={bar[0]!.seq}
                  className={`min-w-0 flex-1 ${reached ? 'bg-parchment' : 'bg-faint'}`}
                  style={{ height: active ? '85%' : '35%' }}
                />
              )
            })}
          </div>
          {roundStarts.map(({ round, position }) => (
            <span
              key={round}
              aria-hidden
              data-round-start={round}
              className="pointer-events-none absolute bottom-0 h-6 w-px bg-dim"
              style={{ left: `${(Math.floor(position / bucketSize) / bars.length) * 100}%` }}
            />
          ))}
          <div
            aria-hidden
            className="pointer-events-none absolute bottom-0 h-7 w-1.5 -translate-x-1/2 border-x-2 border-parchment"
            style={{ left: `${(index / Math.max(1, points.length - 1)) * 100}%` }}
          />
          <input
            type="range"
            min={0}
            max={points.length - 1}
            step={1}
            value={index}
            onChange={(event) => choose(Number(event.target.value))}
            onPointerDown={(event) => {
              event.preventDefault()
              event.currentTarget.focus()
              event.currentTarget.setPointerCapture(event.pointerId)
              chooseAt(event.clientX, event.currentTarget)
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) chooseAt(event.clientX, event.currentTarget)
            }}
            aria-label="Replay event"
            aria-valuetext={`${roundName}, event ${index + 1} of ${points.length}: ${selected.text}`}
            className="absolute inset-x-0 -top-1.5 z-10 h-11 w-full cursor-ew-resize touch-none opacity-0"
          />
        </div>
      </div>
    </nav>
  )
}

function SpectatorSide({
  view,
  side,
  referenceFor,
  onSimulate,
  className,
}: {
  view: BattleView
  side: Side
  referenceFor: (key: string) => ReferenceCard | undefined
  className: string
  onSimulate: (selection: BattleCombatSelection) => void
}) {
  const colours = tint(side.index)
  const guides = {
    primary: side.mission?.gameCap ?? view.guides.primary,
    secondary: side.mission?.secondaryGameCap ?? view.guides.secondary,
  }
  const cardProps = {
    view,
    choosing: view,
    side,
    pending: false,
    send: ignoreCommand,
    referenceFor,
    guides,
  }

  return (
    <section className={cn('phone-bleed min-w-0 space-y-5 border-t-2 bleed-px-0 pt-3', colours.edge, className)}>
      <div className="space-y-3">
        {side.armies.map((army) => (
          <div key={army.playerId} className="min-w-0">
            <h2 className={`flex min-w-0 items-baseline gap-2 text-xl leading-tight font-semibold ${colours.text}`}>
              <PlayerName army={army} />
              <PlayerRatingChange view={view} playerId={army.playerId} />
            </h2>
            <ArmyIdentity army={army} className="mt-0.5" />
            <ArmyRoster
              token={view.token}
              battle={view}
              onSimulate={onSimulate}
              army={army}
              finished={view.status === 'finished'}
              side={side}
              actionable={false}
              pending={false}
              send={ignoreCommand}
            />
          </div>
        ))}
      </div>
      {view.settings.manual ? (
        <ManualScore side={side} actionable={false} pending={false} send={ignoreCommand} />
      ) : (
        <>
          <dl className="phone-bleed grid grid-cols-2 divide-x divide-edge border-y border-edge">
            <div className="min-w-0 py-2.5 pr-3 max-sm:pl-(--phone-bleed)">
              <dt className="text-xs text-dim">Victory points</dt>
              <dd key={side.total} className="figure animate-figure mt-1 text-4xl leading-none">
                {side.total}
              </dd>
            </div>
            <div className="min-w-0 py-2.5 pl-3 max-sm:pr-(--phone-bleed)">
              <dt className="text-xs text-dim">Command points</dt>
              <dd key={side.cp} className={`figure animate-figure mt-1 text-4xl leading-none ${colours.score}`}>
                {side.cp}
              </dd>
            </div>
          </dl>
          <PrimaryMission {...cardProps} />
          <SecondaryMissions {...cardProps} />
        </>
      )}
      {side.stratagems.some((stratagem) => stratagem.uses > 0) ? (
        <div>
          <h3 className="text-base font-semibold text-bone">Stratagems used</h3>
          <ul className="phone-bleed mt-1.5 divide-y divide-edge border-y border-edge text-sm text-dim">
            {side.stratagems
              .filter((stratagem) => stratagem.uses > 0)
              .map((stratagem) => (
                <li key={stratagem.key} className="flex justify-between gap-2 bleed-px-0 py-1.5">
                  <span className="text-bone">{stratagem.name}</span>
                  <span className="readout">{stratagem.uses}×</span>
                </li>
              ))}
          </ul>
        </div>
      ) : null}
      {view.status === 'setup'
        ? null
        : side.armies.map((army) => (
            <ArmyChoiceUses
              key={army.playerId}
              army={army}
              token={view.token}
              battle={view}
              actionable={false}
              pending={false}
              send={ignoreCommand}
              named={side.armies.length > 1}
            />
          ))}
    </section>
  )
}

function GroupLink({ token }: { token: string }) {
  const { data } = useQuery(battleGroupsQuery(token))
  if (!data?.current) return null
  return (
    <Link
      to="/groups/$token"
      params={{ token: data.current.token }}
      className="inline-flex min-w-0 items-center gap-1 text-info hover:text-bone"
    >
      <ArrowLeft className="size-3.5 shrink-0" /> <span className="truncate">{data.current.name}</span>
    </Link>
  )
}
