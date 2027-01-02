import type { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox'
import { createContext, useCallback, useContext, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import {
  Combobox as GeneratedCombobox,
  ComboboxContent as GeneratedComboboxContent,
  ComboboxEmpty as GeneratedComboboxEmpty,
  ComboboxInput as GeneratedComboboxInput,
  ComboboxItem as GeneratedComboboxItem,
  ComboboxList as GeneratedComboboxList,
  ComboboxTrigger as GeneratedComboboxTrigger,
} from '@/components/ui/combobox'
import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogHeader, DialogTitle, useOpenedOnPhone } from './Dialog'
import { fadeY } from '../scrollEdges'

export { ComboboxCollection, ComboboxGroup, ComboboxLabel, ComboboxValue } from '@/components/ui/combobox'

export type ComboboxChangeReason =
  | ComboboxPrimitive.Root.ChangeEventReason
  | Parameters<NonNullable<ComponentProps<typeof Dialog>['onOpenChange']>>[1]['reason']

type Picker = { sheet: boolean; open: boolean; change: (open: boolean, reason: ComboboxChangeReason) => void }
const PickerContext = createContext<Picker>({ sheet: false, open: false, change: () => undefined })

/** Whether the list this is called from is shown in a sheet. */
export const useComboboxInSheet = () => useContext(PickerContext).sheet

/** A list searched as it opens: a popover, or on a phone a sheet, as a `Dialog` is. */
export function Combobox<Value, Multiple extends boolean | undefined = false>({
  defaultOpen = false,
  onOpenChange,
  children,
  ...props
}: Omit<ComboboxPrimitive.Root.Props<Value, Multiple>, 'open' | 'inline' | 'onOpenChange'> & {
  onOpenChange?: (open: boolean, reason: ComboboxChangeReason) => void
}) {
  const [open, setOpen] = useState(defaultOpen)
  const sheet = useOpenedOnPhone(open)
  const change = useCallback<Picker['change']>(
    (next, reason) => {
      setOpen(next)
      onOpenChange?.(next, reason)
    },
    [onOpenChange],
  )
  const picker = useMemo(() => ({ sheet, open, change }), [sheet, open, change])
  return (
    <GeneratedCombobox<Value, Multiple>
      {...props}
      inline={sheet}
      open={open}
      onOpenChange={(next, { reason }) => {
        // Base UI counts an inline list as always open, so its trigger only ever asks to close one.
        if (!sheet || reason !== 'trigger-press') change(next, reason)
      }}
    >
      <PickerContext value={picker}>{children}</PickerContext>
    </GeneratedCombobox>
  )
}

export function ComboboxTrigger(props: Omit<ComponentProps<typeof GeneratedComboboxTrigger>, 'onClick'>) {
  const { sheet, change } = useContext(PickerContext)
  return <GeneratedComboboxTrigger {...props} onClick={sheet ? () => change(true, 'trigger-press') : undefined} />
}

/** `title` heads the sheet, which holds one height where `long`, so a search that narrows the list doesn't move it. */
export function ComboboxContent({
  title,
  long = false,
  className,
  children,
  ...props
}: ComponentProps<typeof GeneratedComboboxContent> & { title: string; long?: boolean; children: ReactNode }) {
  const { sheet, open, change } = useContext(PickerContext)
  if (!sheet)
    return (
      <GeneratedComboboxContent {...props} className={cn('transition-none', className)}>
        {children}
      </GeneratedComboboxContent>
    )
  return (
    <Dialog open={open} onOpenChange={(next, { reason }) => change(next, reason)} sheet={long ? 'tall' : 'fit'}>
      <DialogContent>
        <DialogHeader className="border-b-0 pb-0">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

export function ComboboxInput(props: Omit<ComponentProps<typeof GeneratedComboboxInput>, 'className' | 'showTrigger'>) {
  return <GeneratedComboboxInput {...props} showTrigger={false} className={cn(useComboboxInSheet() && 'mx-4 mt-3 mb-2 h-11 shrink-0')} />
}

/** What stays above the list as it scrolls. */
export function ComboboxAside({ children }: { children: ReactNode }) {
  return useComboboxInSheet() ? <div className="shrink-0 border-b border-edge px-1.5 *:border-b-0">{children}</div> : children
}

export function ComboboxEmpty(props: Omit<ComponentProps<typeof GeneratedComboboxEmpty>, 'className'>) {
  return <GeneratedComboboxEmpty {...props} className={cn('text-dim', useComboboxInSheet() && 'flex py-4 empty:hidden')} />
}

export function ComboboxList({ className, ...props }: ComponentProps<typeof GeneratedComboboxList>) {
  return (
    <GeneratedComboboxList
      ref={fadeY}
      {...props}
      className={cn(useComboboxInSheet() && 'max-h-none min-h-0 flex-auto px-2.5 data-empty:flex-none', className)}
    />
  )
}

export function ComboboxItem({ className, ...props }: ComponentProps<typeof GeneratedComboboxItem>) {
  return (
    <GeneratedComboboxItem {...props} className={cn('data-highlighted:bg-edge', useComboboxInSheet() && 'min-h-11 text-base', className)} />
  )
}
