import { useSyncExternalStore, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { type BattleClock, type ClockMatch, behindPaceMs, clockMs, remainingMs, runsIn } from '../../../core/battleClock'
import { formatDuration } from './turnTime'

const second = () => Math.floor(Date.now() / 1000) * 1000

function everySecond(tick: () => void) {
  const timer = window.setInterval(tick, 1000)
  return () => window.clearInterval(timer)
}

/** The reader's clock, on every second: null on the server and while hydrating, as the server cannot know it. */
export const useSecond = () => useSyncExternalStore(everySecond, second, () => null)

type Props = { clock: BattleClock; match: ClockMatch; className?: string }

/** The time a side, round or phase has taken, counting up while the battle is in it. */
export function Elapsed({ clock, match, className = '' }: Props) {
  return <Readout running={runsIn(clock, match)} ms={(now) => clockMs(clock, now, match)} format={formatDuration} className={className} />
}

/** The time a side has left under the table's limit, counting down while it holds the clock and past zero once it runs out. */
export function Remaining({ clock, side, className = '' }: { clock: BattleClock; side: number; className?: string }) {
  return (
    <Readout running={runsIn(clock, { side })} ms={(now) => remainingMs(clock, now, side) ?? 0} format={timeLeft} className={className} />
  )
}

const MINUTE = 60_000
const LOW_MS = 10 * MINUTE

function timeLeft(ms: number): ReactNode {
  if (ms <= 0) return <span className="text-destructive">{formatDuration(-ms)} over time</span>
  return <span className={ms <= LOW_MS ? 'text-discarded' : undefined}>{formatDuration(ms)} left</span>
}

type PaceProps = { clock: BattleClock; side: number; className?: string }

/** How many whole minutes a side is behind the pace its limit allows, or nothing while it keeps up. */
export function BehindPace(props: PaceProps) {
  return runsIn(props.clock, { side: props.side }) ? <TickingPace {...props} /> : <Pace {...props} now={null} />
}

function TickingPace(props: PaceProps) {
  const now = useSecond()
  return now === null ? null : <Pace {...props} now={now} />
}

function Pace({ clock, side, now, className = '' }: PaceProps & { now: number | null }) {
  const minutes = Math.floor((behindPaceMs(clock, now, side) ?? 0) / MINUTE)
  return minutes > 0 ? <span className={cn('text-discarded', className)}>{minutes} min behind pace</span> : null
}

type ReadoutProps = { running: boolean; ms: (now: number | null) => number; format: (ms: number) => ReactNode; className: string }

function Readout({ running, ms, format, className }: ReadoutProps) {
  return running ? (
    <Ticking ms={ms} format={format} className={className} />
  ) : (
    <span className={cn('readout', className)}>{format(ms(null))}</span>
  )
}

/** The first frame holds a placeholder of the same width. */
function Ticking({ ms, format, className }: Omit<ReadoutProps, 'running'>) {
  const now = useSecond()
  return <span className={cn('readout', className)}>{now === null ? '–:––' : format(ms(now))}</span>
}
