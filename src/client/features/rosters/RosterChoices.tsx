import { useQuery } from '@tanstack/react-query'
import { CircleCheck, LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../../../core/rosterLibrary'
import { useListFactions } from '../../listFactions'
import { factionIndexQuery } from '../../queries'
import { useDispositionNames } from '../battle/setup/chrome'
import type { SavedRoster } from './rosterLibrary'
import { useRosterPages } from './rosterPages'
import { sortRosters, type RosterSort } from '../../../core/rosterSort'
import { ROSTER_CARD, type RosterProblem, RosterSummary, rosterCardStyle, rosterTitle } from './RosterSummary'

/**
 * `px-2`, widened by what the summary's own `p-1` leaves of the gutter, so roster text sits on the dialog's padding
 * while its rules run to the edges.
 */
const CHOICE_PX = 'px-[max(--spacing(2),calc(var(--phone-bleed,0px)-var(--spacing)))]'
/** Drawn as the library draws them, with points and legality, since two copies of one list are easily mistaken. */
export function RosterChoices({
  rosters,
  selectedId,
  sort,
  disabled = false,
  busyId = null,
  onSelect,
}: {
  /** Already narrowed to the lists that may be chosen. */
  rosters: readonly SavedRoster[]
  selectedId: string | null
  sort: RosterSort
  disabled?: boolean
  /** The list whose choice is still on its way, which spins where a chosen one is ticked. */
  busyId?: string | null
  /** Passes what the library already knows is wrong with the list, if its row has been priced. */
  onSelect: (roster: SavedRoster, problem: RosterProblem | null) => void
}) {
  const [shownCount, setShownCount] = useState(ROSTER_LIBRARY_BATCH_SIZE)
  const { data: available, isPending: indexLoading } = useQuery(factionIndexQuery())
  const nameDisposition = useDispositionNames()
  const shown = sortRosters(rosters, sort).slice(0, shownCount)
  const factions = useListFactions(
    available,
    shown.map((roster) => roster.catalogueId),
  )
  const pages = useRosterPages(
    shown.map((roster) => roster.id),
    true,
  )

  const choice = (roster: SavedRoster, index: number) => {
    const faction = factions.factionOf(roster.catalogueId)
    const page = pages.byId.get(roster.id)
    const selected = roster.id === selectedId
    const summary = {
      roster,
      faction,
      points: page?.points,
      label: page?.label,
      dispositionName: nameDisposition(roster.disposition)?.name,
      pointsLoading: pages.pending(index),
      problem: page?.problem ?? null,
    }
    return (
      <button
        key={roster.id}
        type="button"
        aria-pressed={selected}
        aria-busy={roster.id === busyId || undefined}
        data-roster={rosterTitle(roster, faction, page?.label)}
        disabled={disabled}
        onClick={() => onSelect(roster, summary.problem)}
        data-selected={selected || undefined}
        className={`relative flex w-full items-center gap-2 overflow-hidden py-2 ${CHOICE_PX} text-left disabled:cursor-wait disabled:opacity-70 ${ROSTER_CARD}`}
        style={rosterCardStyle(faction)}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2 p-1">
          <RosterSummary {...summary} factionLoading={indexLoading || factions.pending(roster.catalogueId)} />
        </span>
        {roster.id === busyId ? (
          <LoaderCircle className="size-5 shrink-0 animate-spin text-parchment" aria-hidden />
        ) : (
          <CircleCheck className={`size-5 shrink-0 ${selected ? 'text-parchment' : 'text-transparent'}`} aria-hidden />
        )}
      </button>
    )
  }

  return (
    <div className="grid gap-2">
      <div className="phone-bleed card-stack">{shown.map(choice)}</div>
      {shown.length < rosters.length ? (
        <Button
          variant="outline"
          className="my-1"
          disabled={pages.results.some((result) => !result.isSuccess)}
          onClick={() => setShownCount((count) => count + ROSTER_LIBRARY_BATCH_SIZE)}
        >
          Show more rosters
        </Button>
      ) : null}
    </div>
  )
}
