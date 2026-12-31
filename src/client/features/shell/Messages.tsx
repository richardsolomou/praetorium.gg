import { useState } from 'react'
import { useSonner } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { useSheetOpen } from '../../components/openSheets'

/**
 * On a phone, messages show over the page's foot, or at the top while a sheet is open, whose controls are at its foot. One shown there
 * stays there once the sheet closes, as closing it is often what the message is about.
 */
export function Messages({ phone }: { phone: boolean }) {
  const sheet = useSheetOpen()
  const { toasts } = useSonner()
  const [held, setHeld] = useState(false)
  const top = sheet || (held && toasts.length > 0)
  if (top !== held) setHeld(top)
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
