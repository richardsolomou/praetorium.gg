import { NotebookPen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { UNIT_NICKNAME_MAX_LENGTH, UNIT_NOTE_MAX_LENGTH } from '../../../../core/unitNotes'

type Props = {
  nickname?: string
  note?: string
  onChange: (field: 'nickname' | 'note', value: string) => void
}

/**
 * The player's own name for one unit, which every reader sees, and their private note. Few units get either, so they
 * wait behind one of the unit pane's tools rather than pushing the unit's stats down while building.
 */
export function UnitAnnotations({ nickname, note, onChange }: Props) {
  const filled = Boolean(nickname || note)
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={filled ? 'Custom name and note, filled in' : 'Custom name and note'}
                  className={`relative ${filled ? 'text-parchment' : ''}`}
                />
              }
            />
          }
        >
          <NotebookPen aria-hidden />
          {/* A dot says where to find the name or note again, since the fields stay folded away. */}
          {filled ? (
            <span aria-hidden className="absolute -top-0.5 -right-0.5 box-content size-2 rounded-full border-2 border-void bg-parchment" />
          ) : null}
        </TooltipTrigger>
        <TooltipContent role="tooltip" side="bottom">
          Custom name and note
        </TooltipContent>
      </Tooltip>
      <PopoverContent align="end" side="bottom" className="w-72 max-w-[calc(100vw-2rem)] space-y-2.5 p-3 text-bone">
        <PopoverTitle className="sr-only">Custom name and note</PopoverTitle>
        <div className="space-y-1">
          <Label htmlFor="unit-custom-name">Custom name</Label>
          <Input
            id="unit-custom-name"
            value={nickname ?? ''}
            maxLength={UNIT_NICKNAME_MAX_LENGTH}
            autoComplete="off"
            placeholder="Optional"
            onChange={(event) => onChange('nickname', event.target.value)}
          />
        </div>
        <div className="ph-no-capture space-y-1">
          <Label htmlFor="unit-note">Note</Label>
          <Textarea
            id="unit-note"
            value={note ?? ''}
            maxLength={UNIT_NOTE_MAX_LENGTH}
            rows={3}
            placeholder="Only you can see notes"
            onChange={(event) => onChange('note', event.target.value)}
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}
