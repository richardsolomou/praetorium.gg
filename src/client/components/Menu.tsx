import type { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { useRender } from '@base-ui/react/use-render'
import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from 'react'
import {
  ContextMenu as UiContextMenu,
  ContextMenuContent as UiContextMenuContent,
  ContextMenuItem as UiContextMenuItem,
  ContextMenuSeparator as UiContextMenuSeparator,
} from '@/components/ui/context-menu'
import {
  DropdownMenu as UiDropdownMenu,
  DropdownMenuCheckboxItem as UiDropdownMenuCheckboxItem,
  DropdownMenuContent as UiDropdownMenuContent,
  DropdownMenuGroup as UiDropdownMenuGroup,
  DropdownMenuItem as UiDropdownMenuItem,
  DropdownMenuLabel as UiDropdownMenuLabel,
  DropdownMenuRadioGroup as UiDropdownMenuRadioGroup,
  DropdownMenuRadioItem as UiDropdownMenuRadioItem,
  DropdownMenuSeparator as UiDropdownMenuSeparator,
  DropdownMenuSub as UiDropdownMenuSub,
  DropdownMenuSubContent as UiDropdownMenuSubContent,
  DropdownMenuSubTrigger as UiDropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { NativeMenu, useInNativeMenu, useMenuRoot, type MenuRootOptions, type NativePicker } from './NativeMenu'

export { ContextMenuTrigger } from '@/components/ui/context-menu'
export { DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

/** Large enough to press where the pointer is a finger. */
export const TOUCH_ROW = 'pointer-coarse:py-2 pointer-coarse:text-base'
const ROW = `gap-2 px-2 ${TOUCH_ROW}`
const CHECK_ROW = `gap-2 pl-2 ${TOUCH_ROW}`

const MenuContext = createContext<NativePicker | null>(null)
const RadioContext = createContext<{ value: unknown; onValueChange?: (value: never) => void } | null>(null)

type MenuProps = Pick<ComponentProps<typeof UiDropdownMenu>, 'disabled'> & MenuRootOptions & { children: ReactNode }

/** A menu beside what opened it, drawn by the phone itself where the app can. */
export function DropdownMenu({
  open,
  defaultOpen,
  onOpenChange,
  about,
  live,
  children,
  ...props
}: MenuProps & { handle?: MenuPrimitive.Handle<unknown> }) {
  const { picker, root } = useMenuRoot({ open, defaultOpen, onOpenChange, about, live })
  return (
    <UiDropdownMenu {...props} {...root}>
      <MenuContext value={picker}>{children}</MenuContext>
    </UiDropdownMenu>
  )
}

export function ContextMenu({ open, defaultOpen, onOpenChange, about, live, children, ...props }: MenuProps) {
  const { picker, root } = useMenuRoot({ open, defaultOpen, onOpenChange, about, live })
  return (
    <UiContextMenu {...props} {...root}>
      <MenuContext value={picker}>{children}</MenuContext>
    </UiContextMenu>
  )
}

type ContentProps = { className?: string; children: ReactNode }

export function DropdownMenuContent({
  uncaptured,
  className,
  children,
  ...props
}: ContentProps & {
  /** Keeps it, which opens outside the page, out of session recordings. */
  uncaptured?: boolean
} & Pick<ComponentProps<typeof UiDropdownMenuContent>, 'align' | 'side'>) {
  const picker = useContext(MenuContext)
  if (picker) return <NativeMenu picker={picker}>{children}</NativeMenu>
  return (
    <UiDropdownMenuContent {...props} className={cn('w-max max-w-(--available-width)', uncaptured && 'ph-no-capture', className)}>
      {children}
    </UiDropdownMenuContent>
  )
}

export function ContextMenuContent({ className, children }: ContentProps) {
  const picker = useContext(MenuContext)
  if (picker)
    return (
      <NativeMenu picker={picker} titled>
        {children}
      </NativeMenu>
    )
  return <UiContextMenuContent className={className}>{children}</UiContextMenuContent>
}

type RowProps<Props> = Omit<Props, 'className' | 'aria-checked'> & { className?: string }
type ItemProps = RowProps<ComponentProps<typeof UiDropdownMenuItem>>

/** What `readNativeMenu` reads a row from, and what a choice of it presses. */
export function NativeRow({
  kind = 'menuitem',
  checked,
  disabled,
  variant,
  render,
  onClick,
  children,
  'aria-label': label,
}: Pick<ItemProps, 'disabled' | 'variant' | 'render' | 'onClick' | 'children' | 'aria-label'> & {
  kind?: 'menuitem' | 'menuitemcheckbox' | 'menuitemradio'
  checked?: boolean
}) {
  return useRender({
    defaultTagName: 'button',
    render: render as useRender.RenderProp | undefined,
    props: {
      role: kind,
      'aria-label': label,
      'aria-checked': checked,
      'aria-disabled': disabled || undefined,
      ...{ 'data-variant': variant },
      onClick: onClick as ComponentProps<'button'>['onClick'],
      children,
    },
  })
}

export function DropdownMenuItem({ className, ...props }: ItemProps) {
  if (useInNativeMenu()) return <NativeRow {...props} />
  return <UiDropdownMenuItem className={cn(ROW, className)} {...props} />
}

export function ContextMenuItem({ className, ...props }: ItemProps) {
  if (useInNativeMenu()) return <NativeRow {...props} />
  return <UiContextMenuItem className={cn(ROW, className)} {...props} />
}

type CheckboxItemProps = RowProps<Omit<ComponentProps<typeof UiDropdownMenuCheckboxItem>, 'onCheckedChange'>> & {
  onCheckedChange?: (checked: boolean) => void
}

export function DropdownMenuCheckboxItem({ className, onCheckedChange, ...props }: CheckboxItemProps) {
  if (!useInNativeMenu())
    return <UiDropdownMenuCheckboxItem className={cn(CHECK_ROW, className)} onCheckedChange={onCheckedChange} {...props} />
  const { checked = false, disabled, children } = props
  return (
    <NativeRow kind="menuitemcheckbox" checked={checked} disabled={disabled} onClick={() => onCheckedChange?.(!checked)}>
      {children}
    </NativeRow>
  )
}

export function DropdownMenuRadioGroup<Value>({
  value,
  onValueChange,
  children,
}: {
  value: Value
  onValueChange: (value: Value) => void
  children: ReactNode
}) {
  const radio = useMemo(() => ({ value, onValueChange }), [value, onValueChange])
  if (useInNativeMenu()) return <RadioContext value={radio}>{children}</RadioContext>
  return (
    <UiDropdownMenuRadioGroup value={value} onValueChange={onValueChange}>
      {children}
    </UiDropdownMenuRadioGroup>
  )
}

export function DropdownMenuRadioItem({ className, ...props }: RowProps<ComponentProps<typeof UiDropdownMenuRadioItem>>) {
  const group = useContext(RadioContext)
  if (!useInNativeMenu()) return <UiDropdownMenuRadioItem className={cn(CHECK_ROW, className)} {...props} />
  const { value, disabled, children, 'aria-label': label } = props
  return (
    <NativeRow
      kind="menuitemradio"
      aria-label={label}
      checked={group?.value === value}
      disabled={disabled}
      onClick={() => group?.onValueChange?.(value as never)}
    >
      {children}
    </NativeRow>
  )
}

export function DropdownMenuGroup({ className, children }: ContentProps) {
  if (useInNativeMenu()) return <fieldset>{children}</fieldset>
  return <UiDropdownMenuGroup className={className}>{children}</UiDropdownMenuGroup>
}

export function DropdownMenuLabel({ className, children }: ContentProps) {
  if (useInNativeMenu()) return <div data-menu-label>{children}</div>
  return <UiDropdownMenuLabel className={cn('eyebrow px-2 text-faint', className)}>{children}</UiDropdownMenuLabel>
}

export const DropdownMenuSeparator = () => (useInNativeMenu() ? <hr /> : <UiDropdownMenuSeparator />)
export const ContextMenuSeparator = () => (useInNativeMenu() ? <hr /> : <UiContextMenuSeparator />)

export function DropdownMenuSub({ label, className, children }: { label: ReactNode } & ContentProps) {
  if (useInNativeMenu())
    return (
      <div data-submenu>
        <div>{label}</div>
        {children}
      </div>
    )
  return (
    <UiDropdownMenuSub>
      <UiDropdownMenuSubTrigger className={ROW}>{label}</UiDropdownMenuSubTrigger>
      <UiDropdownMenuSubContent className={className}>{children}</UiDropdownMenuSubContent>
    </UiDropdownMenuSub>
  )
}

/** The heading divides it from the group above, so no separator goes between them. */
export function MenuSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenuGroup className="not-first:mt-1.5">
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      {children}
    </DropdownMenuGroup>
  )
}
