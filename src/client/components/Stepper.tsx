import { Minus, Plus } from 'lucide-react'
import { type PointerEvent, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select as SelectPrimitive } from '@base-ui/react/select'
import { Select, SelectContent, SelectItem, SelectValue } from '@/components/ui/select'
import { requestNativeHaptic } from '../nativeBridge'
import { holdPress } from './holdRepeat'
import { editAfterPaint } from '../editAfterPaint'
import { useMediaQuery } from '../useMediaQuery'

/**
 * A disabled button fires no hover or tap, so why More is disabled is written next to it, placed so reaching the cap
 * moves nothing.
 */
export function Stepper({
  label,
  count: settled,
  countLabel,
  loading = false,
  eager,
  onAdd: add,
  onRemove: remove,
  blocked,
  reasonBeside = false,
  choices,
  onChoose: choose,
  format = String,
  touch = false,
  wide = false,
}: {
  label: string
  count: number | null
  countLabel: string
  loading?: boolean
  /** The least and most it counts, where what a press changes is slow to redraw: the count is then shown ahead of it. */
  eager?: { min: number; max: number }
  onAdd?: () => void
  onRemove?: () => void
  /** Why More is disabled: the cap and what sets it. */
  blocked?: string | null
  /** Says the reason before the stepper instead of under it, for rows packed too tightly to leave room below. */
  reasonBeside?: boolean
  choices?: readonly number[]
  onChoose?: (count: number) => void
  format?: (count: number) => string
  /** 44px targets, for a stepper pressed one-handed at the table. */
  touch?: boolean
  /** Room for a four-letter value such as "None", which a phone's native picker would clip. */
  wide?: boolean
}) {
  const reasonId = useId()
  // iOS Safari closes the custom list on a tap without choosing the option, so a touch screen gets the native picker.
  const coarse = useMediaQuery('(pointer: coarse)')
  const [pressed, setPressed] = useState<number | null>(null)
  const count = pressed ?? settled
  const ahead = (to: number, change: () => void) => {
    editAfterPaint(() => {
      setPressed(null)
      change()
    })
    setPressed(to)
  }
  const step = (change: (() => void) | undefined, by: 1 | -1) => {
    if (!eager || !change || count === null) return change
    const to = choices?.length ? (by > 0 ? choices.find((each) => each > count) : choices.findLast((each) => each < count)) : count + by
    // A press held down outruns the redraw that would take the button away.
    if (to === undefined || to < eager.min || to > eager.max) return count === settled ? change : undefined
    return () => ahead(to, change)
  }
  const onAdd = step(add, 1)
  const onRemove = step(remove, -1)
  const onChoose = eager && choose ? (to: number) => ahead(to, () => choose(to)) : choose
  const reason = onAdd ? null : blocked
  const countClass = `readout ${touch ? 'h-11 w-10' : wide ? 'h-6 w-11' : 'h-6 w-8'} rounded-md border border-runner text-sm transition-colors outline-none hover:bg-input/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50`
  const stepper = (
    <span
      data-stepper
      className={`relative grid shrink-0 items-center gap-1 ${touch ? 'grid-cols-[2.75rem_2.5rem_2.75rem]' : wide ? 'grid-cols-[1.5rem_2.75rem_1.5rem]' : 'grid-cols-[1.5rem_2rem_1.5rem]'}`}
    >
      <CountButton label={`Fewer ${label}`} decrease repeat touch={touch} onClick={onRemove} />
      {count !== null && !loading && choices?.length && onChoose && coarse ? (
        <select
          aria-label={countLabel}
          value={count}
          onChange={(event) => Number(event.target.value) !== count && onChoose(Number(event.target.value))}
          className={`${countClass} appearance-none bg-transparent text-center [text-align-last:center]`}
        >
          {choices.map((choice) => (
            <option key={choice} value={choice}>
              {format(choice)}
            </option>
          ))}
        </select>
      ) : count !== null && !loading && choices?.length && onChoose ? (
        <Select value={count} onValueChange={(chosen) => chosen !== null && chosen !== count && onChoose(chosen)}>
          {/* The generated trigger always appends a chevron, which leaves no room in the stepper's narrow middle cell. */}
          <SelectPrimitive.Trigger aria-label={countLabel} className={`${countClass} flex items-center justify-center`}>
            <SelectValue className="flex-none">{format(count)}</SelectValue>
          </SelectPrimitive.Trigger>
          <SelectContent className="min-w-16">
            {choices.map((choice) => (
              <SelectItem key={choice} value={choice} className="readout">
                {format(choice)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span className="readout text-center text-sm leading-6 select-none" aria-label={countLabel} aria-busy={loading}>
          {loading ? (
            <span aria-hidden className="inline-block h-4 w-5 animate-pulse bg-muted align-middle" />
          ) : count === null ? (
            '—'
          ) : (
            format(count)
          )}
        </span>
      )}
      <CountButton label={`More ${label}`} repeat touch={touch} onClick={onAdd} describedBy={reason ? reasonId : undefined} />
      {reason && !reasonBeside ? <BlockedReason id={reasonId}>{reason}</BlockedReason> : null}
    </span>
  )
  // Wrapped with or without a reason, since a wrapper that came and went would rebuild the buttons and drop their focus.
  return reasonBeside ? (
    <span className="flex min-w-0 items-center gap-1.5">
      {reason ? (
        <BlockedReason id={reasonId} beside>
          {reason}
        </BlockedReason>
      ) : null}
      {stepper}
    </span>
  ) : (
    stepper
  )
}

/** Hangs under its positioned counter, taking no space, so its row needs room under it. */
export function BlockedReason({ id, beside = false, children }: { id: string; beside?: boolean; children: string }) {
  return (
    <span
      id={id}
      className={`text-right text-2xs text-discarded ${beside ? '' : 'absolute top-full right-0 mt-0.5 leading-none whitespace-nowrap'}`}
    >
      {children}
    </span>
  )
}

export function CountButton({
  label,
  decrease = false,
  repeat = false,
  touch = false,
  onClick,
  describedBy,
}: {
  label: string
  decrease?: boolean
  touch?: boolean
  repeat?: boolean
  onClick?: () => void
  describedBy?: string
}) {
  const latest = useRef(onClick)
  useEffect(() => {
    latest.current = onClick
  })
  const [press] = useState(holdPress)
  useEffect(() => press.release, [press])
  const hold = (event: PointerEvent) => {
    if (repeat && event.button === 0)
      press.press(event.pointerId, window, () => {
        const step = latest.current
        if (!step) return false
        step()
        requestNativeHaptic('selection')
        return true
      })
  }
  // Neutral either way, since colour is kept for what a count means.
  const color = 'text-bone hover:bg-raised'
  return (
    <Button
      variant="outline"
      size="icon-sm"
      className={`${touch ? 'size-11' : 'size-6'} ${repeat ? 'touch-manipulation [-webkit-touch-callout:none]' : ''} ${onClick ? color : ''}`}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={!onClick}
      onPointerDown={hold}
      onPointerLeave={press.release}
      onContextMenu={repeat ? (event) => event.preventDefault() : undefined}
      onClick={(event) => {
        if (!press.click(event.detail) || !onClick) return
        onClick()
      }}
    >
      {decrease ? <Minus strokeWidth={2.5} /> : <Plus strokeWidth={2.5} />}
    </Button>
  )
}
