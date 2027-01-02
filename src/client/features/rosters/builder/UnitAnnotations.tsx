import { NotebookPen } from 'lucide-react'
import type { RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { UNIT_NICKNAME_MAX_LENGTH, UNIT_NOTE_MAX_LENGTH } from '../../../../core/unitNotes'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../../components/Popover'

export type UnitAnnotationsProps = {
  nickname?: string
  note?: string
  onChange: (field: 'nickname' | 'note', value: string) => void
}

export const ANNOTATIONS_LABEL = 'Custom name and note'

/** Whether the unit has a custom name or note, which its tool marks with a dot so the player can find it again. */
export const annotated = ({ nickname, note }: Pick<UnitAnnotationsProps, 'nickname' | 'note'>) => Boolean(nickname || note)

/** The dot on whichever button the custom name and note wait behind, since the fields stay folded away. */
export function AnnotatedDot() {
  return <span aria-hidden className="absolute -top-0.5 -right-0.5 box-content size-2 rounded-full border-2 border-void bg-parchment" />
}

/** Few units have either, so they wait behind a pane tool rather than pushing the unit's stats down. */
export function UnitAnnotations(props: UnitAnnotationsProps) {
  const filled = annotated(props)
  return (
    <Popover sheet>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={filled ? `${ANNOTATIONS_LABEL}, filled in` : ANNOTATIONS_LABEL}
                  className={`relative ${filled ? 'text-parchment' : ''}`}
                />
              }
            />
          }
        >
          <NotebookPen aria-hidden />
          {filled ? <AnnotatedDot /> : null}
        </TooltipTrigger>
        <TooltipContent role="tooltip" side="bottom">
          {ANNOTATIONS_LABEL}
        </TooltipContent>
      </Tooltip>
      <UnitAnnotationFields {...props} />
    </Popover>
  )
}

export function UnitAnnotationsFromMenu({
  open,
  onOpenChange,
  anchor,
  ...props
}: UnitAnnotationsProps & { open: boolean; onOpenChange: (open: boolean) => void; anchor: RefObject<HTMLElement | null> }) {
  return (
    <Popover sheet open={open} onOpenChange={onOpenChange}>
      <UnitAnnotationFields {...props} anchor={anchor} />
    </Popover>
  )
}

function UnitAnnotationFields({ nickname, note, onChange, anchor }: UnitAnnotationsProps & { anchor?: RefObject<HTMLElement | null> }) {
  return (
    <PopoverContent align="end" side="bottom" anchor={anchor} className="w-72 max-w-[calc(100vw-2rem)] space-y-2.5 p-3 text-bone">
      <PopoverTitle className="sr-only">{ANNOTATIONS_LABEL}</PopoverTitle>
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
  )
}
