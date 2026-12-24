import { useCallback, useEffect, useRef, useState } from 'react'
import type { Command } from '../../../core/battle'
import { Stepper } from '../../components/Stepper'
import { type Side, sideName } from '../../sides'
import { tint } from './battleTints'
import type { SendCommand } from './useCommand'

type Props = {
  side: Side
  actionable: boolean
  pending: boolean
  send: SendCommand
}

/** How long a count stands still before it is recorded, so holding a button or a run of taps is one change to undo. */
const RECORD_AFTER_MS = 700
/** The highest total offered straight from the number, past what a game's missions or CP usually reach. */
const MOST = { VP: 50, CP: 20 }

/** A side's score and command points in a battle scored by hand, changed only by the table. */
export function ManualScore({ side, actionable, pending, send }: Props) {
  const colours = tint(side.index)
  const name = sideName(side)
  const target = side.captain.id
  const rows: { label: string; unit: 'VP' | 'CP'; value: number; change: (delta: number) => Command }[] = [
    {
      label: 'Primary',
      unit: 'VP',
      value: side.primary,
      change: (delta) => ({ kind: 'score', category: 'primary', delta, playerId: target }),
    },
    {
      label: 'Secondary',
      unit: 'VP',
      value: side.secondary,
      change: (delta) => ({ kind: 'score', category: 'secondary', delta, playerId: target }),
    },
    { label: 'CP', unit: 'CP', value: side.cp, change: (delta) => ({ kind: 'adjust-cp', delta, playerId: target }) },
  ]

  return (
    // Inside a `phone-bleed` side its rules run to the screen's edges, its contents kept on the gutter.
    <div data-manual-score className="phone-bleed space-y-2 border-y border-edge bleed-px-0 py-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0">
          <p className="eyebrow">Victory points</p>
          <p key={side.total} data-stat="vp" className="figure animate-figure text-4xl leading-none font-bold">
            {side.total}
          </p>
        </div>
        <div className="min-w-0">
          <p className="eyebrow">Command points</p>
          <p key={side.cp} data-stat="cp" className={`figure animate-figure text-4xl leading-none font-bold ${colours.score}`}>
            {side.cp}
          </p>
        </div>
      </div>
      {actionable ? (
        <ul className="space-y-1.5">
          {rows.map((row) => (
            <li key={row.label} className="flex items-center justify-between gap-2">
              <span className="eyebrow">{row.label}</span>
              <Tally
                label={row.unit === 'CP' ? `CP for ${name}` : `${row.label.toLowerCase()} VP for ${name}`}
                most={MOST[row.unit]}
                value={row.value}
                held={pending}
                record={(delta, settled) => send(row.change(delta), { blocking: false, byHand: true, shown: settled, complete: settled })}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="readout text-xs text-dim">
          {side.primary} primary · {side.secondary} secondary
        </p>
      )}
    </div>
  )
}

/**
 * One total on the app's own stepper. The number moves with each press, and what a hold or a run of taps adds up to is
 * recorded as one change once it stands still, or before anything else on the page is pressed, so a score always lands in
 * the phase it was counted in.
 */
function Tally({
  label,
  most,
  value,
  held,
  record,
}: {
  label: string
  most: number
  value: number
  /** Another change is on its way to the service, whose answer this waits for before recording more. */
  held: boolean
  record: (delta: number, settled: () => void) => void
}) {
  const [counted, setCounted] = useState(0)
  /** Recorded, and not yet in the total the page was given. */
  const [sent, setSent] = useState<{ id: number; delta: number }[]>([])
  const nextId = useRef(0)
  const box = useRef<HTMLSpanElement>(null)
  const latest = useRef({ counted, record })
  useEffect(() => {
    latest.current = { counted, record }
  })
  const flush = useCallback(() => {
    const { counted: delta, record: write } = latest.current
    if (!delta) return
    latest.current.counted = 0
    const id = nextId.current++
    setCounted(0)
    setSent((current) => [...current, { id, delta }])
    write(delta, () => setSent((current) => current.filter((change) => change.id !== id)))
  }, [])
  useEffect(() => {
    if (!counted || held) return
    const timer = window.setTimeout(flush, RECORD_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [counted, held, flush])
  useEffect(() => {
    if (!counted) return
    // Before the pressed control's own handler, so ending the phase never runs ahead of the points counted in it.
    const elsewhere = (event: Event) => box.current?.contains(event.target as Node) || flush()
    window.addEventListener('click', elsewhere, { capture: true })
    return () => window.removeEventListener('click', elsewhere, { capture: true })
  }, [counted, flush])
  // A total left while it is still being counted, as by switching tabs or closing the app, is recorded rather than lost. A
  // phone may never run this page again once it hides it, so hiding counts as leaving.
  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', flush)
    // Ahead of the page's own check, which asks before leaving while a command is still being sent.
    window.addEventListener('beforeunload', flush, { capture: true })
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', flush, { capture: true })
      flush()
    }
  }, [flush])

  const shown = value + sent.reduce((total, change) => total + change.delta, 0) + counted
  const step = (delta: number) => setCounted((current) => current + delta)
  return (
    <span ref={box}>
      <Stepper
        touch
        label={label}
        countLabel={`Set ${label}`}
        count={shown}
        onAdd={() => step(1)}
        onRemove={shown > 0 ? () => step(-1) : undefined}
        choices={Array.from({ length: Math.max(most, shown) + 1 }, (_, points) => points)}
        onChoose={(chosen) => step(chosen - shown)}
      />
    </span>
  )
}
