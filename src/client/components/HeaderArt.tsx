import type { LucideIcon } from 'lucide-react'
import { factionColour } from '../../core/factionColours'
import { FactionMark, type FactionPresentation } from './FactionMark'

const PLACE = 'absolute top-1/2 -right-6 -translate-y-1/2 sm:right-[max(1rem,calc(50%-31rem))]'

/**
 * What a header is about, faint behind its words: a faction's emblem in a glow of its colour, else the page's own icon.
 * It clips itself, so the header can let a menu or its rail copy out, and the header is `isolate` to keep it behind.
 */
export function HeaderArt({ icon: Icon, faction }: { icon?: LucideIcon; faction?: FactionPresentation | null }) {
  if (!faction && !Icon) return null
  return (
    <div
      aria-hidden
      data-print-hide
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      style={
        faction
          ? {
              background: `radial-gradient(120% 160% at 100% 0%, color-mix(in oklab, ${factionColour(faction.slug, faction.displayName)} 26%, transparent), transparent 62%)`,
            }
          : undefined
      }
    >
      {faction ? (
        <span className={`${PLACE} opacity-20`}>
          <FactionMark faction={faction} edition={null} className="size-48 sm:size-64" />
        </span>
      ) : Icon ? (
        <Icon strokeWidth={1} className={`${PLACE} size-40 text-bone opacity-[0.07] sm:size-48`} />
      ) : null}
    </div>
  )
}
