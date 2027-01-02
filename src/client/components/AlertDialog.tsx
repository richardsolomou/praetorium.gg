import type { ComponentProps } from 'react'
import { AlertDialog as GeneratedAlertDialog, AlertDialogContent as GeneratedAlertDialogContent } from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'
import { useBackCloses } from '../dialogHistory'
import { DialogContent, SheetOrDialog, useInSheet } from './Dialog'
import { fadeY } from '../scrollEdges'

export {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

type Props = Pick<ComponentProps<typeof GeneratedAlertDialog>, 'open' | 'defaultOpen' | 'onOpenChange' | 'children'>

/** A phone shows it as a sheet, as it does a `Dialog`; swiping it down cancels. */
export const AlertDialog = (props: Props) => <SheetOrDialog plain={PlainAlertDialog} {...props} />

function PlainAlertDialog({ open, defaultOpen, onOpenChange, children }: Props) {
  return <GeneratedAlertDialog {...useBackCloses({ open, defaultOpen, onOpenChange })}>{children}</GeneratedAlertDialog>
}

export function AlertDialogContent({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof GeneratedAlertDialogContent>, 'render' | 'size'>) {
  if (!useInSheet())
    return (
      <GeneratedAlertDialogContent {...props} className={className}>
        {children}
      </GeneratedAlertDialogContent>
    )
  return (
    <DialogContent {...props} role="alertdialog">
      <div
        ref={fadeY}
        className={cn(
          'grid min-h-0 gap-4 overflow-y-auto overscroll-contain p-4 **:data-[slot=alert-dialog-footer]:rounded-none **:data-[slot=alert-dialog-header]:place-items-start **:data-[slot=alert-dialog-header]:text-left **:data-[slot=alert-dialog-title]:text-xl',
          className,
        )}
      >
        {children}
      </div>
    </DialogContent>
  )
}
