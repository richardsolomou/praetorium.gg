import { Link } from '@tanstack/react-router'
import { Copy, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { type QueryData, tournamentListsQuery } from '../../queries'
import { countLabel } from '../../text'
import { recordLabel } from '../../../core/tournamentRecord'
import { RosterActivityCounts } from './RosterActivityCounts'
import type { RosterActivity } from '../../../core/rosterTrending'
import {
  ROSTER_ROW,
  rosterCardStyle,
  ROSTER_ROW_ACTIONS,
  ROSTER_ROW_FOOT,
  ROSTER_ROW_LINK,
  RosterSummary,
  rosterTitle,
  type RosterSummaryFaction,
} from './RosterSummary'
import type { DiscoverSearch } from './rosterSearch'
import { SaveListToggle } from './SaveListToggle'

export type WinningList = NonNullable<QueryData<typeof tournamentListsQuery>['lists']>[number]

export function WinningListCard({
  list,
  faction,
  dispositionName,
  duplicating,
  disabled,
  onDuplicate,
  discoverySearch,
  fromSaved,
  onOpen,
  activity,
}: {
  list: WinningList
  faction?: RosterSummaryFaction
  dispositionName?: string
  duplicating: boolean
  disabled: boolean
  onDuplicate: () => void
  discoverySearch?: DiscoverSearch
  fromSaved?: boolean
  onOpen?: () => void
  /** Null leaves the counts out, for a row shown outside Discover's feed. */
  activity?: RosterActivity | null
}) {
  const roster = { ...list, pointsBudget: null, waivedRules: [], updatedAt: Date.parse(list.event.date) }
  const title = rosterTitle(roster, faction)
  return (
    <article data-winning-list={title} className={ROSTER_ROW} style={rosterCardStyle(faction)}>
      {/* Opening a list imports it on the server, so passing a pointer or a finger over cards must not ask for each. */}
      <Link
        to="/rosters/winning/$listId"
        params={{ listId: list.id }}
        preload={false}
        onClick={onOpen}
        state={(state) => ({ ...state, fromWinningLists: true, discoverySearch, fromSaved })}
        className={ROSTER_ROW_LINK}
      >
        <RosterSummary
          roster={roster}
          faction={faction}
          dispositionName={dispositionName}
          points={list.points}
          problem={list.problem}
          showLock={false}
          showLegality
          dateLabel={discoverySearch ? 'event' : 'played'}
          exactDate
        />
      </Link>
      <div className={ROSTER_ROW_FOOT}>
        {discoverySearch ? <span className="chip shrink-0">Tournament list</span> : null}
        <span className="chip shrink-0">{recordLabel(list.record)}</span>
        {list.event.url ? (
          <a href={list.event.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 underline">
            <span className="truncate">{list.event.name}</span>
            <ExternalLink className="size-3 shrink-0" aria-hidden />
          </a>
        ) : (
          <span className="min-w-0 truncate">{list.event.name}</span>
        )}
        {list.event.players ? <span className="shrink-0">{countLabel(list.event.players, 'player')}</span> : null}
        {list.reportedPoints !== null && list.reportedPoints !== list.points ? (
          <span className="shrink-0">was {list.reportedPoints} points</span>
        ) : null}
        <span className={ROSTER_ROW_ACTIONS}>
          <SaveListToggle list={{ source: 'tournament', id: list.id }} name={title} />
          <Button variant="ghost" size="sm" disabled={disabled} onClick={onDuplicate} aria-label={`Duplicate ${title}`}>
            <Copy /> {duplicating ? 'Duplicating…' : 'Duplicate'}
          </Button>
          {discoverySearch && activity !== null ? <RosterActivityCounts activity={activity} /> : null}
        </span>
      </div>
    </article>
  )
}
