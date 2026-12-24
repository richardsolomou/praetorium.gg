import { BATTLE_ROUNDS } from './battlePhases'
import {
  type BattleState,
  type BattleStep,
  clockSide,
  emptyBattle,
  type LoggedCommand,
  type Phase,
  type PlayerId,
  reduceBattle,
  replay,
  standingBattle,
  stepOnto,
} from './battle'

/**
 * The time on a side's clock in one phase of one battle round.
 *
 * That is its own turn's time, plus any time a switch handed it the clock in the other side's turn.
 */
type ClockSpan = { side: number; round: number; phase: Phase; ms: number }

export type BattleClock = {
  /** Settled time, in the order each side, round and phase was first entered. */
  spans: ClockSpan[]
  /** Where time is accruing since the latest command, or null while paused or outside play. */
  running: (Omit<ClockSpan, 'ms'> & { since: number }) | null
  paused: boolean
  /** The side the clock belongs to now, paused or not, or null outside play. */
  holder: number | null
  /** The time each side has for the whole battle, or null when the table set no limit. */
  limitMs: number | null
}

/** Whose turn and phase the battle is in, whether or not the timer is paused. */
function position(state: BattleState): Omit<ClockSpan, 'ms'> | null {
  if (state.status !== 'playing' || state.completionPending) return null
  const side = state.players.find((player) => player.id === state.activePlayerId)?.side
  return side === undefined ? null : { side, round: state.round, phase: state.phase }
}

/** What a phase advance closed: the phase's time so far and, where the turn ended with it, the turn's. */
export type AdvanceTime = { phase: number; turn: number | null }

export type AdvanceTimes = ReadonlyMap<number, AdvanceTime>

/** What a walk of a log's first `through` entries found: read-only, and small beside the battle it walked. */
export type ClockWalk = {
  readonly through: number
  readonly clock: BattleClock
  readonly advances: AdvanceTimes
  /** Whose turn and phase the walk left the battle in, paused or not. */
  readonly stood: Omit<ClockSpan, 'ms'> | null
}

const spanKey = ({ side, round, phase }: Omit<ClockSpan, 'ms'>) => `${side}:${round}:${phase}`

type Seats = [
  playerIds: readonly PlayerId[],
  log: readonly LoggedCommand[],
  playerSides?: readonly number[],
  automatedPlayerIds?: readonly PlayerId[],
]

/** Reads a battle along the walk of its clock, whose fold it shares. The state each is handed is that live fold. */
type WalkReader = {
  /** The fold starts from an empty battle: as the walk begins, and again at each undo. */
  begin: (state: BattleState, advances: AdvanceTimes) => void
  /** The fold took one more standing command. */
  step: (step: BattleStep) => void
  /** The walk passed a logged command, an undo included, and the fold stands as the log up to it does. */
  passed: (entry: LoggedCommand, state: BattleState, clock: () => BattleClock) => void
}

/**
 * How long each side spent in each phase, as the table lived it.
 *
 * The fold skips undone commands, so it would hand a turn that was rewound into to
 * the side whose turn it was rewound from. This walks every logged command instead,
 * undone ones included, and gives each gap between commands to wherever the battle
 * stood during it. Returning to a phase adds to its time rather than restarting it.
 * Each undo refolds the log so far, which bounds the work by undos times log length. `from`, the walk of this same log's
 * first entries, spares the undos among them: the first command after it folds with all before it. A walk is never changed.
 * A `reader` reads the battle at every logged command, so its walk goes from the log's start.
 */
export function walkClock(seats: Seats, from?: ClockWalk, reader?: WalkReader): ClockWalk {
  return from?.through === seats[1].length ? from : walkBattle(seats, from, reader).walk
}

