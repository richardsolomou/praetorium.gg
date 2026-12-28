import type { Select as SelectPrimitive } from '@base-ui/react/select'
import { CheckIcon } from 'lucide-react'
import { createContext, useContext, useMemo, useRef, type ComponentProps, type ReactNode, type RefObject } from 'react'
import {
  Select as UiSelect,
  SelectContent as UiSelectContent,
  SelectItem as UiSelectItem,
  SelectTrigger as UiSelectTrigger,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { DialogHeader, DialogTitle } from './Dialog'
import { moveThroughRows, SHEET_ROW, SHEET_ROWS, TriggeredSheet, useSheetPicker, type SheetPicker } from './TriggeredSheet'

export { SelectValue } from '@/components/ui/select'

type Choosing = { picker: SheetPicker; trigger: RefObject<HTMLButtonElement | null>; value: unknown; choose: (value: unknown) => void }
const SelectContext = createContext<Choosing | null>(null)
const useChoosing = () => {
  const choosing = useContext(SelectContext)
  if (!choosing) throw new Error('A select part is outside its select')
  return choosing
}

/** One value of a short list: beside its trigger, or on a phone a sheet. */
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
  const { picker, root } = useSheetPicker({})
  const choosing = useMemo<Choosing>(
    () => ({ picker, trigger, value, choose: (next) => next !== value && onValueChange(next as Value) }),
    [picker, value, onValueChange],
  )
  return (
    <UiSelect<Value>
      {...props}
      value={value}
      onValueChange={onValueChange}
      open={root.open}
      onOpenChange={(next, details) => root.onOpenChange(next, Object.assign(details, { trigger: trigger.current ?? undefined }))}
    >
      <SelectContext value={choosing}>{children}</SelectContext>
    </UiSelect>
  )
}

export function SelectTrigger(props: Omit<ComponentProps<typeof UiSelectTrigger>, 'ref'>) {
  return <UiSelectTrigger {...props} ref={useChoosing().trigger} />
}

export function SelectContent({ className, children, ...props }: ComponentProps<typeof UiSelectContent>) {
  const { picker } = useChoosing()
  if (!picker.sheet)
    return (
      <UiSelectContent {...props} className={className}>
        {children}
      </UiSelectContent>
    )
  return (
    <TriggeredSheet picker={picker}>
      <DialogHeader className="border-b-0 pb-1">
        <DialogTitle className="text-base text-dim">{picker.title}</DialogTitle>
      </DialogHeader>
      <div
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- A native select opens the phone's own picker, which draws only text.
        role="listbox"
        tabIndex={-1}
        aria-label={picker.title}
        className={cn(className, SHEET_ROWS)}
        onKeyDown={(event) => moveThroughRows(event, 'option')}
      >
        {children}
      </div>
    </TriggeredSheet>
  )
}

export function SelectItem({ value, disabled, className, title, children, ...props }: ComponentProps<typeof UiSelectItem>) {
  const { picker, value: chosen, choose } = useChoosing()
  if (!picker.sheet)
    return (
      <UiSelectItem {...props} value={value} disabled={disabled} className={className} title={title}>
        {children}
      </UiSelectItem>
    )
  const selected = value === chosen
  return (
    <button
      type="button"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- As above.
      role="option"
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      title={title}
      className={cn(SHEET_ROW, 'pr-8', className)}
      onClick={() => {
        if (disabled) return
        choose(value)
        picker.close()
      }}
    >
      <span className="flex min-w-0 flex-1 gap-2">{children}</span>
      {selected ? <CheckIcon className="absolute top-1/2 right-2 -translate-y-1/2" aria-hidden /> : null}
    </button>
  )
}
