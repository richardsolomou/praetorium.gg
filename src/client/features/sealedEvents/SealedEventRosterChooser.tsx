import { withArticle } from '../../text'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { FileLock2, Pencil } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/Dialog'
import { rostersLentToMeQuery, savedRosterSummariesQuery } from '../../queries'
import { LentRosterList } from '../rosters/LentRosters'
import { RosterChoices } from '../rosters/RosterChoices'
import { useRosterChoiceFilter } from '../rosters/RosterChoiceFilter'
import { LoadFailed } from '../../components/LoadFailed'
import { NoFilterMatches } from '../../components/NoFilterMatches'
import { SectionHeading } from '../../components/SectionHeading'
import type { SavedRoster } from '../rosters/rosterLibrary'
import { Problem } from '../../components/Problem'
import { battleSizeName, fitsBattleSize, pointsLabel, pointsSize } from '../../../core/battleFormat'
import { isPatrolList } from '../../../core/combatPatrol'
import { PATROL_EVENTS } from '../../../core/rosterUse'

export function RosterChooser({
  open,
  pending,
  error,
  failedRosterId,
  requiredLimit,
  pointsBudget,
  seatPoints,
  shared,
  revealed,
  onClose,
  onChoose,
}: {
  open: boolean
  pending: boolean
  error: Error | null
  failedRosterId: string | null
  requiredLimit: number | null
  /** The event's own points total, which a roster's budget must match; null where the size's full points apply. */
  pointsBudget: number | null
  /** What a team event's seat may spend; its list is built at `requiredLimit` or smaller, with any points total. */
  seatPoints: number | null
  /** Whether the seat splits twice `seatPoints` with an ally rather than spending its own. */
  shared: boolean
  /** Whether the lists are out, so a replacement for an unsealed list shows as soon as it's sealed. */
  revealed: boolean
  onClose: () => void
  onChoose: (roster: SavedRoster) => void
}) {
  const rosterQuery = useQuery({ ...savedRosterSummariesQuery(), enabled: open })
  const fits = (roster: SavedRoster) =>
    !isPatrolList(roster) &&
    (requiredLimit === null ||
      (seatPoints === null
        ? (roster.pointsBudget ?? null) === pointsBudget && roster.limit === requiredLimit
        : fitsBattleSize({ limit: requiredLimit, teamBattle: true }, roster)))
  const lentQuery = useQuery({ ...rostersLentToMeQuery(), enabled: open })
  const rosters = (rosterQuery.data ?? []).filter((roster) => !roster.archived && fits(roster))
  const lent = (lentQuery.data ?? []).filter(({ summary }) => fits(summary))
  const heldPatrol = (rosterQuery.data ?? []).some((roster) => !roster.archived && isPatrolList(roster))
  const choosable = [...rosters, ...lent.map(({ summary }) => summary)]
  const filter = useRosterChoiceFilter({ rosters, lent })
  const size =
    requiredLimit === null
      ? null
      : seatPoints !== null
        ? pointsSize(seatPoints)
        : pointsBudget
          ? `${pointsLabel(pointsBudget)} ${pointsSize(requiredLimit)}`
          : pointsSize(requiredLimit)
  // Picking a roster and sealing it are two presses, because a seal is what every opponent reads at reveal.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  if (!open && selectedId !== null) setSelectedId(null)
  // Only a list on screen may be sealed, so one a filter hides is no longer the choice.
  const selected = [...filter.rosters, ...filter.lent.map(({ summary }) => summary)].find((roster) => roster.id === selectedId)
  const failed = error ? rosters.find((roster) => roster.id === failedRosterId) : undefined
  const hidden = revealed ? 'Everyone sees it as soon as you seal it.' : 'Hidden until the reveal; you can swap it until then.'

  return (
    <Dialog sheet="tall" open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="text-2xl">Seal a roster</DialogTitle>
          <DialogDescription>
            {size === null
              ? hidden
              : seatPoints !== null
                ? `Your rosters built for ${battleSizeName(requiredLimit!)} or smaller, ${shared ? `sharing ${pointsLabel(seatPoints * 2)} with your ally` : `spending up to ${pointsLabel(seatPoints)}`}. ${hidden}`
                : `Your ${size} rosters. ${hidden}`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {error || rosterQuery.isRefetchError ? <Problem error={error ?? rosterQuery.error} /> : null}
          {failed ? (
            <Link
              to="/rosters/$id"
              params={{ id: failed.id }}
              className={buttonClass({ variant: 'outline', className: 'max-w-full min-w-0 justify-self-start' })}
            >
              <Pencil /> <span className="truncate">Edit {failed.name}</span>
            </Link>
          ) : null}
          {heldPatrol ? <p className="text-sm text-dim">{PATROL_EVENTS}</p> : null}
          {rosterQuery.isPending ? null : filter.bar}
          {filter.failed ? (
            <Problem>Some rosters’ points and legality could not be checked, so this filter leaves them out.</Problem>
          ) : null}
          {rosterQuery.isLoadingError ? (
            <LoadFailed title="Could not load rosters" explanation="Your rosters could not be loaded. Try again." result={rosterQuery} />
          ) : null}
          {rosterQuery.isPending || filter.pending ? (
            <RosterChooserSkeleton />
          ) : choosable.length ? (
            <>
              {filter.rosters.length || filter.lent.length ? null : <NoFilterMatches>No rosters match these filters.</NoFilterMatches>}
              {filter.rosters.length ? (
                <RosterChoices
                  rosters={filter.rosters}
                  sort={filter.sort}
                  selectedId={selectedId}
                  disabled={pending}
                  onSelect={(roster) => setSelectedId(roster.id)}
                />
              ) : null}
              {filter.lent.length ? (
                <>
                  <SectionHeading title="Lent by friends" count={filter.lent.length} className="mb-0" />
                  <div className="phone-bleed">
                    <LentRosterList
                      rosters={filter.lent}
                      selectedId={selectedId}
                      disabled={pending}
                      onChoose={(roster) => setSelectedId(roster.id)}
                    />
                  </div>
                </>
              ) : null}
            </>
          ) : rosterQuery.isLoadingError ? null : (
            <div className="space-y-3">
              <p className="py-2 text-sm text-dim">{size === null ? 'No rosters to seal yet.' : `No ${size} rosters to seal yet.`}</p>
              <Link to="/rosters" search={requiredLimit === null ? {} : { limit: requiredLimit }} className={buttonClass()}>
                {size === null ? 'Go to rosters' : `Build ${withArticle(size)} roster`}
              </Link>
            </div>
          )}
        </DialogBody>
        {choosable.length ? (
          <DialogFooter>
            <DialogClose disabled={pending} render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button className="max-w-full min-w-0" disabled={!selected || pending} onClick={() => selected && onChoose(selected)}>
              <FileLock2 />
              <span className="truncate">{pending ? 'Sealing…' : selected ? `Seal ${selected.name}` : 'Choose a roster to seal'}</span>
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function RosterChooserSkeleton() {
  return (
    <div className="space-y-2" aria-label="Loading rosters">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="flex min-h-20 items-center gap-3 part p-3" aria-hidden>
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-3 w-2/3" />
          </div>
          <Skeleton className="h-5 w-20" />
        </div>
      ))}
    </div>
  )
}
