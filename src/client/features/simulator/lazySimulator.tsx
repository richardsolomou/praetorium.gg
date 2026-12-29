import { posthog } from 'posthog-js'
import { type ComponentType, createElement, useEffect, useState } from 'react'
import { type useRouter } from '@tanstack/react-router'
import { toast } from 'sonner'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/Dialog'
import { isModuleLoadFailure } from '../../networkErrors'
import { afterInitialScreen } from '../../offline/background'

/** A simulator dialog that no page downloads until it is opened, or until the page's first screen rests. */
export function lazySimulator<Props extends { onClose: () => void }>(
  load: () => Promise<ComponentType<Props>>,
  title: (props: Props) => string,
) {
  let loaded: ComponentType<Props> | undefined
  const keep = (dialog: ComponentType<Props>) => (loaded = dialog)

  /** Once the first screen rests, so a connection lost later still finds it in memory. */
  const preload = (router: ReturnType<typeof useRouter>) => afterInitialScreen(router, () => void load().then(keep, () => {}))

  function LazySimulator(props: Props) {
    const { onClose } = props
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
            <DialogTitle>{title(props)}</DialogTitle>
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

  return { preload, Simulator: LazySimulator }
}
