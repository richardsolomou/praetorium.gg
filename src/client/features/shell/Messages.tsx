import { useState } from 'react'
import { useSonner } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { useSheetOpen } from '../../components/openSheets'

/**
 * On a phone, messages show over the page's foot, or at the top while a sheet is open, whose controls are at its foot. Moving one starts
 * its time again, so while one is counting down they all stay where it appeared.
 */
export function Messages({ phone }: { phone: boolean }) {
  const sheet = useSheetOpen()
  const { toasts } = useSonner()
  const [top, setTop] = useState(sheet)
  if (top !== sheet && toasts.every((message) => message.duration === Infinity)) setTop(sheet)
  return (
    <Toaster
      theme="dark"
      position={phone && !top ? 'bottom-center' : 'top-center'}
      offset={{ bottom: 'var(--toast-bottom)' }}
      mobileOffset={{ top: 'calc(var(--dialog-inset-top) + 0.5rem)', bottom: 'var(--toast-bottom)' }}
      containerAriaLabel="Messages"
    />
  )
}
