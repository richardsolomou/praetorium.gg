import { Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

/** Says a unit was deleted, with a way to put it back that closes the message. */
export const offerUndo = (id: string, unit: string, onUndo: () => void) =>
  // Several can be waiting at once, so each says which unit it brings back.
  undoToast(id, `${unit} deleted`, `Undo deleting ${unit}`, onUndo)

/** Says what just changed, with a way back that closes the message. */
export function undoToast(
  id: string,
  message: string,
  undoLabel: string,
  onUndo: () => void,
  /** Where it shows on every screen, for a message whose usual place would cover what it is about. */
  position?: 'bottom-center',
) {
  toast(message, {
    id,
    position,
    duration: 10_000,
    // The app's own type, and no taller than its button needs.
    className: 'py-2! pr-2! font-sans text-sm!',
    action: (
      <Button
        variant="outline"
        className="ml-auto max-sm:h-11 max-sm:px-3.5"
        aria-label={undoLabel}
        onClick={() => {
          toast.dismiss(id)
          onUndo()
        }}
      >
        <Undo2 /> Undo
      </Button>
    ),
  })
}
