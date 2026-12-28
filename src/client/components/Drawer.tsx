import { Drawer as DrawerPrimitive } from '@base-ui/react/drawer'
import type { ComponentProps } from 'react'
import { Drawer as GeneratedDrawer } from '@/components/ui/drawer'
import { useBackCloses, type BackCloses } from '../dialogHistory'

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
  return <GeneratedDrawer {...props} {...useBackCloses({ history, onBack, onFinished, open, defaultOpen, onOpenChange })} />
}
