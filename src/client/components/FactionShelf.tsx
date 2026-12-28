import type { ReactNode } from 'react'
import { FactionMark, type FactionPresentation } from './FactionMark'
import { SectionHeading } from './SectionHeading'

export function FactionShelf({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section data-shelf={title} className="mt-8">
      <SectionHeading title={title} count={count} />
      <div className="phone-bleed grid grid-cols-1 sm:grid-cols-2 sm:gap-x-6 xl:grid-cols-3">{children}</div>
    </section>
  )
}

/** The mark, name and one line of facts of a faction's row, inside the link or button the page makes of it. */
export function FactionRowLabel({ faction, facts }: { faction: FactionPresentation; facts: string }) {
  return (
    <>
      <FactionMark faction={faction} className="size-8" />
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] leading-snug font-bold text-balance break-words text-bone">{faction.displayName}</span>
        <span className="block truncate text-2xs text-faint">{facts}</span>
      </span>
    </>
  )
}