/** A log's clock with the battle it folds to (`reduceBattle`), from one fold where `from` covers its undos. */
export function walkBattle(
  [playerIds, log, playerSides, automatedPlayerIds = []]: Seats,
  from?: ClockWalk,
  reader?: WalkReader,
): { walk: ClockWalk; state: BattleState } {
  if (from?.through === log.length) return { walk: from, state: reduceBattle(playerIds, log, playerSides, automatedPlayerIds) }
  const advances = new Map(from?.advances)
  const fold = (entries: readonly LoggedCommand[]) => {
    const folded = emptyBattle(playerIds, playerSides, automatedPlayerIds)
    reader?.begin(folded, advances)
    for (const step of replay(folded, entries)) reader?.step(step)
    return folded
  }
  let state = from ? undefined : fold([])
  const spans = new Map(from?.clock.spans.map((span) => [spanKey(span), { ...span }]))
  let running = from?.clock.running ?? null
  let holder = from?.clock.holder ?? null
  let stood = from?.stood ?? null
  const clockOf = ({ clockPaused, settings }: BattleState): BattleClock => ({
    spans: [...spans.values()],
    running,
    paused: clockPaused,
    holder,
    limitMs: settings.clockLimitMinutes ? settings.clockLimitMinutes * 60_000 : null,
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
    if (!state || entry.command.kind === 'undo') state = fold(log.slice(0, index + 1))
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
    const passed = state
    reader?.passed(entry, passed, () => clockOf(passed))
  }
  const whole = standingBattle(state ?? fold(log))
  return { walk: { through: log.length, clock: clockOf(whole), advances, stood }, state: whole }
}

export const battleClock = (...seats: Seats): BattleClock => walkClock(seats).clock

/** What each phase advance closed, by its sequence number, for the report to say beside it. */
export const advanceTimes = (...seats: Seats): AdvanceTimes => walkClock(seats).advances

export type ClockMatch = Partial<Omit<ClockSpan, 'ms'>>

const matches = (span: Omit<ClockSpan, 'ms'>, match: ClockMatch) =>
  (match.side === undefined || span.side === match.side) &&
  (match.round === undefined || span.round === match.round) &&
  (match.phase === undefined || span.phase === match.phase)

/** Whether the time matching every given field is still accruing. */
export const runsIn = (clock: BattleClock, match: ClockMatch): boolean => clock.running !== null && matches(clock.running, match)

const settledMs = (spans: Iterable<ClockSpan>, match: ClockMatch) =>
  [...spans].reduce((total, span) => total + (matches(span, match) ? span.ms : 0), 0)

/** The time matching every given field, counting the running stretch up to `now` when there is one. */
export function clockMs(clock: BattleClock, now: number | null, match: ClockMatch): number {
  return (
    settledMs(clock.spans, match) + (clock.running && now !== null && runsIn(clock, match) ? Math.max(0, now - clock.running.since) : 0)
  )
}

/** The time a side has left on its clock at `now`, which goes below zero once it runs out, or null without a limit. */
export function remainingMs(clock: BattleClock, now: number | null, side: number): number | null {
  return clock.limitMs ? clock.limitMs - clockMs(clock, now, { side }) : null
}

/** The share of its time a side plans to have used by the end of each round: early turns move and shoot with more models. */
const PACE = [0.24, 0.48, 0.67, 0.86]

/**
 * How far a side is past the time planned for the rounds up to its latest one, or zero while it keeps up. Null without a
 * limit, before its first turn, and in the last round, whose plan is to end on zero, as the time left already says.
 */
export function behindPaceMs(clock: BattleClock, now: number | null, side: number): number | null {
  const round = latestTurnRound(clock, side)
  if (!clock.limitMs || round === null || round >= BATTLE_ROUNDS) return null
  return Math.max(0, clockMs(clock, now, { side }) - PACE[round - 1]! * clock.limitMs)
}

/** The latest battle round in which a side has played, or null before its first turn. */
export function latestTurnRound(clock: BattleClock, side: number): number | null {
  const rounds = [...clock.spans, ...(clock.running ? [clock.running] : [])].filter((span) => span.side === side).map((span) => span.round)
  return rounds.length ? Math.max(...rounds) : null
}
