import { useQuery } from '@tanstack/react-query'
import { Check, Shuffle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import type { ReactNode } from 'react'
import { FillBar } from '../../../components/FillBar'
import { gameReferencesQuery } from '../../../queries'
import { type Army, sideName, type Side } from '../../../sides'
import { tint } from '../battleTints'
import { SidePlayers } from '../PlayerName'
import { dispositionTag } from '../../../components/rosterSetup'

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

export function SetupNote({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={cn('border-l-2 border-edge pl-3 text-xs text-dim', className)}>{children}</p>
}

export function SetupSidePanel({
  side,
  named = false,
  label,
  children,
  className = '',
}: {
  side: Side
  named?: boolean
  /** Names the side from `md`, where a dialog lists both; a phone's switch names it there. */
  label?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('phone-bleed min-w-0 space-y-2 border-t-[3px] bleed-px-0 pt-3', tint(side.index).edge, className)}>
      {named ? (
        <SidePlayers side={side} linked={false} />
      ) : (
        <h3 className={label ? 'flex items-center gap-2 text-sm font-semibold text-bone max-md:sr-only' : 'sr-only'}>
          {label ?? sideName(side)}
        </h3>
      )}
      {children}
    </div>
  )
}

/** How far an army is through a step, over a bar that fills towards all of it. */
export function SetupProgress({
  value,
  of,
  left,
  over = false,
  children,
}: {
  value: number
  of: number
  left?: string
  over?: boolean
  children: ReactNode
}) {
  return (
    <div className="space-y-1">
      <p className={`readout flex flex-wrap justify-between gap-x-3 text-xs ${over ? 'text-discarded' : 'text-dim'}`}>
        <span>{children}</span>
        {left ? <span>{left}</span> : null}
      </p>
      <FillBar value={value} of={of} tone={over ? 'bg-discarded' : undefined} className="h-1 rounded-full" />
    </div>
  )
}

/** Hides a side a phone's switch isn't on; from `md` a dialog lists both beside each other. */
export const offPhone = (side: Side, shown: number | undefined) => (shown === undefined || side.index === shown ? '' : 'max-md:hidden')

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
 * A list stores the slug it was built with; one the synced pack cannot name is left unnamed rather than
 * shown as a slug.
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

export function DispositionChip({ disposition, className = '' }: { disposition: { id: string; name: string } | null; className?: string }) {
  if (!disposition) return null
  return (
    <span data-disposition={disposition.id} className={cn(dispositionTag(disposition.id), className)}>
      {disposition.name}
    </span>
  )
}

export { formationLabel } from '../../../text'

/** An army's list, with whose it is where its side fields several. */
export function ArmyName({ army, multiple }: { army: Army; multiple: boolean }) {
  return (
    <span className="min-w-0">
      <span className="block break-words text-sm font-semibold">{army.roster?.name ?? 'No army chosen'}</span>
      {multiple ? <span className="block text-3xs text-dim">{army.playerName}</span> : null}
    </span>
  )
}
