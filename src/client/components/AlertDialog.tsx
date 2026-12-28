import type { ComponentProps } from 'react'
import { AlertDialog as GeneratedAlertDialog } from '@/components/ui/alert-dialog'
import { useBackCloses } from '../dialogHistory'

export {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

export function AlertDialog({ open, defaultOpen, onOpenChange, ...props }: ComponentProps<typeof GeneratedAlertDialog>) {
  return <GeneratedAlertDialog {...props} {...useBackCloses({ open, defaultOpen, onOpenChange })} />
}
