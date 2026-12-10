import { Link } from '@tanstack/react-router'
import { ShelfLink } from '../../components/ShelfLink'
import { ScrollText } from 'lucide-react'
import type { SavedRoster } from '../rosters/rosterLibrary'
import { pointsBudgetOf } from '../../../core/battle'
import { FactionMark } from '../../components/FactionMark'
import { cn } from '@/lib/utils'
import {
  PROBLEM_LABEL,
  ROSTER_CARD,
  type RosterProblem,
  type RosterSummaryFaction,
  rosterCardStyle,
  rosterTitle,
} from '../rosters/RosterSummary'
import { SectionHeading } from '../../components/SectionHeading'

/** One saved list as the home page shows it, already joined to its faction, totals and status. */
export type HomeRoster = {
  roster: SavedRoster
  faction?: RosterSummaryFaction
  points?: number | null
  label?: string
  problem: RosterProblem | null
}

/** How many of the latest lists the side column shows; the server sends a few more, and the library has the rest. */
const ROSTERS_SHOWN = 3

/**
 * The lists the player touched last, because between games the list is what they came back for.
 *
 * Each is a small card in the library's frame, its faction's rim and emblem, with the name over the army and the
 * points, rather than the library's full summary: the library is where a list is read in full, printed, shared or
 * deleted, and this is only the way back into the one being worked on.
 */
export function HomeRosters({ rosters, count, changed }: { rosters: readonly HomeRoster[]; count: number; changed: ReadonlySet<string> }) {
  return (
    <section data-home-rosters>
      <SectionHeading title="Your rosters" count={count} />
      {rosters.length ? (
        <ul className="space-y-2">
          {rosters.slice(0, ROSTERS_SHOWN).map(({ roster, faction, points, label, problem }) => (
            <li key={roster.id}>
              <Link
                to="/rosters/$id"
                params={{ id: roster.id }}
                className={cn(ROSTER_CARD, 'relative flex min-h-14 min-w-0 items-center gap-3 overflow-hidden px-3 py-2.5')}
                style={rosterCardStyle(faction)}
              >
                {/* The faction's emblem, faint behind the total, as the library's cards carry it. */}
                {faction ? (
                  <span aria-hidden className="pointer-events-none absolute top-1/2 right-6 -translate-y-1/2 opacity-[0.05]">
                    <FactionMark faction={faction} edition={null} className="size-16" />
                  </span>
                ) : null}
                {faction ? <FactionMark faction={faction} className="size-7 shrink-0" /> : null}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.9375rem] leading-tight font-bold text-bone">
                    {rosterTitle(roster, faction, label)}
                  </span>
                  <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-2xs text-dim">
                    <span className="truncate">{faction?.displayName}</span>
                    {changed.has(roster.id) ? <span className="eyebrow shrink-0 text-discarded">Changed</span> : null}
                  </span>
                </span>
                {problem ? (
                  <span className="relative shrink-0 rounded-md border border-destructive/60 px-1.5 py-px text-xs font-semibold text-destructive">
                    {PROBLEM_LABEL[problem]}
                  </span>
                ) : (
                  <span className="figure relative shrink-0 text-xl leading-none text-bone">
                    {points ?? '—'}
                    <span className="text-sm font-bold text-faint">/{pointsBudgetOf(roster)}</span>
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-start gap-3 border-y border-edge px-2 py-4 font-rules text-sm text-dim">
          <ScrollText className="size-5 shrink-0 text-parchment" aria-hidden />
          Build a list from the army data, or import one from another app.
        </p>
      )}
      <ShelfLink to="/rosters" className="mt-3">
        All my rosters
      </ShelfLink>
    </section>
  )
}
