import { useQuery } from '@tanstack/react-query'
import { Check, Shuffle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import type { ReactNode } from 'react'
import { gameReferencesQuery } from '../../../queries'
import { sideName, type Side } from '../../../sides'
import { tint } from '../battleTints'
import { SidePlayers } from '../PlayerName'
import { dispositionTag } from '../../../components/rosterSetup'
import { capitalised } from '../../../../core/text'

/** The parts a battle's setup is built from: one way of showing a side, of marking a choice and of saying what is in. */

/** Whether a part of the battle is in: a quiet tick, or a ring that turns green where the table is asked for it next. */
export function Ring({ done, next = false }: { done: boolean; next?: boolean }) {
  return done ? (
    <span aria-hidden className="grid size-5.5 shrink-0 place-items-center text-dim">
      <Check className="size-4" strokeWidth={2.5} />
    </span>
  ) : (
    <span aria-hidden className={cn('size-5.5 shrink-0 rounded-full border-2', next ? 'border-parchment' : 'border-runner-hi')} />
  )
}

/** {@link Ring} for a part the player ticks off: square, so it reads as a box to press. */
export function TickBox({ done, next = false }: { done: boolean; next?: boolean }) {
  return done ? (
    <Ring done />
  ) : (
    <span aria-hidden className={cn('size-5.5 shrink-0 rounded-md border-2', next ? 'border-parchment' : 'border-runner-hi')} />
  )
}

/** Something the step says in passing: what a rule implies, or who may do this. */
export function SetupNote({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={cn('border-l-2 border-edge pl-3 text-xs text-dim', className)}>{children}</p>
}

/**
 * One side's column in a dialog that lists both: the side's colour as a rule across the top and its content directly
 * under it, so the two sides keep the colours they have on the page without a panel around each.
 */
export function SetupSidePanel({
  side,
  named = false,
  children,
  className = '',
}: {
  side: Side
  /** Pictured and named, where more than one side shows. */
  named?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    // On a phone its rule runs to the dialog's edges, its contents kept on the gutter.
    <div className={cn('phone-bleed min-w-0 space-y-2 border-t-[3px] bleed-px-0 pt-3', tint(side.index).edge, className)}>
      {named ? <SidePlayers side={side} linked={false} /> : <h3 className="sr-only">{sideName(side)}</h3>}
      {children}
    </div>
  )
}

/** Hides a side a phone's switch isn't on; from `md` a dialog lists both beside each other. */
export const offPhone = (side: Side, shown: number | undefined) => (shown === undefined || side.index === shown ? '' : 'max-md:hidden')

/**
 * How a chosen thing looks, wherever setup asks for one.
 *
 * A side, a battlefield layout and a mission pack are the same question three times,
 * so they share one ring, one tint and one weight.
 */
export const CHOSEN = 'border-parchment/70 bg-parchment/5'
export const CHOOSABLE = 'border-edge hover:border-runner'

/** Picks one of `options` uniformly, for a question the table may settle at random rather than choose. */
export function SelectRandom<T>({
  options,
  disabled,
  onSelect,
}: {
  options: readonly T[]
  disabled: boolean
  onSelect: (option: T) => void
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled || !options.length}
      onClick={() => {
        const option = options[Math.floor(Math.random() * options.length)]
        if (option !== undefined) onSelect(option)
      }}
    >
      <Shuffle /> Select random
    </Button>
  )
}

/**
 * Names a force disposition the way the pack does.
 *
 * A list stores the slug it was built with; only the synced pack knows what to call
 * it. One whose name this instance cannot resolve is left unnamed rather than shown
 * a slug dressed up as a title.
 */
export function useDispositionNames() {
  const { data: references } = useQuery(gameReferencesQuery())
  return (id: string | null | undefined) => dispositionIn(references, id)
}

/** {@link useDispositionNames} for a component that already holds the references. */
export const dispositionIn = <T extends { id: string }>(
  references: { dispositions: T[] } | null | undefined,
  id: string | null | undefined,
) => (id ? (references?.dispositions.find((entry) => entry.id === id) ?? null) : null)

/** A disposition in the colour the roster builder gave it, or nothing at all. */
export function DispositionChip({ disposition, className = '' }: { disposition: { id: string; name: string } | null; className?: string }) {
  if (!disposition) return null
  return (
    <span data-disposition={disposition.id} className={cn(dispositionTag(disposition.id), className)}>
      {disposition.name}
    </span>
  )
}

/**
 * A value the log stores, written the way the rest of the screen writes a name.
 *
 * Where a unit starts and what it may do before the battle are the same vocabulary —
 * `deep-strike`, `scouts` — read in two sections, so one of them spelling it
 * `Deep strike` and the other `Deep Strike` would be the same fact in two hands.
 */
export const formationLabel = (value: string) => capitalised(value.replaceAll('-', ' '))
