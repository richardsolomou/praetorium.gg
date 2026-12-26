import { BATTLE_ROUNDS } from './battlePhases'
import {
  type BattleState,
  type BattleStep,
  clockSide,
  emptyBattle,
  type LoggedCommand,
  type Phase,
  type PlayerId,
  replay,
  stepOnto,
} from './battle'

/** A side's own time, plus any a switch gave it in the other side's turn. */
type ClockSpan = { side: number; round: number; phase: Phase; ms: number }

export type BattleClock = {
  /** In the order each side, round and phase was first entered. */
  spans: ClockSpan[]
  /** Null while paused or outside play. */
  running: (Omit<ClockSpan, 'ms'> & { since: number }) | null
  paused: boolean
  /** Set even while paused; null outside play. */
  holder: number | null
  /** Null when the table set no limit. */
  limitMs: number | null
}

function position(state: BattleState): Omit<ClockSpan, 'ms'> | null {
  if (state.status !== 'playing' || state.completionPending) return null
  const side = state.players.find((player) => player.id === state.activePlayerId)?.side
  return side === undefined ? null : { side, round: state.round, phase: state.phase }
}

export type AdvanceTime = { phase: number; turn: number | null }

export type AdvanceTimes = ReadonlyMap<number, AdvanceTime>

/** What a walk of a log's first `through` entries found, never changed afterwards. */
export type ClockWalk = { readonly through: number; readonly clock: BattleClock; readonly advances: AdvanceTimes }

const spanKey = ({ side, round, phase }: Omit<ClockSpan, 'ms'>) => `${side}:${round}:${phase}`

type Seats = [
  playerIds: readonly PlayerId[],
  log: readonly LoggedCommand[],
  playerSides?: readonly number[],
  automatedPlayerIds?: readonly PlayerId[],
]

/** Reads the battle along the clock's walk; each state is the live fold. */
type WalkReader = {
  /** Called as the walk begins, and again at each undo, which refolds from an empty battle. */
  begin: (state: BattleState, advances: AdvanceTimes) => void
  step: (step: BattleStep) => void
  /** The fold stands as the log up to `entry`, an undo included, leaves it. */
  passed: (entry: LoggedCommand, state: BattleState, clock: () => BattleClock) => void
}

/**
 * Walks every logged command, undone ones included, and gives each gap to wherever the battle stood, since a fold would hand a rewound
 * turn's time to the wrong side; `from` spares the undos among an earlier walk's entries, but a `reader` needs the walk from the log's
 * start.
 */
export function walkClock([playerIds, log, playerSides, automatedPlayerIds = []]: Seats, from?: ClockWalk, reader?: WalkReader): ClockWalk {
  if (from?.through === log.length) return from
  const advances = new Map(from?.advances)
  const fold = (entries: readonly LoggedCommand[]) => {
    const folded = emptyBattle(playerIds, playerSides, automatedPlayerIds)
    reader?.begin(folded, advances)
    for (const step of replay(folded, entries)) reader?.step(step)
    return folded
  }
  let state = fold(log.slice(0, from?.through ?? 0))
  const spans = new Map(from?.clock.spans.map((span) => [spanKey(span), { ...span }]))
  let running = from?.clock.running ?? null
  let holder = from?.clock.holder ?? null
  let stood = from ? position(state) : null
  const clock = (): BattleClock => ({
    spans: [...spans.values()],
    running,
    paused: state.clockPaused,
    holder,
    limitMs: state.settings.clockLimitMinutes ? state.settings.clockLimitMinutes * 60_000 : null,
  })
  for (const [offset, entry] of log.slice(from?.through ?? 0).entries()) {
    const index = (from?.through ?? 0) + offset
    if (running) {
      const key = spanKey(running)
      const span = spans.get(key) ?? { side: running.side, round: running.round, phase: running.phase, ms: 0 }
      span.ms += Math.max(0, entry.at - running.since)
      spans.set(key, span)
    }
    let step: BattleStep | undefined
    if (entry.command.kind === 'undo') state = fold(log.slice(0, index + 1))
    else {
      step = stepOnto(state, entry)
      state.seq = entry.seq
    }
    const at = position(state)
    holder = clockSide(state)
    if (stood && entry.command.kind === 'advance') {
      const { side, round, phase } = stood
      const turnEnded = !at || at.side !== side || at.round !== round
      advances.set(entry.seq, {
        phase: settledMs(spans.values(), { side, round, phase }),
        turn: turnEnded ? settledMs(spans.values(), { side, round }) : null,
      })
    }
    stood = at
    running = at && holder !== null && !state.clockPaused ? { ...at, side: holder, since: entry.at } : null
    // Read once the clock has settled it, so an advance's line can say the time it closed.
    if (step) reader?.step(step)
    reader?.passed(entry, state, clock)
  }
  return { through: log.length, clock: clock(), advances }
}

export const battleClock = (...seats: Seats): BattleClock => walkClock(seats).clock

export const advanceTimes = (...seats: Seats): AdvanceTimes => walkClock(seats).advances

export type ClockMatch = Partial<Omit<ClockSpan, 'ms'>>

const matches = (span: Omit<ClockSpan, 'ms'>, match: ClockMatch) =>
  (match.side === undefined || span.side === match.side) &&
  (match.round === undefined || span.round === match.round) &&
  (match.phase === undefined || span.phase === match.phase)

export const runsIn = (clock: BattleClock, match: ClockMatch): boolean => clock.running !== null && matches(clock.running, match)

const settledMs = (spans: Iterable<ClockSpan>, match: ClockMatch) =>
  [...spans].reduce((total, span) => total + (matches(span, match) ? span.ms : 0), 0)

/** Counts the running stretch up to `now`. */
export function clockMs(clock: BattleClock, now: number | null, match: ClockMatch): number {
  return (
    settledMs(clock.spans, match) + (clock.running && now !== null && runsIn(clock, match) ? Math.max(0, now - clock.running.since) : 0)
  )
}

/** Goes below zero once it runs out, and null without a limit. */
export function remainingMs(clock: BattleClock, now: number | null, side: number): number | null {
  return clock.limitMs ? clock.limitMs - clockMs(clock, now, { side }) : null
}

/** The share of its time a side plans to have used by the end of each round: early turns move and shoot with more models. */
const PACE = [0.24, 0.48, 0.67, 0.86]

/** Null without a limit, before its first turn, and in the last round, where the time left already says it. */
export function behindPaceMs(clock: BattleClock, now: number | null, side: number): number | null {
  const round = latestTurnRound(clock, side)
  if (!clock.limitMs || round === null || round >= BATTLE_ROUNDS) return null
  return Math.max(0, clockMs(clock, now, { side }) - PACE[round - 1]! * clock.limitMs)
}

export function latestTurnRound(clock: BattleClock, side: number): number | null {
  const rounds = [...clock.spans, ...(clock.running ? [clock.running] : [])].filter((span) => span.side === side).map((span) => span.round)
  return rounds.length ? Math.max(...rounds) : null
}
