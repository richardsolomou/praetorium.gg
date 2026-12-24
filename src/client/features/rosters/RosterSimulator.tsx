import { posthog } from 'posthog-js'
import { type ComponentProps, createElement, useEffect, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { toast } from 'sonner'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/Dialog'
import { isModuleLoadFailure } from '../../networkErrors'
import { afterInitialScreen } from '../../offline/background'

const load = () => import('../simulator/RosterCombatDialog').then((module) => module.RosterCombatDialog)
type CombatDialog = Awaited<ReturnType<typeof load>>
let loaded: CombatDialog | undefined
const keep = (dialog: CombatDialog) => (loaded = dialog)

/** Loads the simulator once the roster's first screen rests, so a connection lost later still finds it in memory. */
export function usePreloadedSimulator() {
  const router = useRouter()
  useEffect(() => afterInitialScreen(router, () => void load().then(keep, () => {})), [router])
}

/** The roster's combat simulator, behind a dialog of its own while its code is still on the way. */
export function RosterSimulator(props: ComponentProps<CombatDialog>) {
  const { onClose, startWithRosters } = props
  const [Simulator, setSimulator] = useState(() => loaded)
  const [failure, setFailure] = useState<{ error: unknown }>()
  useEffect(() => {
    if (Simulator) return
    let open = true
    load().then(
      (dialog) => {
        keep(dialog)
        if (open) setSimulator(() => dialog)
      },
      (error: unknown) => {
        if (!open) return
        if (!isModuleLoadFailure(error)) return setFailure({ error })
        posthog.captureException(error, { operation: 'lazy_part', failure_kind: 'module_load', $exception_fingerprint: 'lazy-part-load' })
        toast.error('The simulator could not load. Check your connection.')
        onClose()
      },
    )
    return () => {
      open = false
    }
  }, [Simulator, onClose])
  // Anything but a failed download is a fault in the code, for the page's error boundary.
  if (failure) throw failure.error
  if (Simulator) return createElement(Simulator, props)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md" fill>
        <DialogHeader>
          <DialogTitle>{startWithRosters ? 'Test targets' : 'Combat simulator'}</DialogTitle>
        </DialogHeader>
        <DialogBody aria-busy>
          <output className="sr-only">Loading the simulator…</output>
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
