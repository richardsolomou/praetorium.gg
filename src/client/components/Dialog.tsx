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
import { Drawer, DrawerContent } from './Drawer'

export { DialogClose, DialogDescription, DialogTrigger } from '@/components/ui/dialog'

const SheetContext = createContext(false)

/**
 * With `sheet`, a compact screen shows it as a sheet of one height, swiped down to close, so a choice that brings more
 * fields neither resizes it nor moves what was being read.
 */
export function Dialog({ sheet = false, ...props }: ComponentProps<typeof PlainDialog> & { sheet?: boolean }) {
  // The width below which `src/styles.css` fills the screen with a dialog.
  const compact = useMediaQuery('(max-width: 859px)')
  if (!sheet || !compact) return <PlainDialog {...props} />
  const { open, onOpenChange, children, history, onBack } = props
  return (
    <SheetContext value>
      <Drawer
        open={open}
        onOpenChange={onOpenChange as ComponentProps<typeof Drawer>['onOpenChange']}
        history={history}
        onBack={onBack}
        showSwipeHandle
      >
        {children as ReactNode}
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
}: ComponentProps<typeof GeneratedDialogContent> & {
  size?: keyof typeof SIZES
  fill?: boolean
  fit?: boolean
  actions?: ReactNode
}) {
  if (useContext(SheetContext))
    return (
      <DrawerContent
        aria-busy={props['aria-busy']}
        className="border-edge bg-panel text-bone **:data-[slot=drawer-swipe-handle]:after:bg-faint"
        style={{ '--drawer-content-height': '90dvh', '--drawer-content-max-height': 'none' } as CSSProperties}
      >
        <SheetContext value={false}>
          <div className="flex min-h-0 flex-1 flex-col pb-[env(safe-area-inset-bottom)] [--dialog-actions:1rem]">{children}</div>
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
