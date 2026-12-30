import { mergeProps } from '@base-ui/react/merge-props'
import type { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { useRender } from '@base-ui/react/use-render'
import { CheckIcon, ChevronRightIcon } from 'lucide-react'
import { createContext, useContext, useId, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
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
import { DialogHeader, DialogTitle } from './Dialog'
import { CLOSED, moveThroughRows, SHEET_ROW, SHEET_ROWS, TriggeredSheet, useSheetPicker, type SheetPicker } from './TriggeredSheet'

export { ContextMenuTrigger } from '@/components/ui/context-menu'
export { DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

const ROW = 'gap-2 px-2'
const CHECK_ROW = 'gap-2 pl-2'

const MenuContext = createContext<SheetPicker | null>(null)
const GroupContext = createContext<string | undefined>(undefined)
const RadioContext = createContext<{ value: unknown; onValueChange?: (value: never) => void } | null>(null)

/** The menu's picker where it is shown as a sheet. */
const useMenuSheet = () => {
  const picker = useContext(MenuContext)
  return picker?.sheet ? picker : null
}

type MenuProps = Pick<ComponentProps<typeof UiDropdownMenu>, 'open' | 'defaultOpen' | 'disabled'> & {
  onOpenChange?: Parameters<typeof useSheetPicker>[0]['onOpenChange']
  children: ReactNode
} & Pick<Parameters<typeof useSheetPicker>[0], 'about'>

/** A menu beside what opened it, or on a phone a sheet with rows large enough to press. */
export function DropdownMenu({
  open,
  defaultOpen,
  onOpenChange,
  about,
  children,
  handle,
  ...props
}: MenuProps & { handle?: MenuPrimitive.Handle<unknown> }) {
  const { picker, root } = useSheetPicker({ open, defaultOpen, onOpenChange, about })
  return (
    <UiDropdownMenu {...props} {...root} handle={handle}>
      <MenuContext value={picker}>{children}</MenuContext>
    </UiDropdownMenu>
  )
}

export function ContextMenu({ open, defaultOpen, onOpenChange, about, children, ...props }: MenuProps) {
  const { picker, root } = useSheetPicker({ open, defaultOpen, onOpenChange, about })
  return (
    <UiContextMenu {...props} {...root}>
      <MenuContext value={picker}>{children}</MenuContext>
    </UiContextMenu>
  )
}

function MenuSheet({ picker, className, uncaptured, children }: { picker: SheetPicker } & ContentProps) {
  return (
    <TriggeredSheet picker={picker} onFinished={picker.close} className={uncaptured ? 'ph-no-capture' : undefined}>
      <DialogHeader className="border-b-0 pb-1">
        <DialogTitle className="text-base text-dim">{picker.title}</DialogTitle>
      </DialogHeader>
      <div
        role="menu"
        tabIndex={-1}
        aria-label={picker.title}
        className={cn(className, SHEET_ROWS)}
        onKeyDown={(event) => moveThroughRows(event, 'menuitem')}
      >
        {children}
      </div>
    </TriggeredSheet>
  )
}

type ContentProps = {
  className?: string
  /** Keeps it and its heading, which open outside the page, out of session recordings. */
  uncaptured?: boolean
  children: ReactNode
}

export function DropdownMenuContent({
  uncaptured,
  ...props
}: ContentProps & Pick<ComponentProps<typeof UiDropdownMenuContent>, 'align' | 'side'>) {
  const sheet = useMenuSheet()
  if (sheet) return <MenuSheet picker={sheet} uncaptured={uncaptured} {...props} />
  return (
    <UiDropdownMenuContent {...props} className={cn('w-max max-w-(--available-width)', uncaptured && 'ph-no-capture', props.className)} />
  )
}

export function ContextMenuContent(props: Omit<ContentProps, 'uncaptured'>) {
  const sheet = useMenuSheet()
  return sheet ? <MenuSheet picker={sheet} {...props} /> : <UiContextMenuContent {...props} />
}

type RowProps<Props> = Omit<Props, 'className' | 'aria-checked'> & { className?: string }
type ItemProps = RowProps<ComponentProps<typeof UiDropdownMenuItem>> & {
  /** It opens a dialog, which on a phone goes over the menu's sheet and leaves it there to come back to. */
  opens?: boolean
}

function SheetItem({
  picker,
  role = 'menuitem',
  'aria-checked': checked,
  opens = false,
  closeOnClick = !opens,
  disabled,
  variant = 'default',
  inset: _inset,
  render,
  className,
  onClick,
  children,
  label: _label,
  nativeButton: _nativeButton,
  ...props
}: ItemProps & { picker: SheetPicker; role?: string; 'aria-checked'?: boolean }) {
  return useRender({
    defaultTagName: 'button',
    render: render as useRender.RenderProp | undefined,
    props: mergeProps<'button'>(props as ComponentProps<'button'>, {
      ...(render ? {} : { type: 'button' }),
      role,
      'aria-checked': checked,
      'aria-disabled': disabled || undefined,
      ...{ 'data-variant': variant, 'data-disabled': disabled ? '' : undefined },
      className: cn(SHEET_ROW, checked !== undefined && 'pr-8', variant === 'destructive' && 'text-destructive', className),
      onClick: (event) => {
        if (disabled) return event.preventDefault()
        ;(onClick as ((event: unknown) => void) | undefined)?.(event)
        if (closeOnClick) picker.close()
      },
      children: (
        <>
          {children}
          {checked ? <CheckIcon className="absolute top-1/2 right-2 -translate-y-1/2" aria-hidden /> : null}
        </>
      ),
    }),
  })
}

export function DropdownMenuItem({ className, opens, ...props }: ItemProps) {
  const sheet = useMenuSheet()
  if (sheet) return <SheetItem picker={sheet} className={className} opens={opens} {...props} />
  return <UiDropdownMenuItem className={cn(ROW, className)} {...props} />
}

export function ContextMenuItem({ className, opens, ...props }: ItemProps) {
  const sheet = useMenuSheet()
  if (sheet) return <SheetItem picker={sheet} className={className} opens={opens} {...props} />
  return <UiContextMenuItem className={cn(ROW, className)} {...props} />
}

type CheckboxItemProps = RowProps<Omit<ComponentProps<typeof UiDropdownMenuCheckboxItem>, 'onCheckedChange'>> & {
  onCheckedChange?: (checked: boolean) => void
}

export function DropdownMenuCheckboxItem({ className, onCheckedChange, ...props }: CheckboxItemProps) {
  const sheet = useMenuSheet()
  if (!sheet) return <UiDropdownMenuCheckboxItem className={cn(CHECK_ROW, className)} onCheckedChange={onCheckedChange} {...props} />
  const { checked = false, ...item } = props
  return (
    <SheetItem
      closeOnClick={false}
      {...(item as ItemProps)}
      picker={sheet}
      role="menuitemcheckbox"
      aria-checked={checked}
      className={className}
      onClick={() => onCheckedChange?.(!checked)}
    />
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
  if (!useMenuSheet())
    return (
      <UiDropdownMenuRadioGroup value={value} onValueChange={onValueChange}>
        {children}
      </UiDropdownMenuRadioGroup>
    )
  return (
    <RadioContext value={radio}>
      <fieldset className="min-w-0">{children}</fieldset>
    </RadioContext>
  )
}

export function DropdownMenuRadioItem({ className, ...props }: RowProps<ComponentProps<typeof UiDropdownMenuRadioItem>>) {
  const sheet = useMenuSheet()
  const group = useContext(RadioContext)
  if (!sheet) return <UiDropdownMenuRadioItem className={cn(CHECK_ROW, className)} {...props} />
  const { value, ...item } = props
  return (
    <SheetItem
      closeOnClick={false}
      {...(item as ItemProps)}
      picker={sheet}
      role="menuitemradio"
      aria-checked={group?.value === value}
      className={className}
      onClick={() => group?.onValueChange?.(value as never)}
    />
  )
}

export function DropdownMenuGroup({ className, children }: ContentProps) {
  const sheet = useMenuSheet()
  const id = useId()
  if (!sheet) return <UiDropdownMenuGroup className={className}>{children}</UiDropdownMenuGroup>
  return (
    <GroupContext value={id}>
      <fieldset aria-labelledby={id} className={cn('min-w-0', className)}>
        {children}
      </fieldset>
    </GroupContext>
  )
}

export function DropdownMenuLabel({ className, children }: { className?: string; children: ReactNode }) {
  const sheet = useMenuSheet()
  const id = useContext(GroupContext)
  if (!sheet) return <UiDropdownMenuLabel className={cn('eyebrow px-2 text-faint', className)}>{children}</UiDropdownMenuLabel>
  return (
    <div id={id} className={cn('eyebrow px-1.5 pt-2 pb-1 text-faint', className)}>
      {children}
    </div>
  )
}

const SheetSeparator = () => <hr className="my-1 border-edge" />
export const DropdownMenuSeparator = () => (useMenuSheet() ? <SheetSeparator /> : <UiDropdownMenuSeparator />)
export const ContextMenuSeparator = () => (useMenuSheet() ? <SheetSeparator /> : <UiContextMenuSeparator />)

/** A sheet has room for a submenu's rows beneath its heading. */
export function DropdownMenuSub({ children }: { children: ReactNode }) {
  return useMenuSheet() ? <DropdownMenuGroup>{children}</DropdownMenuGroup> : <UiDropdownMenuSub>{children}</UiDropdownMenuSub>
}

export function DropdownMenuSubTrigger({ children }: { children: ReactNode }) {
  if (useMenuSheet()) return <DropdownMenuLabel className="flex items-center gap-2 [&_svg]:size-4">{children}</DropdownMenuLabel>
  return <UiDropdownMenuSubTrigger className={ROW}>{children}</UiDropdownMenuSubTrigger>
}

export function DropdownMenuSubContent({ className, children }: ContentProps) {
  return useMenuSheet() ? children : <UiDropdownMenuSubContent className={className}>{children}</UiDropdownMenuSubContent>
}

/** A submenu too long for its menu's sheet, where its row opens a sheet of its own instead; a choice there closes both. */
export function DropdownMenuLongSub({ label, className, children }: { label: ReactNode } & ContentProps) {
  const sheet = useMenuSheet()
  if (sheet)
    return (
      <SheetOverSheet under={sheet} label={label}>
        {children}
      </SheetOverSheet>
    )
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>{label}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className={className}>{children}</DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

const closingBoth = (picker: SheetPicker, under: SheetPicker): SheetPicker => ({
  ...picker,
  close: () => {
    picker.close()
    under.close()
  },
})

function SheetOverSheet({ under, label, children }: { under: SheetPicker; label: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { picker } = useSheetPicker({ open, onOpenChange: setOpen })
  const both = closingBoth(picker, under)
  return (
    <>
      <SheetItem
        picker={under}
        opens
        aria-haspopup="menu"
        onClick={(event) => picker.change(true, { ...CLOSED, trigger: event.currentTarget })}
      >
        {label}
        <ChevronRightIcon className="ml-auto text-faint" aria-hidden />
      </SheetItem>
      <MenuContext value={both}>
        <MenuSheet picker={picker}>{children}</MenuSheet>
      </MenuContext>
    </>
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
