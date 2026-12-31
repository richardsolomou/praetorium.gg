import { Drawer as DrawerPrimitive } from '@base-ui/react/drawer'
import type { ComponentProps } from 'react'
import { Drawer as GeneratedDrawer, DrawerContent as GeneratedDrawerContent } from '@/components/ui/drawer'
import { useBackCloses, type BackCloses } from '../dialogHistory'
import { OpenSheet } from './openSheets'

export { DrawerClose, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer'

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

export function DrawerContent({ children, ...props }: ComponentProps<typeof GeneratedDrawerContent>) {
  return (
    <GeneratedDrawerContent {...props}>
      <OpenSheet />
      {children}
    </GeneratedDrawerContent>
  )
}
