import { useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react'
import { Dialog, DialogContent, useOpensSheet } from './Dialog'

/** What a menu's, a select's and a popover's own change details share with a sheet's. */
export type OpenChangeDetails = {
  isCanceled: boolean
  cancel: () => void
  allowPropagation: () => void
  event?: Event
  trigger?: Element | undefined
}

/** A choice closes a sheet by itself, with nothing left to cancel. */
export const CLOSED: OpenChangeDetails = { isCanceled: false, cancel: () => undefined, allowPropagation: () => undefined }

/** What opened a sheet, for its title: nothing else says what it acts on once it is no longer beside it. */
function triggerLabel(trigger: Element): string {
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
  close: () => void
  change: (open: boolean, details: OpenChangeDetails) => void
}

/**
 * Lets a Base UI menu, select or popover open as a sheet on a phone. Its own root stays closed there and only reports that
 * its trigger was pressed or held, so the trigger keeps everything it does.
 */
export function useSheetPicker({
  open,
  defaultOpen = false,
  onOpenChange,
  about,
}: {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean, details: OpenChangeDetails) => void
  /** The element whose name titles the sheet, where that is not what was pressed. */
  about?: () => Element | null
}) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen)
  const [title, setTitle] = useState('')
  const shown = open ?? ownOpen
  const sheet = useOpensSheet(shown)
  const change = (next: boolean, details: OpenChangeDetails) => {
    // A held press names no trigger of its own.
    const held = details.event?.target instanceof Element ? details.event.target.closest('[data-slot="context-menu-trigger"]') : null
    const named = next && sheet ? (about?.() ?? details.trigger ?? held) : null
    if (named) setTitle(triggerLabel(named))
    onOpenChange?.(next, details)
    if (!details.isCanceled) setOwnOpen(next)
  }
  const close = () => change(false, CLOSED)
  const picker: SheetPicker = { sheet, open: shown, title, close, change }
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

/** The sheet itself, which costs a closed one nothing: a list has one behind every row. */
export function TriggeredSheet({
  picker,
  onFinished,
  children,
  ...props
}: { picker: SheetPicker; children: ReactNode } & Pick<ComponentProps<typeof Dialog>, 'onFinished'> &
  ComponentProps<typeof DialogContent>) {
  const [mounted, setMounted] = useState(picker.open)
  if (picker.open && !mounted) setMounted(true)
  if (!mounted) return null
  return (
    <Dialog open={picker.open} onOpenChange={picker.change} onFinished={onFinished}>
      <DialogContent {...props}>{children}</DialogContent>
    </Dialog>
  )
}

/** A row of a sheet's list, large enough to press. */
export const SHEET_ROW =
  "relative flex min-h-11 w-full cursor-default items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-base outline-none select-none hover:bg-edge focus-visible:bg-edge aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
export const SHEET_ROWS = 'max-h-none min-h-0 w-full max-w-none min-w-0 overflow-y-auto overscroll-contain px-2.5 pt-1 pb-2'

/** Moves through a sheet's rows by arrow, as the list it stands in for does. */
export function moveThroughRows(event: KeyboardEvent<HTMLElement>, role: string) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  // React also bubbles here the keys pressed in a sheet opened over this one.
  if (!step || !event.currentTarget.contains(event.target as Node)) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(`[role^="${role}"]`)]
  const at = rows.indexOf(document.activeElement as HTMLElement)
  event.preventDefault()
  rows.at((at === -1 && step === -1 ? -1 : at + step) % rows.length)?.focus()
}
