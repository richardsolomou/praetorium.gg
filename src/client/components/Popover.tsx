import type { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react'
import {
  Popover as UiPopover,
  PopoverContent as UiPopoverContent,
  PopoverDescription as UiPopoverDescription,
  PopoverTitle as UiPopoverTitle,
} from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { useBackCloses } from '../dialogHistory'
import { DialogDescription, DialogTitle, useOpenedOnPhone } from './Dialog'
import { TriggeredSheet, useSheetPicker, type SheetPicker } from './TriggeredSheet'

export { PopoverTrigger } from '@/components/ui/popover'

const PopoverContext = createContext<SheetPicker | null>(null)
const usePopoverSheet = () => {
  const picker = useContext(PopoverContext)
  return picker?.sheet ? picker : null
}

type PopoverProps = Parameters<typeof useSheetPicker>[0] & { children: ReactNode }

/** What doesn't warrant a dialog, beside what opened it. `sheet` is for one a phone has no room for there, or that is typed in. */
export const Popover = ({ sheet = false, ...props }: PopoverProps & { sheet?: boolean }) =>
  sheet ? <SheetPopover {...props} /> : <AnchoredPopover {...props} />

function AnchoredPopover({ open, defaultOpen = false, onOpenChange, children }: PopoverProps) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen)
  const shown = open ?? ownOpen
  const phone = useOpenedOnPhone(shown)
  const root = useBackCloses<PopoverPrimitive.Root.Actions, PopoverPrimitive.Root.ChangeEventDetails>({
    open: shown,
    history: phone,
    onOpenChange: (next, details) => {
      onOpenChange?.(next, details)
      if (!details.isCanceled) setOwnOpen(next)
    },
  })
  // So that a tap meant to close it presses nothing beneath.
  return (
    <UiPopover {...root} modal={phone}>
      {children}
    </UiPopover>
  )
}

function SheetPopover({ children, ...props }: PopoverProps) {
  const { picker, root } = useSheetPicker(props)
  return (
    <UiPopover {...root}>
      <PopoverContext value={picker}>{children}</PopoverContext>
    </UiPopover>
  )
}

export function PopoverContent({
  className,
  children,
  side,
  sideOffset,
  align,
  alignOffset,
  anchor,
  initialFocus,
  finalFocus,
  'aria-label': label,
}: Pick<ComponentProps<typeof UiPopoverContent>, 'side' | 'sideOffset' | 'align' | 'alignOffset' | 'anchor' | 'aria-label' | 'children'> & {
  className?: string
  initialFocus?: false
  finalFocus?: false
}) {
  const sheet = usePopoverSheet()
  if (!sheet)
    return (
      <UiPopoverContent {...{ className, side, sideOffset, align, alignOffset, anchor, initialFocus, finalFocus }} aria-label={label}>
        {children}
      </UiPopoverContent>
    )
  return (
    <TriggeredSheet picker={sheet} aria-label={label ?? sheet.title} initialFocus={initialFocus} finalFocus={finalFocus}>
      <div
        className={cn(
          'flex flex-col gap-2.5 p-4 text-sm',
          className,
          'max-h-none min-h-0 w-full max-w-none min-w-0 flex-auto overflow-y-auto overscroll-contain rounded-none border-0',
        )}
      >
        {children}
      </div>
    </TriggeredSheet>
  )
}

/** A sheet always shows its title, as it no longer sits beside what it is about. */
export function PopoverTitle({ className, ...props }: { className?: string; children: ReactNode }) {
  if (usePopoverSheet()) return <DialogTitle {...props} />
  return <UiPopoverTitle className={className} {...props} />
}

export function PopoverDescription(props: { children: ReactNode }) {
  return usePopoverSheet() ? <DialogDescription {...props} /> : <UiPopoverDescription {...props} />
}
