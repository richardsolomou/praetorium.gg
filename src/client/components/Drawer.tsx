import { Drawer as DrawerPrimitive } from '@base-ui/react/drawer'
import type { ComponentProps } from 'react'
import { Drawer as GeneratedDrawer } from '@/components/ui/drawer'
import { useBackCloses, type BackCloses } from '../dialogHistory'
import { useCountedSheet } from './openSheets'

export {
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer'

export const DrawerVirtualKeyboardProvider = DrawerPrimitive.VirtualKeyboardProvider

export function Drawer({
  history,
  onBack,
  onFinished,
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: ComponentProps<typeof GeneratedDrawer> & BackCloses) {
  const root: Pick<ComponentProps<typeof GeneratedDrawer>, 'open' | 'actionsRef' | 'onOpenChange'> = useBackCloses({
    history,
    onBack,
    onFinished,
    open,
    defaultOpen,
    onOpenChange,
  })
  // One from the side is as tall as the screen, with no room above it for a message.
  useCountedSheet(Boolean(root.open) && (props.swipeDirection ?? 'down') === 'down')
  return <GeneratedDrawer {...props} {...root} />
}
