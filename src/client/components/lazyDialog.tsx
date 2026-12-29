import { posthog } from 'posthog-js'
import { type ComponentType, createElement, useEffect, useState } from 'react'
import { type useRouter } from '@tanstack/react-router'
import { toast } from 'sonner'
import { Skeleton } from '@/components/ui/skeleton'
import { isModuleLoadFailure } from '../networkErrors'
import { afterInitialScreen } from '../offline/background'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from './Dialog'

/** A dialog no page waits for: it stands empty while its code downloads, and a failed download closes it until the next press. */
export function lazyDialog<Props extends { onClose: () => void }>(
  load: () => Promise<ComponentType<Props>>,
  {
    title,
    loading,
    failed,
    shown = () => true,
  }: {
    title: (props: Props) => string
    loading: string
    failed: string
    /** For a dialog that stays drawn while closed. */
    shown?: (props: Props) => boolean
  },
) {
  let loaded: ComponentType<Props> | undefined
  const warm = () =>
    void load().then(
      (dialog) => (loaded = dialog),
      () => {},
    )

  /** Once the first screen rests, so a connection lost later still finds it in memory. */
  const preload = (router: ReturnType<typeof useRouter>) => afterInitialScreen(router, warm)

  function LazyDialog(props: Props) {
    const { onClose } = props
    const open = shown(props)
    const [Loaded, setLoaded] = useState(() => loaded)
    const [failure, setFailure] = useState<{ error: unknown }>()
    useEffect(() => {
      if (Loaded || !open) return
      let waiting = true
      load().then(
        (dialog) => {
          loaded = dialog
          if (waiting) setLoaded(() => dialog)
        },
        (error: unknown) => {
          if (!waiting) return
          if (!isModuleLoadFailure(error)) return setFailure({ error })
          posthog.captureException(error, { operation: 'lazy_part', failure_kind: 'module_load', $exception_fingerprint: 'lazy-part-load' })
          toast.error(failed)
          onClose()
        },
      )
      return () => {
        waiting = false
      }
    }, [Loaded, onClose, open])
    // Anything but a failed download is a fault in the code, for the page's error boundary.
    if (failure) throw failure.error
    if (Loaded) return createElement(Loaded, props)
    return (
      <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
        <DialogContent size="md" fill>
          <DialogHeader>
            <DialogTitle>{title(props)}</DialogTitle>
          </DialogHeader>
          <DialogBody aria-busy>
            <output className="sr-only">{loading}</output>
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </DialogBody>
        </DialogContent>
      </Dialog>
    )
  }

  return { warm, preload, LazyDialog }
}
