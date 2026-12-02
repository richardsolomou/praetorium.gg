import { useState } from 'react'
import { Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { NamedRosterDifferences } from '../../../core/rosterDifferences'
import { Dialog, DialogTrigger } from '../../components/Dialog'
import type { VariantSetup } from './RosterDifferences'
import type { ShelfArrangement } from './builder/shelves'
import { VariantHistory } from './VariantHistory'

export type RosterVariant = { id: string; name: string }

/**
 * An owned list's variant group, as one labelled control beside the header's actions. It opens the group as a version
 * history: every list with what it changes, and any of them in full, marked against another.
 */
export function RosterVariantMenu({
  current,
  variants,
  differences,
  setup,
  arrangement,
  disabled,
}: {
  current: string
  /** The group, base first; a list with no variants has only itself. */
  variants: readonly RosterVariant[]
  /** How this list differs from its base, as the device knows it, shown when the group cannot be compared. */
  differences: NamedRosterDifferences | null
  setup: VariantSetup
  /** How the editor arranges the list, which the history draws each list in too. */
  arrangement: ShelfArrangement
  /** Held while an edit is unsaved, so leaving cannot drop it. */
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  if (variants.length < 2) return null
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="ghost" size="sm" />}>
        <Layers aria-hidden />
        <span className="hidden sm:inline">Variants</span>
        <span className="readout text-dim">
          <span className="sr-only sm:hidden">Variants </span>({variants.length})
        </span>
      </DialogTrigger>
      {open ? (
        <VariantHistory
          current={current}
          variants={variants}
          differences={differences}
          setup={setup}
          arrangement={arrangement}
          hold={disabled}
        />
      ) : null}
    </Dialog>
  )
}
