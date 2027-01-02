import type { Menu } from '@base-ui/react/menu'
import { createContext, useContext, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useBackCloses } from '../dialogHistory'
import { requestNativeMenu, useNativeMenus } from '../nativeBridge'
import { useOpenedOnPhone } from './Dialog'
import { readNativeMenu } from './nativeMenuRows'
import { triggerLabel, type OpenChangeDetails } from './TriggeredSheet'

/** A choice closes the menu by itself, with nothing left to cancel. */
const CLOSED: OpenChangeDetails = { isCanceled: false, cancel: () => undefined, allowPropagation: () => undefined }

type Anchor = { x: number; y: number; width: number; height: number }

export type NativePicker = {
  open: boolean
  /** The name of what it acts on. */
  title: () => string | undefined
  /** What was pressed, or null where it was opened some other way. */
  anchor: () => Anchor | null
  close: () => void
  /** Leaves it to the page's own menu until it closes. */
  refuse: () => void
}

export type MenuRootOptions = {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean, details: OpenChangeDetails) => void
  /** The element whose name says what the menu acts on, where that is not what was pressed. */
  about?: () => Element | null
  /** What its rows say changes while it is open, which the phone's own menu can't follow. */
  live?: boolean
}

/**
 * The root of a Base UI menu or select that an app opens as the phone's own. Its root then stays closed and only reports
 * that its trigger was pressed or held, so the trigger keeps everything it does. On any phone, Back closes the page's.
 */
export function useMenuRoot({ open, defaultOpen = false, onOpenChange, about, live = false }: MenuRootOptions) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen)
  const [refused, setRefused] = useState(false)
  const pressed = useRef<{ element?: Element | null; point?: Anchor }>({})
  const shown = open ?? ownOpen
  if (!shown && refused) setRefused(false)
  const phone = useOpenedOnPhone(shown)
  const native = useNativeMenus() && phone && !live && !refused
  const change = (next: boolean, details: OpenChangeDetails) => {
    if (next) {
      // A held press names no trigger of its own.
      const target = details.event?.target
      const held = target instanceof Element ? target.closest('[data-slot="context-menu-trigger"]') : null
      pressed.current = details.trigger
        ? { element: details.trigger }
        : { element: held, point: held ? pressPoint(details.event) : undefined }
    }
    onOpenChange?.(next, details)
    if (!details.isCanceled) setOwnOpen(next)
  }
  const root = useBackCloses<Menu.Root.Actions, OpenChangeDetails>({ open: shown && !native, history: phone, onOpenChange: change })
  const picker: NativePicker | null = native
    ? {
        open: shown,
        title: () => {
          const named = about?.() ?? pressed.current.element
          return named ? triggerLabel(named) : undefined
        },
        anchor: () => {
          const { element, point } = pressed.current
          if (point) return point
          if (!element?.isConnected) return null
          const { x, y, width, height } = element.getBoundingClientRect()
          return { x, y, width, height }
        },
        close: () => change(false, CLOSED),
        refuse: () => setRefused(true),
      }
    : null
  return { picker, root }
}

function pressPoint(event: Event | undefined): Anchor | undefined {
  const at = event && 'touches' in event ? (event as TouchEvent).touches[0] : (event as MouseEvent | undefined)
  return at && Number.isFinite(at.clientX) ? { x: at.clientX, y: at.clientY, width: 0, height: 0 } : undefined
}

const NativeRows = createContext(false)

/** Whether the rows this is called from are only read for the phone's own menu. */
export const useInNativeMenu = () => useContext(NativeRows)

/**
 * The phone's own menu for the rows it is given, which are drawn unseen so that a choice presses the row itself. `titled`
 * says what it acts on, for one that opens away from a button that does.
 */
export function NativeMenu({ picker, titled = false, children }: { picker: NativePicker; titled?: boolean; children: ReactNode }) {
  if (!picker.open) return null
  return createPortal(
    <UnseenRows picker={picker} titled={titled}>
      {children}
    </UnseenRows>,
    document.body,
  )
}

function UnseenRows({ picker, titled, children }: { picker: NativePicker; titled: boolean; children: ReactNode }) {
  const rows = useRef<HTMLDivElement>(null)
  const asked = useRef(false)
  const show = useEffectEvent(async () => {
    const anchor = picker.anchor()
    const title = titled ? picker.title() : undefined
    const read = rows.current && anchor ? await readNativeMenu(rows.current) : null
    if (!anchor || !read) return picker.refuse()
    const answer = await requestNativeMenu({ anchor, sections: read.sections, ...(title ? { title } : {}) })
    if (answer.status === 'unavailable') return picker.refuse()
    if (answer.status === 'chosen') read.elements[answer.row]?.click()
    picker.close()
  })
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    void show()
  }, [])
  return (
    // What a screen reader skips, such as a picture's initials, is no part of what a row says.
    <div ref={rows} inert className="ph-no-capture pointer-events-none fixed top-0 left-0 w-80 opacity-0 [&_[aria-hidden]]:hidden">
      <NativeRows value={true}>{children}</NativeRows>
    </div>
  )
}
