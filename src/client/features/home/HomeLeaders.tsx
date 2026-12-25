import { Link } from '@tanstack/react-router'
import { ShelfLink } from '../../components/ShelfLink'
import type { Standing } from '../../../core/standings'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { SectionHeading } from '../../components/SectionHeading'
import { nameColour } from '../../playerName'

const TOP = 5

/** Absent until somebody is ranked. */
export function HomeLeaders({ rows }: { rows: readonly Standing[] }) {
  if (!rows.length) return null
  return (
    <section data-home-leaders>
      <SectionHeading title="Leaderboard" />
      <ol className="phone-bleed divide-y divide-edge border-y border-edge">
        {rows.slice(0, TOP).map((row, place) => (
          <li key={row.id}>
            <Link
              to="/users/$userId"
              params={{ userId: row.id }}
              className="flex min-w-0 items-center gap-3 bleed-px-2 py-3 transition-colors hover:bg-raised"
            >
              <span className="part-tag">{place + 1}</span>
              <PlayerAvatar name={row.name} image={row.image} className="size-7 text-3xs" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold" style={nameColour(row)}>
                  {row.name}
                </span>
                <span className="block text-xs text-dim">
                  <span className="readout">{row.won}</span> {row.won === 1 ? 'win' : 'wins'}
                </span>
              </span>
              <span className="figure w-14 shrink-0 text-right text-base font-bold text-bone">{row.rating}</span>
            </Link>
          </li>
        ))}
      </ol>
      <ShelfLink to="/leaderboard" search={{ faction: undefined }} className="mt-3">
        Full leaderboard
      </ShelfLink>
    </section>
  )
}
