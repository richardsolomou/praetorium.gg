import type { ReactNode } from 'react'

/** One labelled figure in the ruled strip of facts under a page's title, such as a player's form or leaderboard place. */
export function HeaderFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    // Inside a `phone-bleed` strip, its text lands on the gutter at the strip's outer edges.
    <span className="flex h-full flex-col justify-between gap-1.5 bleed-px-3 py-2.5 sm:px-4">
      <span className="eyebrow text-faint">{label}</span>
      {children}
    </span>
  )
}
