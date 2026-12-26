import type { ReactNode } from 'react'

export function HeaderFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex h-full flex-col justify-between gap-1.5 bleed-px-3 py-2.5 sm:px-4">
      <span className="eyebrow text-faint">{label}</span>
      {children}
    </span>
  )
}
