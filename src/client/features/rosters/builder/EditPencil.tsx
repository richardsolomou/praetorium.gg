import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/**
 * A small pencil beside something Read only shows, such as a unit's model count or its loadout, that switches the
 * list to Edit where the player can change it.
 */
export function EditPencil({ label, tooltip, onClick }: { label: string; tooltip: string; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button size="icon-xs" variant="ghost" aria-label={label} onClick={onClick} />}>
        <Pencil aria-hidden />
      </TooltipTrigger>
      <TooltipContent role="tooltip" side="bottom">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}
