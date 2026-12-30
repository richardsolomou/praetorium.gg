import type { ReactNode } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './AlertDialog'
import { Problem } from './Problem'

export function ConfirmDialog({
  open = true,
  title,
  description,
  children,
  cancel,
  confirm,
  pendingLabel,
  destructive = false,
  pending = false,
  disabled = false,
  uncaptured = false,
  error = null,
  onClose,
  onConfirm,
}: {
  open?: boolean
  title: string
  description: ReactNode
  children?: ReactNode
  cancel: string
  confirm: string
  pendingLabel?: string
  destructive?: boolean
  pending?: boolean
  /** Refuses the action without the pending state, for a precondition the dialog explains. */
  disabled?: boolean
  /** Keeps what it names, outside the page it opened from, out of session recordings. */
  uncaptured?: boolean
  error?: Error | null
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !pending && onClose()}>
      <AlertDialogContent aria-busy={pending} className={uncaptured ? 'ph-no-capture' : undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {error ? <Problem error={error} /> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{cancel}</AlertDialogCancel>
          <AlertDialogAction variant={destructive ? 'destructive' : 'default'} disabled={pending || disabled} onClick={onConfirm}>
            {pending ? (pendingLabel ?? confirm) : confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
