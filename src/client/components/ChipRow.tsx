import type { ReactNode } from 'react'

/** A row of chips led by its label, as a printed datasheet lists CORE: and FACTION: abilities and its keywords. */
export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <h3 className="eyebrow mr-1">{label}</h3>
      {children}
    </div>
  )
}
