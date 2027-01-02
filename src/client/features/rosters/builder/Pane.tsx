import { ChevronLeft, X } from 'lucide-react'
import type { CSSProperties, ReactNode, Ref } from 'react'
import {
  createContext,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerTitle } from '../../../components/Drawer'
import { afterPaint } from '../../../afterPaint'
import { useCompactChrome } from '../../shell/useCompactChrome'
import { useMediaQuery } from '../../../useMediaQuery'
import { plainDashes } from '../../../../core/text'
import { LOADOUT_INLINE } from './useRosterPanes'

/** Shows the pane at the press, ahead of the redraw of the whole roster that sets `open`. */
export type PaneHandle = { show: () => void }

type Props = {
  variant: 'picker' | 'loadout'
  handle?: Ref<PaneHandle>
  open: boolean
  /** Whether `onClose` always leaves the pane closed, so a press on its close button can hide it at once. */
  closes?: boolean
  title: string
  ariaLabel?: string
  backLabel?: string
  onClose: () => void
  actions?: ReactNode
  /** Where the pane covers the screen and a long title needs their room, `usePaneToolsFolded` tells them to fold some behind one button. */
  tools?: ReactNode
  children: ReactNode
  drawer?: boolean
  threeColumn?: boolean
  /** Customise mode is on for the unit the pane shows, which a Custom Gold edge along the pane's top says. */
  customising?: boolean
}

/** One pane moves between sidebar and overlay so controls and labels stay unique. */
const VARIANTS = {
  // Written out rather than composed: Tailwind only sees class names it can read.
  picker:
    'roster-wide:static roster-wide:z-auto roster-wide:inset-auto roster-wide:flex roster-wide:min-w-0 roster-wide:!w-full roster-wide:shrink-0 roster-wide:border-r roster-wide:border-l-0',
  loadout:
    'roster-split:static roster-split:z-auto roster-split:inset-auto roster-split:flex roster-split:min-w-0 roster-split:w-1/2 roster-split:shrink-0 roster-split:border-l roster-wide:!w-full',
} as const

const TWO_COLUMN_VARIANTS = {
  ...VARIANTS,
  loadout:
    'roster-split:static roster-split:z-auto roster-split:inset-auto roster-split:flex roster-split:min-w-0 roster-split:w-1/2 roster-split:shrink-0 roster-split:border-l',
} as const

// Drawn over the header's top rather than as a border, so turning the mode on or off moves nothing.
const CUSTOMISING_EDGE = 'before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-custom'
const CLOSERS = { picker: 'roster-wide:hidden', loadout: '' } as const
const MOBILE_LAYOUT = {
  picker: 'inset-y-0 left-0 w-[min(24rem,calc(100vw-2.5rem))] shadow-2xl',
  loadout: 'inset-0',
} as const

/** Makes everything beside the pane inert, up to the document body, and returns what restores it. */
function makeBackgroundInert(pane: HTMLElement, keepTabs: boolean) {
  const backgrounds: Array<{ element: HTMLElement; inert: boolean }> = []
  let branch = pane
  while (branch.parentElement) {
    const parent = branch.parentElement
    for (const sibling of parent.children) {
      if (sibling === branch || !(sibling instanceof HTMLElement)) continue
      // The tab bar is the one thing beside this pane that stays on screen.
      if (keepTabs && sibling.hasAttribute('data-native-app-tabs')) continue
      if (sibling.matches('[data-inert-exempt], [data-slot$="-portal"]')) continue
      backgrounds.push({ element: sibling, inert: sibling.inert })
      sibling.inert = true
    }
    if (parent === document.body) break
    branch = parent
  }
  return () => {
    for (const background of backgrounds) background.element.inert = background.inert
  }
}

