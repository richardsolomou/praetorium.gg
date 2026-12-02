import { useState } from 'react'
import { Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import {
  CompareAllButton,
  CompareAllDialog,
  ComparisonLoading,
  ComparisonUnavailable,
  MemberLink,
  MemberPoints,
  VariantDifferences,
  memberName,
  useVariantComparison,
} from './VariantComparison'
import { ListNumber } from './ListNumber'

export type RosterVariant = { id: string; name: string }

/**
 * An owned list's place in its variant group, as one control beside the header's actions: every list in the group with
 * its points to move to, then only where the lists differ, and a way into the whole group as one table.
 */
export function RosterVariantMenu({
  current,
  variants,
  disabled,
}: {
  current: string
  /** The group, base first; a list with no variants has only itself. */
  variants: readonly RosterVariant[]
  /** Held while an edit is unsaved, so leaving cannot drop it. */
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const [comparing, setComparing] = useState(false)
  if (variants.length < 2) return null
  const position = variants.findIndex((variant) => variant.id === current) + 1

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Variant ${position} of ${variants.length}`} />}>
          <Layers />
        </PopoverTrigger>
        <PopoverContent align="end" className="max-h-[min(36rem,80dvh)] w-[min(26rem,calc(100vw-1rem))] gap-0 overflow-y-auto p-0">
          <PopoverTitle className="sr-only">Variants</PopoverTitle>
          {open ? (
            <VariantMenuBody
              current={current}
              variants={variants}
              disabled={disabled}
              onCompareAll={() => {
                setOpen(false)
                setComparing(true)
              }}
            />
          ) : null}
        </PopoverContent>
      </Popover>
      <CompareAllDialog id={current} current={current} hold={disabled} open={comparing} onOpenChange={setComparing} />
    </>
  )
}

function VariantMenuBody({
  current,
  variants,
  disabled,
  onCompareAll,
}: {
  current: string
  variants: readonly RosterVariant[]
  disabled: boolean
  onCompareAll: () => void
}) {
  const { data, isPending, isError } = useVariantComparison(current)
  const members = new Map(data?.members.map((member) => [member.id, member]))
  return (
    <>
      {/* The names come with the editor, so the lists to move to show at once, before their points arrive. */}
      <nav aria-label="Variants" className="border-b border-edge p-1">
        {variants.map((variant, index) => {
          const member = members.get(variant.id)
          return (
            <MemberLink
              key={variant.id}
              id={variant.id}
              hold={disabled}
              current={variant.id === current}
              className={cn(
                'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-raised',
                variant.id === current && 'bg-raised/60 text-bone',
              )}
            >
              <ListNumber index={index} current={variant.id === current} ghost={variant.id !== current} />
              <span className="min-w-0 flex-1 truncate">{memberName(variant)}</span>
              {index === 0 ? <span className="eyebrow">Base</span> : null}
              {member ? <MemberPoints member={member} /> : null}
            </MemberLink>
          )
        })}
      </nav>
      <section className="p-3">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-bone">Where they differ from the base</h3>
          <CompareAllButton onClick={onCompareAll} className="-my-1 -mr-2" />
        </div>
        {data ? (
          <VariantDifferences data={data} current={current} />
        ) : isPending ? (
          <ComparisonLoading />
        ) : isError ? (
          <ComparisonUnavailable />
        ) : null}
      </section>
    </>
  )
}
