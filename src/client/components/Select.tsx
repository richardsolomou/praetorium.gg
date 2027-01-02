import type { Select as SelectPrimitive } from '@base-ui/react/select'
import type { ComponentProps, ReactNode } from 'react'
import { Select as UiSelect, SelectItem as UiSelectItem } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { useAnchoredRoot } from './Dialog'
import { TOUCH_ROW } from './Menu'

export { SelectContent, SelectTrigger, SelectValue } from '@/components/ui/select'

/** One value of a short list, beside its trigger. */
export function Select<Value>(
  props: Pick<SelectPrimitive.Root.Props<Value>, 'disabled' | 'items'> & {
    value: Value | null
    onValueChange: (value: Value | null) => void
    children: ReactNode
  },
) {
  const { root } = useAnchoredRoot<SelectPrimitive.Root.Actions, SelectPrimitive.Root.ChangeEventDetails>({})
  return <UiSelect<Value> {...props} {...root} />
}

export const SelectItem = ({ className, ...props }: ComponentProps<typeof UiSelectItem>) => (
  <UiSelectItem {...props} className={cn(TOUCH_ROW, className)} />
)
