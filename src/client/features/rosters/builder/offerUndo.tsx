import { Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

/** Says a unit was deleted, with a way to put it back that closes the message. */
export function offerUndo(id: string, unit: string, onUndo: () => void) {
  toast(`${unit} deleted`, {
    id,
    duration: 10_000,
    // The app's own type, and no taller than its button needs.
    className: 'py-2! pr-2! font-sans text-sm!',
    action: (
      <Button
        variant="outline"
        className="ml-auto max-sm:h-11 max-sm:px-3.5"
        // Several can be waiting at once, so each says which unit it brings back.
        aria-label={`Undo deleting ${unit}`}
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
