import { type BattleState, emptyBattle, replay, standingBattle, type LoggedCommand, type Phase, type PlayerId } from './battle'
import { type AdvanceTimes, type BattleClock, walkClock } from './battleClock'
import { type ReportEntry, reportWriter } from './battleReport'
import { battleFoldArgs } from './offlineBattle'

export type ReplayPoint = { seq: number; round: number; phase: Phase; at: number; text: string; activity: 'phase' | 'action' }

/** Every saved command is a stop, including an action later undone and the undo itself. */
export function battleTimeline(
  playerIds: readonly PlayerId[],
  log: readonly LoggedCommand[],
  playerSides?: readonly number[],
  automatedPlayerIds: readonly PlayerId[] = [],
): Omit<ReplayPoint, 'text'>[] {
  const state = emptyBattle(playerIds, playerSides, automatedPlayerIds)
  const moments: Moments = new Map()
  for (const { entry } of replay(state, log)) moments.set(entry.seq, { round: state.round, phase: state.phase })
  return timelineOf(log, moments, state.phase)
}

/** The round and phase each standing command left the battle in, by its seq. */
type Moments = Map<number, { round: number; phase: Phase }>

/** `phase` is the one the battle now stands in, which a stop before any standing command takes. */
function timelineOf(log: readonly LoggedCommand[], moments: Moments, phase: Phase): Omit<ReplayPoint, 'text'>[] {
  let last = { round: 0, phase }
  return log.map((entry) => {
    last = moments.get(entry.seq) ?? last
    return {
      seq: entry.seq,
      round: last.round,
      phase: last.phase,
      at: entry.at,
      activity: entry.command.kind === 'advance' ? ('phase' as const) : ('action' as const),
    }
  })
}

/** A battle's report with the timeline that names each stop by its line, both from one fold of the log. */
export function reportWithTimeline(
  players: Parameters<typeof drawMoments>[0],
  log: readonly LoggedCommand[],
  elapsed: AdvanceTimes,
  references: Parameters<typeof reportWriter>[3],
): { report: ReportEntry[]; timeline: ReplayPoint[] } {
  const [playerIds, , sides, automated] = battleFoldArgs(players, log)
  const state = emptyBattle(playerIds, sides, automated)
  const { entries: report, write } = reportWriter(players, state, elapsed, references)
  const moments: Moments = new Map()
  for (const step of replay(state, log)) {
    write(step)
    moments.set(step.entry.seq, { round: state.round, phase: state.phase })
  }
  const labels = new Map(report.map((entry) => [entry.seq, entry.text]))
  const undos = new Set(log.flatMap((entry) => (entry.command.kind === 'undo' ? [entry.seq] : [])))
  const timeline = timelineOf(log, moments, state.phase).map((point) => ({
    ...point,
    text: labels.get(point.seq) ?? (undos.has(point.seq) ? 'Undoes the previous action' : 'Action later undone'),
  }))
  return { report, timeline }
}

export function battleLogThroughSeq(log: readonly LoggedCommand[], seq: number): LoggedCommand[] {
  return log.filter((entry) => entry.seq <= seq)
}

/** The battle as one logged command left it. */
type BattleMomentRead = { state: BattleState; clock: BattleClock; report: ReportEntry[] }

/**
 * What `draw` makes of the battle as each command of `seqs` left it, by seq, from one walk of the log. Each reads as a fold
 * of the log up to that command would, so an action undone only later still stands. The walk goes on from what `draw` is
 * handed, so a drawing keeps none of it. `previous` is the drawing of the moment before.
 */
export function drawMoments<T>(
  players: readonly { id: PlayerId; name: string; side: number; automated: boolean }[],
  log: readonly LoggedCommand[],
  seqs: readonly number[],
  references: Parameters<typeof reportWriter>[3],
  draw: (moment: BattleMomentRead, previous: T | undefined) => T,
): Map<number, T> {
  const asked = new Set(seqs)
  const drawn = new Map<number, T>()
  let report: ReturnType<typeof reportWriter>
  let previous: T | undefined
  walkClock([...battleFoldArgs(players, battleLogThroughSeq(log, Math.max(...seqs)))], undefined, {
    begin: (state, advances) => (report = reportWriter(players, state, advances, references)),
    step: (step) => report.write(step),
    passed: ({ seq }, state, clock) => {
      if (!asked.has(seq)) return
      previous = draw({ state: standingBattle(state), clock: clock(), report: report.entries }, previous)
      drawn.set(seq, previous)
    },
  })
  return drawn
}
