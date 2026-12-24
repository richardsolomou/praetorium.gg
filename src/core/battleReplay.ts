import { type BattleState, emptyBattle, replay, standingBattle, type LoggedCommand, type Phase, type PlayerId } from './battle'
import { type BattleClock, walkClock } from './battleClock'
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
  const moments = new Map<number, { round: number; phase: Phase }>()
  for (const { entry } of replay(state, log)) moments.set(entry.seq, { round: state.round, phase: state.phase })
  let last = { round: 0, phase: state.phase }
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
