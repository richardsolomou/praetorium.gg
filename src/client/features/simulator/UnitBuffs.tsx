import type { ReactNode } from 'react'
import { DisclosureChevron } from '../../components/DisclosureChevron'

/** One unit's rules and buffs under its own controls, as each unit holds them once several attack. */
export function UnitBuffs({ initiallyOpen, children }: { initiallyOpen?: boolean; children: ReactNode }) {
  return (
    <details data-unit-buffs open={initiallyOpen}>
      <summary className="flex cursor-pointer list-none min-h-11 items-center gap-1.5 text-xs text-dim sm:min-h-9 outline-none hover:text-bone focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
        <DisclosureChevron className="size-3.5" />
        Rules & buffs
      </summary>
      <div className="pt-1 pb-2">{children}</div>
    </details>
  )
}
