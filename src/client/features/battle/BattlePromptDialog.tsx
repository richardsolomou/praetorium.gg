import { Minus } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState, type ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, useInSheet } from '../../components/Dialog'
import { useMediaQuery } from '../../useMediaQuery'
import { PHONE } from '../shell/useCompactChrome'

type Props = Omit<ComponentProps<typeof Dialog>, 'defaultOpen' | 'modal' | 'disablePointerDismissal' | 'onOpenChange'> & {
  onOpenChange?: (open: boolean) => void
  minimizedLabel: string
  /** Left out for a prompt the battle waits on. */
  resumeLabel?: string
}

export const BattleMinimizeContext = createContext<((id: string, minimized: boolean) => number) | null>(null)
const InspectContext = createContext<{ inspect: (() => void) | null; minimizes: boolean }>({ inspect: null, minimizes: false })

export function BattlePromptDialog({ children, open, onOpenChange, minimizedLabel, resumeLabel, ...props }: Props) {
  const phone = useMediaQuery(PHONE)
  const [internalOpen, setInternalOpen] = useState(false)
  const [inspecting, setInspecting] = useState(false)
  const [stackIndex, setStackIndex] = useState(0)
  const register = useContext(BattleMinimizeContext)
  const id = useId()
  const waiting = resumeLabel === undefined
  const inspect = useCallback(() => {
    setStackIndex(register?.(id, true) ?? 0)
    setInspecting(true)
  }, [id, register])
  const closable = open === undefined || onOpenChange !== undefined
  const minimizes = !closable || (phone && waiting)
  const context = useMemo(() => ({ inspect: register ? inspect : null, minimizes }), [minimizes, inspect, register])
  const resume = () => {
    register?.(id, false)
    setInspecting(false)
  }

  useEffect(
    () => () => {
      register?.(id, false)
    },
    [id, register],
  )

  const shown = (open ?? internalOpen) && !inspecting
  const change = (next: boolean) => {
    if (open === undefined) setInternalOpen(next)
    onOpenChange?.(next)
  }

  return (
    <>
      <InspectContext.Provider value={context}>
        <Dialog
          {...props}
          open={shown}
          // Back puts aside one that has no way to close.
          history={closable || register !== null}
          onBack={minimizes ? inspect : undefined}
          // Swiping it down puts it aside too.
          onOpenChange={(next) => (phone && minimizes && !next ? inspect() : change(next))}
        >
          {children}
        </Dialog>
      </InspectContext.Provider>
      {inspecting ? (
        <div
          data-minimized-battle-prompt
          style={{ marginBottom: `${stackIndex * 4.5}rem` }}
          className="fixed right-3 left-[calc(var(--app-chrome-left)+0.75rem)] z-50 flex items-center justify-between gap-3 rounded-lg border border-edge bg-panel p-2 shadow-xl lg:inset-x-auto lg:right-4 lg:bottom-4"
        >
          <div className="min-w-0 pl-1">
            <p className="truncate text-sm font-semibold">{minimizedLabel}</p>
            <p className="text-xs text-dim">{waiting ? 'Finish this prompt to continue' : 'Return here to continue'}</p>
          </div>
          <Button className="shrink-0" onClick={resume}>
            {resumeLabel ?? 'Return to prompt'}
          </Button>
        </div>
      ) : null}
    </>
  )
}

export function BattleDialogContent({
  children,
  minimizeDisabled = false,
  className,
  showCloseButton,
  ...props
}: ComponentProps<typeof DialogContent> & { minimizeDisabled?: boolean }) {
  const { inspect, minimizes } = useContext(InspectContext)
  if (useInSheet())
    // Swiping it down closes or minimizes it, so it needs no button for either.
    return (
      <DialogContent
        {...props}
        className={className}
        showCloseButton={minimizes || showCloseButton}
        closeLabel={minimizes ? 'Minimize dialog' : undefined}
      >
        {children}
      </DialogContent>
    )
  const actions = inspect ? (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label="Minimize dialog"
      title="Minimize dialog"
      disabled={minimizeDisabled}
      onClick={inspect}
    >
      <Minus />
    </Button>
  ) : null
  return (
    <DialogContent {...props} className={className} showCloseButton={showCloseButton} actions={actions}>
      {children}
    </DialogContent>
  )
}
