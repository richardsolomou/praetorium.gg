import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { countBy, uniqueBy } from '../../core/collections'
import { factionColour } from '../../core/factionColours'
import { armyOf } from '../../core/standings'
import { FactionMark, type FactionPresentation } from './FactionMark'

const NONE: readonly FactionPresentation[] = []
/** For a page with an icon and no colours of its own. */
const PLAIN = 'var(--color-parchment)'
const FACING = 'absolute top-1/2 -translate-y-1/2'
/** The most common first; a phone has room for three. */
const TRAIL = [
  'size-42 opacity-20 sm:size-56',
  'size-26 opacity-15 sm:size-38',
  'size-18 opacity-[0.11] sm:size-28',
  'size-21 opacity-8 max-sm:hidden',
  'size-16 opacity-6 max-sm:hidden',
]
const BESIDE = '-right-6 sm:right-[max(1rem,calc(50%-31rem))]'

/** Each colour falls from the header's top edge, the last at its right end, or from both ends for two that face each other. */
function glow(colours: readonly string[], facing: boolean, bright: boolean) {
  const alone = colours.length === 1
  const strength = bright ? 20 : alone ? 10 : 8
  return colours
    .map((colour, at) => {
      const x = facing ? at * 100 : 100 - (colours.length - 1 - at) * 32
      return `radial-gradient(${alone ? '120% 160%' : '65% 130%'} at ${x}% 0%, color-mix(in oklab, ${colour} ${strength}%, transparent), transparent ${alone ? 62 : 72}%)`
    })
    .join(', ')
}

/**
 * What a header is about, faint behind its words: the armies on its page in a glow of their colours, else the page's own
 * icon in Field Green. It clips itself, so the header can let its rail copy out, and the header is `isolate` to keep it
 * behind.
 */
export function HeaderArt({
  icon: Icon,
  factions = NONE,
  colours,
  facing = false,
  trail = false,
  faint = false,
  bright = false,
}: {
  icon?: LucideIcon
  factions?: readonly FactionPresentation[]
  /** For a page about something with a colour but no emblem, such as a player. */
  colours?: readonly string[]
  /** Sets two armies at the header's two ends, for a header with a side at each. */
  facing?: boolean
  /** Shows the armies by how often each comes up in `factions`, each rarer one smaller and fainter behind the last. */
  trail?: boolean
  /** For a header whose controls lie over the emblem. */
  faint?: boolean
  /** For the signed-out page, whose glow is a picture rather than a header's tint. */
  bright?: boolean
}) {
  // One army shows once, whichever rules versions its lists are on.
  const unique = uniqueBy(factions, armyOf)
  const times = countBy(factions, armyOf)
  // The sort is stable, so armies that come up as often keep the page's own order.
  const armies = trail ? unique.toSorted((one, other) => times.get(armyOf(other))! - times.get(armyOf(one))!) : unique
  const [first, second] = armies
  const emblem = cn(FACING, faint ? 'opacity-6' : 'opacity-20')
  const lights = trail ? armies.slice(0, 3).toReversed() : armies
  const own = colours ?? lights.map((faction) => factionColour(faction.slug, faction.displayName))
  const lit = own.length ? [...new Set(own)] : Icon ? [PLAIN] : []
  return (
    <div
      aria-hidden
      data-print-hide
      data-header-art={first ? 'emblem' : Icon ? 'icon' : undefined}
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      style={lit.length ? { background: glow(lit, facing && lit.length > 1, bright) } : undefined}
    >
      {!first ? (
        Icon ? (
          <Icon strokeWidth={1} className={`absolute top-1/2 -translate-y-1/2 ${BESIDE} size-40 text-bone opacity-[0.07] sm:size-48`} />
        ) : null
      ) : !second ? (
        <span className={`${emblem} ${BESIDE}`}>
          <FactionMark faction={first} art edition={null} className="size-48 sm:size-64" />
        </span>
      ) : facing ? (
        <>
          <span className={`${emblem} -left-6 sm:left-[max(1rem,calc(50%-31rem))]`}>
            <FactionMark faction={first} art edition={null} className="size-40 sm:size-56" />
          </span>
          <span className={`${emblem} ${BESIDE}`}>
            <FactionMark faction={second} art edition={null} className="size-40 sm:size-56" />
          </span>
        </>
      ) : trail ? (
        <span className={`${FACING} ${BESIDE} flex flex-row-reverse items-center gap-1 sm:gap-3.5`}>
          {armies.slice(0, TRAIL.length).map((faction, at) => (
            <FactionMark key={faction.slug} faction={faction} art edition={null} className={TRAIL[at]} />
          ))}
        </span>
      ) : (
        <span className={`${emblem} ${BESIDE} flex gap-2 sm:gap-6`}>
          {armies.map((faction) => (
            // A phone has room for two.
            <span key={faction.slug} className="flex max-sm:nth-[n+3]:hidden">
              <FactionMark faction={faction} art edition={null} className="size-28 sm:size-40" />
            </span>
          ))}
        </span>
      )}
    </div>
  )
}

/** One row's army, whole and faint, for a row that is `relative isolate`. The caller sets where it stands. */
export function RowArt({ faction, className }: { faction: FactionPresentation; className: string }) {
  return (
    <span aria-hidden className={`pointer-events-none absolute top-1/2 -z-10 -translate-y-1/2 opacity-25 ${className}`}>
      <FactionMark faction={faction} art edition={null} className="size-12" />
    </span>
  )
}
