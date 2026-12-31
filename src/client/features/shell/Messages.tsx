import { Toaster } from '@/components/ui/sonner'
import { useSheetOpen } from '../../components/openSheets'

/** On a phone, messages show over the page's foot, or at the top while a sheet is open, whose controls are at its foot. */
export function Messages({ phone }: { phone: boolean }) {
  const sheet = useSheetOpen()
  return (
    <Toaster
      theme="dark"
      position={phone && !sheet ? 'bottom-center' : 'top-center'}
      offset={{ bottom: 'var(--toast-bottom)' }}
      mobileOffset={{ top: 'calc(var(--dialog-inset-top) + 0.5rem)', bottom: 'var(--toast-bottom)' }}
      containerAriaLabel="Messages"
    />
  )
}
