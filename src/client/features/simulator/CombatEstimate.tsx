import { useState } from 'react'
import { CombatHistogram } from './CombatHistogram'
import { useOpensSheet } from '../../components/Dialog'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../components/Popover'

export function CombatEstimate({
  label,
  value,
  distribution,
  muted,
}: {
  label: string
  value: string
  distribution: number[]
  muted: boolean
}) {
  const [open, setOpen] = useState(false)
  const sheet = useOpensSheet(open)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        openOnHover={!sheet}
        aria-label={`${label}: ${value}. Show probabilities`}
        className={`readout inline-flex min-h-8 w-full items-center rounded-sm text-sm underline decoration-dotted decoration-current/40 underline-offset-4 outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-primary sm:mt-1 sm:min-h-0 sm:text-xl ${muted ? 'text-dim' : 'text-primary'}`}
        onFocus={(event) => {
          if (!sheet && event.currentTarget.matches(':focus-visible')) setOpen(true)
        }}
      >
        {value}
      </PopoverTrigger>
      <PopoverContent
        initialFocus={false}
        finalFocus={false}
        side="top"
        align="start"
        className="w-72 max-w-[calc(100vw-2rem)] part p-3 text-bone"
      >
        <PopoverTitle className="text-xs font-semibold text-dim">{label} probabilities</PopoverTitle>
        <CombatHistogram distribution={distribution} />
      </PopoverContent>
    </Popover>
  )
}
