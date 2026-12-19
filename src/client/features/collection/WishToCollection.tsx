import { useState } from 'react'
import { ArrowRight, PackagePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MAX_COLLECTION_MODELS } from '../../../core/collection'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ControlTooltip } from '../../components/ControlTooltip'
import { ModelCounter } from '../../components/ModelCounter'
import { Problem } from '../../components/Problem'
import { countLabel } from '../../text'
import { useCollectionWishMove } from '../../useCollection'

function Change({ label, from, to }: { label: string; from: number; to: number }) {
  return (
    <span className="flex items-center justify-between gap-3 text-sm">
      <span className="text-dim">{label}</span>
      <span className="readout flex items-center gap-1.5">
        <span className="text-faint">{from}</span>
        <ArrowRight aria-hidden className="size-3.5 text-faint" />
        <span className="text-bone">{to}</span>
      </span>
    </span>
  )
}

/**
 * Moves models the player now has from the wishlist onto the shelf: one wanted model moves at once, more ask how many, up
 * to what the shelf has room for. A move that fails says why beside the button, or in the dialog while it is open.
 */
export function WishToCollection({
  entryId,
  name,
  wanted,
  onShelf,
  labelled = false,
}: {
  entryId: string
  name: string
  wanted: number
  onShelf: number | null
  /** Spell the move out beside its icon, where no counter row around it says what the button is for. */
  labelled?: boolean
}) {
  const mutation = useCollectionWishMove()
  const [choosing, setChoosing] = useState(false)
  const [moving, setMoving] = useState(wanted)
  const fits = Math.min(wanted, MAX_COLLECTION_MODELS - (onShelf ?? 0))
  // The move itself refuses one past the shelf's cap, so its error says why as a failed write does.
  const move = (models: number) => mutation.mutate({ entryId, models }, { onSuccess: () => setChoosing(false) })
  const start = () => {
    mutation.reset()
    // With no room on the shelf, the move goes straight to saying so.
    if (wanted === 1 || fits < 1) return move(wanted)
    setMoving(fits)
    setChoosing(true)
  }
  const pending = mutation.isPending
  return (
    <>
      {labelled ? (
        <Button variant="outline" size="sm" disabled={onShelf === null || pending} onClick={start}>
          <PackagePlus aria-hidden />
          <span>
            Move<span className="sr-only"> {name}</span> to shelf
          </span>
        </Button>
      ) : (
        <ControlTooltip label="Move to collection">
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-faint hover:text-primary"
            aria-label={`Move ${name} to your collection`}
            disabled={onShelf === null || pending}
            onClick={start}
          >
            <PackagePlus />
          </Button>
        </ControlTooltip>
      )}
      {mutation.error && !choosing ? <Problem error={mutation.error} className="basis-full text-xs" /> : null}
      <ConfirmDialog
        open={choosing}
        title={`Move ${name} to your collection`}
        description={`How many of the ${countLabel(wanted, 'model')} you want do you have now?`}
        cancel="Cancel"
        confirm={`Move ${countLabel(moving, 'model')}`}
        pendingLabel="Moving…"
        pending={pending}
        error={mutation.error}
        onClose={() => {
          setChoosing(false)
          mutation.reset()
        }}
        onConfirm={() => move(moving)}
      >
        <div className="@container space-y-4">
          <div className="flex justify-center">
            <ModelCounter
              count={moving}
              label={`moved ${name}`}
              inputLabel={`${name} models to move`}
              max={fits}
              blocked={fits < wanted ? `Only ${fits} fit on your shelf` : `Only ${wanted} wanted`}
              caption="Models"
              maxAction
              onChange={setMoving}
            />
          </div>
          <div className="space-y-1.5 border-t border-dashed border-edge pt-3">
            <Change label="Wishlist" from={wanted} to={wanted - moving} />
            <Change label="On your shelf" from={onShelf ?? 0} to={(onShelf ?? 0) + moving} />
          </div>
        </div>
      </ConfirmDialog>
    </>
  )
}
