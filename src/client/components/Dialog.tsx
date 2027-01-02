import { XIcon } from 'lucide-react'
import { createContext, useContext, useDeferredValue, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog as GeneratedDialog,
  DialogClose,
  DialogFooter as GeneratedDialogFooter,
  DialogContent as GeneratedDialogContent,
  DialogHeader as GeneratedDialogHeader,
  DialogTitle as GeneratedDialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { useBackCloses, type Actions, type BackCloses, type ChangeDetails } from '../dialogHistory'
import { useHydrated } from '../useClientValue'
import { useMediaQuery } from '../useMediaQuery'
import { Drawer, DrawerContent, DrawerVirtualKeyboardProvider } from './Drawer'
import { fadeBottom, fadeY } from '../scrollEdges'

export { DialogClose, DialogDescription, DialogTrigger } from '@/components/ui/dialog'

type Sheet = 'fit' | 'tall'
const SheetContext = createContext<Sheet | null>(null)

/** Whether the content this is called from is shown as a sheet. */
export const useInSheet = () => useContext(SheetContext) !== null

/** The width below which `src/styles.css` fills the screen with a dialog that is not a sheet. */
const PHONE = '(max-width: 859px)'

/** Whether what opens does so on a phone. Turning the phone while it is open doesn't change it, which would lose what has been entered. */
export function useOpenedOnPhone(shown: boolean) {
  const compact = useMediaQuery(PHONE)
  const [held, setHeld] = useState<boolean | null>(null)
  const hydrated = useHydrated()
  const holds = shown && hydrated ? (held ?? compact) : null
  if (holds !== held) setHeld(holds)
  return held ?? compact
}

/** The root props of what opens beside its trigger, which Back closes on a phone. */
export function useAnchoredRoot<A extends Actions, D extends ChangeDetails>({
  open,
  defaultOpen = false,
  onOpenChange,
}: {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean, details: D) => void
}) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen)
  const shown = open ?? ownOpen
  const phone = useOpenedOnPhone(shown)
  const root = useBackCloses<A, D>({
    open: shown,
    history: phone,
    onOpenChange: (next, details) => {
      onOpenChange?.(next, details)
      if (!details.isCanceled) setOwnOpen(next)
    },
  })
  return { phone, root }
}

/** Lifts a sheet over a phone's keyboard and leaves the page showing above it. */
const SHEET_STYLE = {
  bottom: 'var(--drawer-keyboard-inset, 0px)',
  '--drawer-content-max-height': 'min(90dvh, calc(100dvh - var(--drawer-keyboard-inset, 0px) - 2rem))',
} as CSSProperties
const TALL_SHEET_STYLE = { ...SHEET_STYLE, '--drawer-content-height': '90dvh' } as CSSProperties

/**
 * A phone shows it as a sheet that swipes down to close: as tall as what it holds, or of one height (`tall`) where that
 * changes while it is open, so it neither resizes nor moves what was being read. `sheet={false}` is for one that nothing
 * closes or that is not at the foot of the screen.
 */
export const Dialog = (props: SheetProps) => <SheetOrDialog plain={PlainDialog} {...props} />

type SheetProps = ComponentProps<typeof PlainDialog> & { sheet?: Sheet | false }

/** `Dialog` with what it is on a wider screen left open, as a confirmation's own root. */
export function SheetOrDialog({
  plain: Plain,
  sheet = 'fit',
  open,
  defaultOpen = false,
  onOpenChange,
  ...props
}: SheetProps & { plain: (props: ComponentProps<typeof PlainDialog>) => ReactNode }) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen)
  const shown = open ?? ownOpen
  const opensSheet = useOpenedOnPhone(shown)
  const root = {
    ...props,
    open: shown,
    onOpenChange: ((next, details) => {
      onOpenChange?.(next, details)
      if (!details.isCanceled) setOwnOpen(next)
    }) satisfies ComponentProps<typeof PlainDialog>['onOpenChange'],
  }
  if (!sheet || !opensSheet) return <Plain {...root} />
  return (
    <SheetContext value={sheet}>
      <SheetRoot {...(root as ComponentProps<typeof Drawer>)} />
    </SheetContext>
  )
}

/** Closed for its first render, as a sheet that mounts open appears rather than slides in. */
function SheetRoot({ open, children, ...props }: ComponentProps<typeof Drawer>) {
  const ready = useDeferredValue(true, false)
  return (
    <Drawer {...props} open={Boolean(open) && ready} showSwipeHandle>
      <DrawerVirtualKeyboardProvider>{children as ReactNode}</DrawerVirtualKeyboardProvider>
    </Drawer>
  )
}

function PlainDialog({ history, onBack, open, defaultOpen, onOpenChange, ...props }: ComponentProps<typeof GeneratedDialog> & BackCloses) {
  return <GeneratedDialog {...props} {...useBackCloses({ history, onBack, open, defaultOpen, onOpenChange })} />
}

