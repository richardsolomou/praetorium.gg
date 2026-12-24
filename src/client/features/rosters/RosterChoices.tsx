import { useQuery } from '@tanstack/react-query'
import { CircleCheck, LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../../../core/rosterLibrary'
import { variantCards, variantGroups } from '../../../core/rosterVariants'
import { useListFactions } from '../../listFactions'
import { factionIndexQuery } from '../../queries'
import { useDispositionNames } from '../battle/setup/chrome'
import type { SavedRoster } from './rosterLibrary'
import { useRosterPages } from './rosterPages'
import { sortRosters, type RosterSort } from '../../../core/rosterSort'
import { type RosterRowLayout, rosterRowFrame } from './RosterRow'
import {
  ROSTER_CARD,
  ROSTER_CARD_STILL,
  type RosterProblem,
  RosterSummary,
  RosterVariantSummary,
  rosterCardStyle,
  rosterTitle,
} from './RosterSummary'

/**
 * A choice's inline padding: `px-2`, widened inside the stack's `phone-bleed` by what its summary's own `p-1` leaves of
 * the gutter, so each roster's text sits on the dialog's padding while its rules run to the dialog's edges.
 */
const CHOICE_PX = 'px-[max(--spacing(2),calc(var(--phone-bleed,0px)-var(--spacing)))]'
/**
 * Saved lists to choose one of, drawn the way the library draws them: each base on a
 * card with its variants and what they change, and each list's points and legality,
 * because two variants of one list are otherwise easy to mistake for each other.
 */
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
  const shown = variantGroups(sortRosters(rosters, sort)).slice(0, shownCount)
  const factions = useListFactions(
    available,
    shown.map(({ roster }) => roster.catalogueId),
  )
  const pages = useRosterPages(
    shown.map(({ roster }) => roster.id),
    true,
  )

  const choice = ({ roster, index }: { roster: SavedRoster; index: number }, layout: RosterRowLayout, headVisibility: string) => {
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
      differences: page?.differences ?? null,
    }
    return (
      <button
        key={roster.id}
        type="button"
        aria-pressed={selected}
        aria-busy={roster.id === busyId || undefined}
        data-roster={rosterTitle(roster, faction, page?.label)}
        data-variant={layout === 'variant' || undefined}
        disabled={disabled}
        onClick={() => onSelect(roster, summary.problem)}
        data-selected={selected || undefined}
        className={`relative flex w-full items-center gap-2 py-2 ${CHOICE_PX} text-left disabled:cursor-wait disabled:opacity-70 ${rosterRowFrame[layout]} ${
          layout === 'card' ? `overflow-hidden ${ROSTER_CARD}` : `hover:bg-raised ${selected ? 'bg-parchment/5' : ''}`
        }`}
        style={layout === 'card' ? rosterCardStyle(faction) : undefined}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2 p-1">
          {layout === 'variant' ? (
            <RosterVariantSummary {...summary} showVisibility={roster.visibility !== headVisibility} />
          ) : (
            <RosterSummary {...summary} factionLoading={indexLoading || factions.pending(roster.catalogueId)} />
          )}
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
      <div className="phone-bleed card-stack">
        {variantCards(shown).map(({ head, variants }) =>
          variants.length ? (
            <div
              key={head.roster.id}
              data-roster-group
              className={`relative overflow-hidden ${ROSTER_CARD_STILL}`}
              style={rosterCardStyle(factions.factionOf(head.roster.catalogueId))}
            >
              {choice(head, 'base', head.roster.visibility)}
              {variants.map((variant) => choice(variant, 'variant', head.roster.visibility))}
            </div>
          ) : (
            choice(head, 'card', head.roster.visibility)
          ),
        )}
      </div>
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
