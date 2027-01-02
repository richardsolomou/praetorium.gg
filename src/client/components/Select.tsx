import type { Select as SelectPrimitive } from '@base-ui/react/select'
import { createContext, useContext, useMemo, useRef, type ComponentProps, type ReactNode, type RefObject } from 'react'
import {
  Select as UiSelect,
  SelectContent as UiSelectContent,
  SelectItem as UiSelectItem,
  SelectTrigger as UiSelectTrigger,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { NativeRow, TOUCH_ROW } from './Menu'
import { NativeMenu, useInNativeMenu, useMenuRoot, type NativePicker } from './NativeMenu'

export { SelectValue } from '@/components/ui/select'

type Choosing = {
  picker: NativePicker | null
  trigger: RefObject<HTMLButtonElement | null>
  value: unknown
  choose: (value: unknown) => void
}
const SelectContext = createContext<Choosing | null>(null)
const useChoosing = () => {
  const choosing = useContext(SelectContext)
  if (!choosing) throw new Error('A select part is outside its select')
  return choosing
}

/** One value of a short list beside its trigger, drawn by the phone itself where the app can. */
export function Select<Value>({
  value,
  onValueChange,
  children,
  ...props
}: Pick<SelectPrimitive.Root.Props<Value>, 'disabled' | 'items'> & {
  value: Value | null
  onValueChange: (value: Value | null) => void
  children: ReactNode
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const { picker, root } = useMenuRoot({})
  const choosing = useMemo<Choosing>(
    () => ({ picker, trigger, value, choose: (next) => next !== value && onValueChange(next as Value) }),
    [picker, value, onValueChange],
  )
  return (
    <UiSelect<Value>
      {...props}
      {...root}
      value={value}
      onValueChange={onValueChange}
      onOpenChange={(next, details) => root.onOpenChange(next, Object.assign(details, { trigger: trigger.current ?? undefined }))}
    >
      <SelectContext value={choosing}>{children}</SelectContext>
    </UiSelect>
  )
}

export function SelectTrigger(props: Omit<ComponentProps<typeof UiSelectTrigger>, 'ref'>) {
  return <UiSelectTrigger {...props} ref={useChoosing().trigger} />
}

export function SelectContent({ children, ...props }: ComponentProps<typeof UiSelectContent>) {
  const { picker } = useChoosing()
  if (picker) return <NativeMenu picker={picker}>{children}</NativeMenu>
  return <UiSelectContent {...props}>{children}</UiSelectContent>
}

export function SelectItem({ className, ...props }: ComponentProps<typeof UiSelectItem>) {
  const { value: chosen, choose } = useChoosing()
  if (!useInNativeMenu()) return <UiSelectItem {...props} className={cn(TOUCH_ROW, className)} />
  const { value, disabled, children } = props
  return (
    <NativeRow kind="menuitemradio" checked={value === chosen} disabled={disabled} onClick={() => choose(value)}>
      {children}
    </NativeRow>
  )
}
