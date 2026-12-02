import { Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'

export type RosterVariant = { id: string; name: string }

/**
 * An owned list's variant group, as one labelled control beside the header's actions. It turns comparing on and off: the
 * roster marks what differs from another list of the group, and the panel beside it lists them all.
 */
export function RosterVariantMenu({
  variants,
  comparing,
  onToggle,
}: {
  /** The group, base first; a list with no variants has only itself. */
  variants: readonly RosterVariant[]
  comparing: boolean
  onToggle: () => void
}) {
  if (variants.length < 2) return null
  return (
    <Button variant={comparing ? 'secondary' : 'ghost'} size="sm" aria-pressed={comparing} onClick={onToggle}>
      <Layers aria-hidden />
      <span className="hidden sm:inline">Variants</span>
      <span className="readout text-dim">
        <span className="sr-only sm:hidden">Variants </span>({variants.length})
      </span>
    </Button>
  )
}
