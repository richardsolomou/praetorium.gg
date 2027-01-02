import type { ContextMenu as ContextMenuPrimitive } from '@base-ui/react/context-menu'
import type { Menu as MenuPrimitive } from '@base-ui/react/menu'
import type { ComponentProps, ReactNode } from 'react'
import {
  ContextMenu as UiContextMenu,
  ContextMenuContent as UiContextMenuContent,
  ContextMenuItem as UiContextMenuItem,
} from '@/components/ui/context-menu'
import {
  DropdownMenu as UiDropdownMenu,
  DropdownMenuCheckboxItem as UiDropdownMenuCheckboxItem,
  DropdownMenuContent as UiDropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem as UiDropdownMenuItem,
  DropdownMenuLabel as UiDropdownMenuLabel,
  DropdownMenuRadioItem as UiDropdownMenuRadioItem,
  DropdownMenuSub as UiDropdownMenuSub,
  DropdownMenuSubContent as UiDropdownMenuSubContent,
  DropdownMenuSubTrigger as UiDropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { requestNativeHaptic } from '../nativeBridge'
import { useAnchoredRoot } from './Dialog'
import { fadeY } from '../scrollEdges'

export { ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
export { DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

/** Large enough to press where the pointer is a finger. */
export const TOUCH_ROW = 'pointer-coarse:py-2 pointer-coarse:text-base'
const ROW = `gap-2 px-2 ${TOUCH_ROW}`
const CHECK_ROW = `gap-2 pl-2 ${TOUCH_ROW}`

type MenuProps = Pick<ComponentProps<typeof UiDropdownMenu>, 'open' | 'defaultOpen' | 'onOpenChange' | 'disabled'> & { children: ReactNode }

export function DropdownMenu({ open, defaultOpen, onOpenChange, ...props }: MenuProps & { handle?: MenuPrimitive.Handle<unknown> }) {
  const { root } = useAnchoredRoot<MenuPrimitive.Root.Actions, MenuPrimitive.Root.ChangeEventDetails>({ open, defaultOpen, onOpenChange })
  return <UiDropdownMenu {...props} {...root} />
}

export function ContextMenu(props: Pick<MenuProps, 'disabled' | 'children'>) {
  const { root } = useAnchoredRoot<ContextMenuPrimitive.Root.Actions, ContextMenuPrimitive.Root.ChangeEventDetails>({
    onOpenChange: (next, details) => {
      if (next && !details.isCanceled) requestNativeHaptic('light')
    },
  })
  return <UiContextMenu {...props} {...root} />
}

type ContentProps = { className?: string; children: ReactNode }

/** The frame holds still while what is inside scrolls, so its edge can fade without the menu's own background. */
const MENU_FRAME = 'flex flex-col overflow-hidden p-0'
const MenuScroller = ({ children }: { children: ReactNode }) => (
  <div ref={fadeY} className="min-h-0 flex-auto overflow-x-hidden overflow-y-auto p-1">
    {children}
  </div>
)

export const ContextMenuContent = ({ className, children, ...props }: ComponentProps<typeof UiContextMenuContent>) => (
  <UiContextMenuContent {...props} className={cn(className, MENU_FRAME)}>
    <MenuScroller>{children}</MenuScroller>
  </UiContextMenuContent>
)

export function DropdownMenuContent({
  uncaptured,
  className,
  children,
  ...props
}: ContentProps & {
  /** Keeps it, which opens outside the page, out of session recordings. */
  uncaptured?: boolean
} & Pick<ComponentProps<typeof UiDropdownMenuContent>, 'align' | 'side'>) {
  return (
    <UiDropdownMenuContent
      {...props}
      className={cn('w-max max-w-(--available-width)', uncaptured && 'ph-no-capture', className, MENU_FRAME)}
    >
      <MenuScroller>{children}</MenuScroller>
    </UiDropdownMenuContent>
  )
}

type RowProps<Props> = Omit<Props, 'className'> & { className?: string }

export const DropdownMenuItem = ({ className, ...props }: RowProps<ComponentProps<typeof UiDropdownMenuItem>>) => (
  <UiDropdownMenuItem className={cn(ROW, className)} {...props} />
)

export const ContextMenuItem = ({ className, ...props }: RowProps<ComponentProps<typeof UiContextMenuItem>>) => (
  <UiContextMenuItem className={cn(ROW, className)} {...props} />
)

export const DropdownMenuCheckboxItem = ({ className, ...props }: RowProps<ComponentProps<typeof UiDropdownMenuCheckboxItem>>) => (
  <UiDropdownMenuCheckboxItem className={cn(CHECK_ROW, className)} {...props} />
)

export const DropdownMenuRadioItem = ({ className, ...props }: RowProps<ComponentProps<typeof UiDropdownMenuRadioItem>>) => (
  <UiDropdownMenuRadioItem className={cn(CHECK_ROW, className)} {...props} />
)

export const DropdownMenuLabel = ({ className, children }: ContentProps) => (
  <UiDropdownMenuLabel className={cn('eyebrow px-2 text-faint', className)}>{children}</UiDropdownMenuLabel>
)

export const DropdownMenuSub = ({ label, className, children }: { label: ReactNode } & ContentProps) => (
  <UiDropdownMenuSub>
    <UiDropdownMenuSubTrigger className={ROW}>{label}</UiDropdownMenuSubTrigger>
    <UiDropdownMenuSubContent className={className}>{children}</UiDropdownMenuSubContent>
  </UiDropdownMenuSub>
)

/** The heading divides it from the group above, so no separator goes between them. */
export function MenuSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenuGroup className="not-first:mt-1.5">
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      {children}
    </DropdownMenuGroup>
  )
}
