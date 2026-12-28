import { XIcon } from 'lucide-react'
import { createContext, useContext, type ComponentProps, type CSSProperties, type ReactNode } from 'react'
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
import { useBackCloses, type BackCloses } from '../dialogHistory'
import { useMediaQuery } from '../useMediaQuery'
import { Drawer, DrawerContent, DrawerVirtualKeyboardProvider } from './Drawer'

export { DialogClose, DialogDescription, DialogTrigger } from '@/components/ui/dialog'

type Sheet = 'fit' | 'tall'
const SheetContext = createContext<Sheet | null>(null)

/** Lifts a sheet over a phone's keyboard, which leaves it at most the screen above. */
const SHEET_STYLE = {
  bottom: 'var(--drawer-keyboard-inset, 0px)',
  '--drawer-content-max-height': 'min(90dvh, calc(100dvh - var(--drawer-keyboard-inset, 0px) - 2rem))',
} as CSSProperties
const TALL_SHEET_STYLE = { ...SHEET_STYLE, '--drawer-content-height': '90dvh' } as CSSProperties

/**
 * With `sheet`, a phone shows it as a sheet that swipes down to close: as tall as what it holds, or of one height (`tall`)
 * where a choice brings more fields, so it neither resizes nor moves what was being read.
 */
export function Dialog({ sheet, ...props }: ComponentProps<typeof PlainDialog> & { sheet?: Sheet }) {
  // The width below which `src/styles.css` fills the screen with a dialog.
  const compact = useMediaQuery('(max-width: 859px)')
  if (!sheet || !compact) return <PlainDialog {...props} />
  const { onOpenChange, onOpenChangeComplete, open, defaultOpen, history, onBack, children } = props
  return (
    <SheetContext value={sheet}>
      <Drawer
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={onOpenChange as ComponentProps<typeof Drawer>['onOpenChange']}
        onOpenChangeComplete={onOpenChangeComplete}
        history={history}
        onBack={onBack}
        showSwipeHandle
      >
        <DrawerVirtualKeyboardProvider>{children as ReactNode}</DrawerVirtualKeyboardProvider>
      </Drawer>
    </SheetContext>
  )
}

function PlainDialog({ history, onBack, open, defaultOpen, onOpenChange, ...props }: ComponentProps<typeof GeneratedDialog> & BackCloses) {
  return <GeneratedDialog {...props} {...useBackCloses({ history, onBack, open, defaultOpen, onOpenChange })} />
}

const SIZES = {
  sm: 'sm:max-w-lg',
  md: 'sm:max-w-3xl',
  lg: 'sm:max-w-[min(64rem,calc(100%-2rem))]',
}

/** Room the header leaves for zero, one or two header buttons. */
const ACTIONS_INSET = ['[--dialog-actions:1rem]', '[--dialog-actions:3rem]', '[--dialog-actions:5.5rem]']

/**
 * Compact screens show it full screen (`src/styles.css` owns that geometry) unless `fit`; `fill` holds the full height
 * on wide screens for a body with its own scrolling regions.
 */
export function DialogContent({
  size = 'sm',
  fill = false,
  fit = false,
  actions,
  showCloseButton = true,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof GeneratedDialogContent>, 'render'> & {
  size?: keyof typeof SIZES
  fill?: boolean
  fit?: boolean
  actions?: ReactNode
}) {
  const sheet = useContext(SheetContext)
  if (sheet)
    return (
      <DrawerContent
        {...props}
        className={cn('border-edge bg-panel text-bone **:data-[slot=drawer-swipe-handle]:after:bg-faint', className)}
        style={sheet === 'tall' ? TALL_SHEET_STYLE : SHEET_STYLE}
      >
        <SheetContext value={null}>
          <div className="flex min-h-0 flex-1 flex-col select-text pb-[env(safe-area-inset-bottom)] [--dialog-actions:1rem]">
            {children}
            {/* Swiping, the page behind and Back close a sheet; this is for a screen reader or keyboard. */}
            {showCloseButton ? <DialogClose className="sr-only">Close</DialogClose> : null}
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
            <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label="Close" />}>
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

/** Names its padding as `--gutter`, so a `phone-bleed` list inside runs to the dialog's own edges, not the screen's. */
export function DialogBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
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
