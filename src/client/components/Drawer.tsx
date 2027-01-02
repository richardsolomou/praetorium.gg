import { Drawer as DrawerPrimitive } from '@base-ui/react/drawer'
import {
  cloneElement,
  createContext,
  startTransition,
  useContext,
  useDeferredValue,
  useEffect,
  useInsertionEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { Drawer as GeneratedDrawer, DrawerContent as generatedDrawerContent } from '@/components/ui/drawer'
import { useBackCloses, type BackCloses } from '../dialogHistory'
import { registerPopupProperties } from './popupProperties'
import { useCountedSheet } from './openSheets'

export { DrawerClose, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'

export const DrawerVirtualKeyboardProvider = DrawerPrimitive.VirtualKeyboardProvider

registerPopupProperties()

type Kept = { host: HTMLElement; open: boolean; round: number }
const KeptDrawer = createContext<Kept | null>(null)

/**
 * `keep` draws the content while the drawer is closed, in an element outside the page, where neither a search, a screen
 * reader nor a selector finds it, so opening only has to show it. Each close draws it afresh, as opening does without it.
 */
export function Drawer({
  history,
  onBack,
  onFinished,
  open,
  defaultOpen,
  onOpenChange,
  onOpenChangeComplete,
  keep = false,
  ...props
}: ComponentProps<typeof GeneratedDrawer> & BackCloses & { keep?: boolean }) {
  const root: Pick<ComponentProps<typeof GeneratedDrawer>, 'open' | 'actionsRef' | 'onOpenChange'> = useBackCloses({
    history,
    onBack,
    onFinished,
    open,
    defaultOpen,
    onOpenChange,
  })
  const shown = Boolean(root.open)
  // One from the side is as tall as the screen, with no room above it for a message.
  useCountedSheet(shown && (props.swipeDirection ?? 'down') === 'down')
  const [host] = useState(() => (keep ? portalHost() : null))
  const [round, setRound] = useState(0)
  // Before the layout effects of the content, which measure it and move the focus into it.
  useInsertionEffect(() => {
    if (host && shown) document.body.append(host)
  }, [host, shown])
  useEffect(() => () => host?.remove(), [host])
  const kept = useMemo(() => host && { host, open: shown, round }, [host, round, shown])
  return (
    <KeptDrawer value={kept}>
      <GeneratedDrawer
        {...props}
        {...root}
        onOpenChangeComplete={(next) => {
          onOpenChangeComplete?.(next)
          if (next || !host) return
          host.remove()
          startTransition(() => setRound((drawn) => drawn + 1))
        }}
      />
    </KeptDrawer>
  )
}

/** Exempt from `inert`, as the portals Base UI puts in the page itself are. */
function portalHost() {
  const host = document.createElement('div')
  host.dataset.inertExempt = ''
  return host
}

export function DrawerContent({ children, ...props }: ComponentProps<typeof generatedDrawerContent>) {
  const kept = useContext(KeptDrawer)
  const content = generatedDrawerContent({
    ...props,
    children: kept ? (
      <KeptDrawer value={null}>
        <KeptContent key={kept.round} open={kept.open}>
          {children}
        </KeptContent>
      </KeptDrawer>
    ) : (
      children
    ),
  })
  return kept ? cloneElement(content, { keepMounted: true, container: kept.host }) : content
}

/** What is drawn for nobody yet follows the page's changes behind its own redraw. */
function KeptContent({ open, children }: { open: boolean; children: ReactNode }) {
  const later = useDeferredValue(children)
  return open ? children : later
}