export function Pane({
  variant,
  handle,
  open: settledOpen,
  closes = true,
  title,
  ariaLabel,
  backLabel,
  onClose: close,
  actions,
  tools,
  children,
  drawer = false,
  threeColumn = true,
  customising = false,
}: Props) {
  const [pressedOpen, setPressedOpen] = useState<boolean | null>(null)
  if (pressedOpen === settledOpen) setPressedOpen(null)
  const open = pressedOpen ?? settledOpen
  useImperativeHandle(handle, () => ({ show: () => setPressedOpen(true) }), [])
  const onClose = useCallback(() => {
    if (closes) setPressedOpen(false)
    close()
  }, [close, closes])
  const pane = useRef<HTMLElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLElement>(null)
  const covering = useRef(false)
  const compactLoadout = !useMediaQuery(LOADOUT_INLINE, true) && variant === 'loadout'
  /* Compact, the loadout is a screen, not a dialog: keeping `aria-modal` and a focus trap would hide tabs a thumb can reach. */
  const screen = useCompactChrome() && compactLoadout
  const { folded, header, heading, toolsRow } = useFoldedTools(compactLoadout && Boolean(tools), title)

  useEffect(() => {
    if (!open) return
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [open, onClose])

  useEffect(() => {
    const active = document.activeElement
    if (open && active instanceof HTMLElement && !pane.current?.contains(active)) returnFocus.current = active
  }, [open])

  useEffect(() => {
    const paneElement = pane.current
    const closeElement = closeButton.current
    if (!open || !compactLoadout || !paneElement) return
    covering.current = true
    const active = document.activeElement
    if (active instanceof HTMLElement && !paneElement.contains(active)) returnFocus.current = active
    const focusTarget = returnFocus.current
    // Both restyle the whole page, which nobody can see behind the pane, so the pane is painted first.
    let restoreBackground: (() => void) | undefined
    let closed = false
    void afterPaint().then(() => {
      if (closed) return
      restoreBackground = makeBackgroundInert(paneElement, screen)
      const focused = document.activeElement
      if (paneElement.contains(focused)) return
      if (!(focused instanceof HTMLElement) || !focused.closest('[role="dialog"], [role="alertdialog"]')) closeElement?.focus()
    })

    const containFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const focusable = [
        ...paneElement.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), [tabindex]:not([tabindex="-1"])'),
      ].filter((element) => element.getClientRects().length > 0)
      const first = focusable[0]
      const last = focusable.at(-1)
      if (!first || !last) return
      if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
        event.preventDefault()
        const target = event.shiftKey ? last : first
        target.focus()
      }
    }
    if (!screen) document.addEventListener('keydown', containFocus)
    return () => {
      closed = true
      covering.current = false
      document.removeEventListener('keydown', containFocus)
      // The page looks the same inert or not, so it is painted before both restyle it.
      void afterPaint().then(() => {
        restoreBackground?.()
        // A pane covering the roster again has taken the focus, or is about to.
        if (focusTarget?.isConnected && !covering.current) focusTarget.focus()
      })
    }
  }, [compactLoadout, open, screen])

  // A long name breaks at its hyphens, which VS Data can write as ones that never break, and a word too long for a
  // narrow phone's header is smaller rather than split.
  const name = plainDashes(title)
  const titleClass = `min-w-[min(100%,6rem)] flex-1 text-base leading-snug wrap-anywhere ${/[^\s-]{16}/.test(name) ? 'max-[22rem]:text-[0.8125rem]' : ''}`

  const body = (
    <>
      {/* The loadout's deeper bottom padding holds the reason its size stepper gives at the cap, which hangs under it. */}
      <div
        ref={header}
        className={`relative flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-edge px-3 pt-2 ${
          variant === 'loadout' ? 'pb-3.5 pl-12 roster-split:pl-3' : 'pb-2 pr-12'
        } ${CLOSERS[variant]} ${customising ? CUSTOMISING_EDGE : ''}`}
      >
        {drawer ? (
          <DrawerTitle ref={heading} className={titleClass}>
            {name}
          </DrawerTitle>
        ) : (
          <h2
            ref={heading}
            // Where focus goes when a control inside the pane takes itself away, such as a customisation's Done.
            data-pane-title
            tabIndex={-1}
            className={`${titleClass} outline-none`}
          >
            {name}
          </h2>
        )}
        {tools ? (
          <div ref={toolsRow} className="flex shrink-0 items-center gap-1 self-start">
            <ToolsFolded.Provider value={folded}>{tools}</ToolsFolded.Provider>
          </div>
        ) : null}
        {actions ? (
          <div
            data-pane-actions
            className={`flex min-w-0 max-w-full flex-wrap items-center justify-start gap-1 ${variant === 'loadout' ? 'flex-1 basis-full' : ''}`}
          >
            {actions}
          </div>
        ) : null}
        <Button
          ref={closeButton}
          variant="ghost"
          size="icon"
          aria-label={variant === 'loadout' ? (backLabel ?? 'Back to roster') : 'Close'}
          className={`absolute top-0.5 ${variant === 'loadout' ? 'left-0 size-11 roster-split:hidden' : 'right-2'}`}
          onClick={onClose}
        >
          {variant === 'loadout' ? <ChevronLeft className="size-5" /> : <X />}
        </Button>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </>
  )

  // What is drawn ahead behind the roster follows its changes after the roster itself.
  const later = useDeferredValue(body)

  if (drawer) {
    return (
      <Drawer keep history={false} open={open} onOpenChange={(next) => !next && onClose()} swipeDirection="left" showSwipeHandle>
        <DrawerContent
          className="border-edge bg-panel p-0 text-bone"
          style={{ '--drawer-content-width': 'min(32rem, calc(100vw - 1rem))' } as CSSProperties}
        >
          {body}
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <aside
      ref={pane}
      data-print-hide
      data-pane={variant}
      className={`min-h-0 min-w-0 max-w-full flex-col overflow-hidden overscroll-x-none border-edge bg-void [container-type:inline-size] ${(threeColumn ? VARIANTS : TWO_COLUMN_VARIANTS)[variant]} ${
        variant === 'picker' ? 'max-[1299px]:hidden' : ''
      } ${open ? `fixed z-40 flex ${MOBILE_LAYOUT[variant]}` : 'hidden'}`}
      aria-label={ariaLabel ?? title}
      role={open && compactLoadout && !screen ? 'dialog' : undefined}
      aria-modal={(open && compactLoadout && !screen) || undefined}
    >
      {open || !compactLoadout ? body : later}
    </aside>
  )
}