const SIZES = {
  sm: 'sm:max-w-lg',
  md: 'sm:max-w-3xl',
  lg: 'sm:max-w-[min(64rem,calc(100%-2rem))]',
  /** The whole window, as a compact screen has it from `src/styles.css`. */
  full: 'inset-0 h-dvh w-full max-w-none translate-none rounded-none pt-(--dialog-inset-top) pb-[env(safe-area-inset-bottom)] sm:max-h-none sm:max-w-none',
}

/** Room the header leaves for zero, one or two header buttons. */
const ACTIONS_INSET = ['[--dialog-actions:1rem]', '[--dialog-actions:3rem]', '[--dialog-actions:5.5rem]']

/**
 * One that is not a sheet fills a compact screen (`src/styles.css` owns that geometry) unless `fit`; `fill` holds the full
 * height for a body with its own scrolling regions, and `hung` holds its top still where its height changes while it is open.
 */
export function DialogContent({
  size = 'sm',
  fill = false,
  fit = false,
  hung = false,
  actions,
  showCloseButton = true,
  closeLabel = 'Close',
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof GeneratedDialogContent>, 'render'> & {
  size?: keyof typeof SIZES
  fill?: boolean
  fit?: boolean
  hung?: boolean
  actions?: ReactNode
  closeLabel?: string
}) {
  const sheet = useContext(SheetContext)
  if (sheet)
    return (
      <DrawerContent
        {...props}
        className={cn('border-edge bg-panel text-bone **:data-[slot=drawer-swipe-handle]:after:bg-faint', className)}
        style={sheet === 'tall' || fill ? TALL_SHEET_STYLE : SHEET_STYLE}
      >
        <SheetContext value={null}>
          <div className={cn('flex min-h-0 flex-1 flex-col pb-[env(safe-area-inset-bottom)]', ACTIONS_INSET[Number(Boolean(actions))])}>
            {children}
            {actions ? <div className="absolute top-4 right-2 z-10 flex gap-2">{actions}</div> : null}
            {/* Over the handle, for a tap on it, a keyboard and a screen reader; a swipe can still start here. */}
            {showCloseButton ? (
              <DialogClose
                aria-label={closeLabel}
                className="absolute top-0 left-1/2 z-10 h-6 w-32 -translate-x-1/2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            ) : null}
          </div>
        </SheetContext>
      </DrawerContent>
    )
  return (
    <GeneratedDialogContent
      {...props}
      data-fit={fit || undefined}
      showCloseButton={false}
      // Clipped rather than hidden: a hidden box still scrolls on focus or scrollIntoView, shifting the header and
      // footer.
      className={cn(
        'flex flex-col gap-0 overflow-clip p-0 sm:max-h-[calc(100dvh-4rem)]',
        fill && 'sm:h-[calc(100dvh-4rem)]',
        hung && 'sm:top-8 sm:translate-y-0',
        SIZES[size],
        ACTIONS_INSET[Number(Boolean(actions)) + Number(showCloseButton)],
        className,
      )}
    >
      {children}
      {actions || showCloseButton ? (
        <div className={cn('absolute right-2 flex gap-2', fit ? 'top-2' : 'top-[calc(0.5rem+var(--dialog-inset-top))]')}>
          {actions}
          {showCloseButton ? (
            <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label={closeLabel} />}>
              <XIcon />
            </DialogClose>
          ) : null}
        </div>
      ) : null}
    </GeneratedDialogContent>
  )
}

export function DialogHeader({ className, ...props }: ComponentProps<typeof GeneratedDialogHeader>) {
  return <GeneratedDialogHeader className={cn('shrink-0 border-b border-edge py-4 pr-(--dialog-actions) pl-4', className)} {...props} />
}

const BODY_FADES = { both: fadeY, foot: fadeBottom, none: undefined }

/** Names its padding as `--gutter`, so a `phone-bleed` list inside runs to the dialog's own edges, not the screen's. */
export function DialogBody({
  fade = 'both',
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'ref'> & {
  /** `foot` where something inside sticks to the top, and `none` where something inside is pinned over the foot. */
  fade?: keyof typeof BODY_FADES
}) {
  return (
    <div
      ref={BODY_FADES[fade]}
      data-slot="dialog-body"
      className={cn(
        'grid min-h-0 min-w-0 flex-auto grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-y-auto overscroll-contain p-(--gutter) [--gutter:--spacing(4)] empty:hidden',
        className,
      )}
      {...props}
    />
  )
}

export function DialogFooter({ className, ...props }: ComponentProps<typeof GeneratedDialogFooter>) {
  return <GeneratedDialogFooter className={cn('m-0 mt-auto shrink-0', className)} {...props} />
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof GeneratedDialogTitle>) {
  return <GeneratedDialogTitle className={cn('text-xl leading-tight', className)} {...props} />
}
