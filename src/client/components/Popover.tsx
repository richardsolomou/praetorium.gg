import type { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { createContext, useContext, type ComponentProps, type ReactNode } from 'react'
import {
  Popover as UiPopover,
  PopoverContent as UiPopoverContent,
  PopoverDescription as UiPopoverDescription,
  PopoverTitle as UiPopoverTitle,
} from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { DialogDescription, DialogTitle, useAnchoredRoot } from './Dialog'
import { TriggeredSheet, useSheetPicker, type SheetPicker } from './TriggeredSheet'
import { fadeY } from '../scrollEdges'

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

function AnchoredPopover({ children, ...props }: PopoverProps) {
  const { phone, root } = useAnchoredRoot<PopoverPrimitive.Root.Actions, PopoverPrimitive.Root.ChangeEventDetails>(props)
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
  scroller,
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
  /** For one that can outgrow its height: the classes of what scrolls inside it. */
  scroller?: string
  initialFocus?: false
  finalFocus?: false
}) {
  const sheet = usePopoverSheet()
  const inside =
    scroller === undefined || sheet ? (
      children
    ) : (
      <div ref={fadeY} className={cn('flex min-h-0 flex-auto flex-col overflow-y-auto overscroll-contain', scroller)}>
        {children}
      </div>
    )
  if (!sheet)
    return (
      <UiPopoverContent
        className={cn(className, scroller !== undefined && 'overflow-hidden p-0')}
        {...{ side, sideOffset, align, alignOffset, anchor, initialFocus, finalFocus }}
        aria-label={label}
      >
        {inside}
      </UiPopoverContent>
    )
  return (
    <TriggeredSheet picker={sheet} aria-label={label ?? sheet.title} initialFocus={initialFocus} finalFocus={finalFocus}>
      <div
        ref={fadeY}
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
