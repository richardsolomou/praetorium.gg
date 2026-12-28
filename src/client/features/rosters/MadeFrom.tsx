import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CornerDownRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { savedRosterSummariesQuery } from '../../queries'
import type { SavedRoster } from './rosterLibrary'
import { rosterTitle } from './RosterSummary'

/** The list another was made from, as the player's library finds it. */
export type MadeFromView = { kind: 'list'; id: string; name: string; archived: boolean } | { kind: 'deleted' }

/**
 * The service names only the player's own lists and ones deleted since (`madeFrom`), so a source the library doesn't hold
 * was deleted; a copy of another player's list names none.
 */
export function madeFromOf(
  roster: Pick<SavedRoster, 'madeFrom'>,
  byId: ReadonlyMap<string, SavedRoster>,
  title: (roster: SavedRoster) => string,
): MadeFromView | null {
  if (!roster.madeFrom) return null
  const source = byId.get(roster.madeFrom)
  return source ? { kind: 'list', id: source.id, name: title(source), archived: source.archived } : { kind: 'deleted' }
}

/** `linked` is false inside a control of its own, which can't hold a link. */
export function MadeFromLine({ from, linked = true, className }: { from: MadeFromView; linked?: boolean; className?: string }) {
  return (
    <span data-made-from className={cn('flex min-w-0 items-center gap-1', className)}>
      <CornerDownRight className="size-3.5 shrink-0 text-faint" aria-hidden />
      {from.kind === 'deleted' ? (
        <span className="truncate text-faint">Made from a list since deleted</span>
      ) : (
        <span className="min-w-0 truncate">
          Made from{' '}
          {linked ? (
            <Link
              to="/rosters/$id"
              params={{ id: from.id }}
              className="font-semibold text-bone underline decoration-faint underline-offset-2 hover:decoration-bone"
            >
              {from.name}
            </Link>
          ) : (
            <span className="font-semibold text-bone">{from.name}</span>
          )}
          {from.archived ? <span className="text-faint"> · archived</span> : null}
        </span>
      )}
    </span>
  )
}

/** The list the player's own list `id` was made from, read from their library, which the editor's History names. */
export function useMadeFrom(id: string | undefined, enabled: boolean) {
  const { data } = useQuery({ ...savedRosterSummariesQuery(), enabled: Boolean(id && enabled) })
  if (!id || !enabled || !data) return null
  const byId = new Map(data.map((roster) => [roster.id, roster]))
  const roster = byId.get(id)
  return roster ? madeFromOf(roster, byId, (source) => rosterTitle(source)) : null
}