const ToolsFolded = createContext(false)

/** Whether the pane's tools should fold some of themselves behind one button, so a long title has room. */
export const usePaneToolsFolded = () => useContext(ToolsFolded)

/** The tools' unfolded width is kept from the last unfolded layout, since folded they take less. */
function useFoldedTools(enabled: boolean, title: string) {
  const header = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const toolsRow = useRef<HTMLDivElement>(null)
  const unfoldedWidth = useRef(0)
  // Keyed by title, so another unit's title lays out unfolded first and is measured afresh.
  const [fold, setFold] = useState({ title, folded: false })
  const folded = enabled && fold.title === title && fold.folded

  useLayoutEffect(() => {
    const headerElement = header.current
    if (!enabled || !headerElement) return
    const measure = () => {
      const headingElement = heading.current
      const toolsElement = toolsRow.current
      if (!headingElement || !toolsElement) return
      if (!folded) unfoldedWidth.current = toolsElement.offsetWidth
      const style = getComputedStyle(headerElement)
      const row = headerElement.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const gap = parseFloat(style.columnGap) || 0
      // The title's lines, end to end, are as long as the title on one line.
      const lines = document.createRange()
      lines.selectNodeContents(headingElement)
      const titleWidth = [...lines.getClientRects()].reduce((sum, line) => sum + line.width, 0)
      setFold({ title, folded: titleWidth > row - unfoldedWidth.current - gap })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(headerElement)
    return () => observer.disconnect()
  }, [enabled, title, folded])

  return { folded, header, heading, toolsRow }
}
