import { useState, type ComponentProps, type ReactNode } from 'react'
import { Dialog, DialogContent, useOpenedOnPhone } from './Dialog'

/** What a menu's, a select's and a popover's own change details share with a sheet's. */
export type OpenChangeDetails = {
  isCanceled: boolean
  cancel: () => void
  allowPropagation: () => void
  event?: Event
  trigger?: Element | undefined
}

/** The name of what opened something, for its title where nothing else says what it acts on. */
export function triggerLabel(trigger: Element): string {
  const labelledBy = trigger.getAttribute('aria-labelledby')?.split(' ')[0]
  const field = trigger instanceof HTMLButtonElement ? trigger.labels[0] : undefined
  const named = trigger.getAttribute('aria-label') ?? (field ?? (labelledBy ? document.getElementById(labelledBy) : null))?.textContent
  if (named) return named
  const inside = trigger.querySelector('[aria-haspopup][aria-label]')
  return inside ? triggerLabel(inside) : (trigger as HTMLElement).innerText.trim()
}

export type SheetPicker = {
  sheet: boolean
  open: boolean
  title: string
  change: (open: boolean, details: OpenChangeDetails) => void
}

/**
 * Lets a popover open as a sheet on a phone. Its own root stays closed there and only reports that its trigger was
 * pressed, so the trigger keeps everything it does.
 */
export function useSheetPicker({
  open,
  defaultOpen = false,
  onOpenChange,
}: {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean, details: OpenChangeDetails) => void
}) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen)
  const [title, setTitle] = useState('')
  const shown = open ?? ownOpen
  const sheet = useOpenedOnPhone(shown)
  const change = (next: boolean, details: OpenChangeDetails) => {
    if (next && sheet && details.trigger) setTitle(triggerLabel(details.trigger))
    onOpenChange?.(next, details)
    if (!details.isCanceled) setOwnOpen(next)
  }
  const picker: SheetPicker = { sheet, open: shown, title, change }
  return {
    picker,
    root: {
      open: shown && !sheet,
      onOpenChange: (next: boolean, details: OpenChangeDetails) => {
        if (next || !sheet) change(next, details)
      },
    },
  }
}

/** The sheet itself, which costs a closed one nothing. */
export function TriggeredSheet({
  picker,
  children,
  ...props
}: { picker: SheetPicker; children: ReactNode } & ComponentProps<typeof DialogContent>) {
  const [mounted, setMounted] = useState(picker.open)
  if (picker.open && !mounted) setMounted(true)
  if (!mounted) return null
  return (
    <Dialog open={picker.open} onOpenChange={picker.change}>
      <DialogContent {...props}>{children}</DialogContent>
    </Dialog>
  )
}
