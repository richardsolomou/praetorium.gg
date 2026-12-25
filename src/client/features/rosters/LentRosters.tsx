import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { LoaderCircle } from 'lucide-react'
import type { rostersLentToMe } from '../../functions'
import { factionIndexQuery } from '../../queries'
import { useListFactions } from '../../listFactions'
import type { SavedRoster } from './rosterLibrary'
import { ROSTER_ROW, rosterCardStyle, ROSTER_ROW_FOOT, ROSTER_ROW_LINK, ROSTER_ROWS, RosterSummary } from './RosterSummary'
import { OwnerLink } from './OwnerLink'

export type LentRoster = Awaited<ReturnType<typeof rostersLentToMe>>[number]
/** A list someone else saved, with who lent it where it was lent. */
type OthersRoster = Pick<LentRoster, 'summary' | 'points' | 'problem'> & { owner?: LentRoster['owner'] }

/** Rosters friends have lent this player, or a player's public lists for their referee: links in the library, choices when fielding an army. */
export function LentRosterList({
  rosters,
  selectedId = null,
  disabled = false,
  busyId = null,
  onChoose,
}: {
  rosters: readonly OthersRoster[]
  selectedId?: string | null
  disabled?: boolean
  /** The list whose choice is still on its way. */
  busyId?: string | null
  onChoose?: (roster: SavedRoster) => void
}) {
  const { data: index } = useQuery(factionIndexQuery())
  const factions = useListFactions(
    index,
    rosters.map(({ summary }) => summary.catalogueId),
  )
  return (
    <ul className={ROSTER_ROWS} data-lent-rosters>
      {rosters.map(({ summary, owner, points, problem }) => {
        const faction = factions.factionOf(summary.catalogueId)
        const content = <RosterSummary roster={summary} faction={faction} points={points} problem={problem} showLock={false} showLegality />
        const className = `${ROSTER_ROW_LINK} w-full text-left`
        const selected = summary.id === selectedId
        return (
          <li
            key={summary.id}
            data-gate={selected ? 'current' : undefined}
            className={`${ROSTER_ROW} ${selected ? 'bg-parchment/5' : ''}`}
            style={rosterCardStyle(faction)}
          >
            {onChoose ? (
              <button
                type="button"
                aria-pressed={selected}
                aria-busy={summary.id === busyId || undefined}
                disabled={disabled}
                className={`${className} relative disabled:opacity-60`}
                onClick={() => onChoose(summary)}
              >
                {content}
                {summary.id === busyId ? (
                  <LoaderCircle className="absolute right-4 bottom-2.5 size-5 animate-spin text-parchment" aria-hidden />
                ) : null}
              </button>
            ) : (
              <Link to="/rosters/$id" params={{ id: summary.id }} className={className}>
                {content}
              </Link>
            )}
            {owner ? (
              <p className={`${ROSTER_ROW_FOOT} truncate`}>
                Lent by <OwnerLink owner={owner} />
              </p>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
