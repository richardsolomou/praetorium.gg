import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { changeLine } from '../../catalogueChanges'
import type { CatalogueChange } from '../../../core/catalogueChanges'
import { rosterChangesQuery } from '../../queries'

const NAMED = 5

/** The data updates since this list was saved that changed something it holds, by name. */
export function RosterDataChanges({ rosterId }: { rosterId: string }) {
  const { data: changes } = useQuery(rosterChangesQuery(rosterId))
  if (!changes?.length) return null
  return <DataChangesLine changes={changes.map((entry) => entry.change)} />
}

/** The line naming what changed, as the list's header reads it; the home showcase gives it a made-up list's changes. */
export function DataChangesLine({ changes }: { changes: readonly CatalogueChange[] }) {
  const more = changes.length - NAMED
  return (
    <p data-roster-changes className="mt-1 text-xs text-discarded">
      Changed since this list was saved:{' '}
      {changes
        .slice(0, NAMED)
        .map((change) => changeLine(change))
        .join('; ')}
      {more > 0 ? `; and ${more} more` : ''}.{' '}
      <Link to="/data-updates" className="underline hover:text-bone">
        See data updates
      </Link>
    </p>
  )
}
