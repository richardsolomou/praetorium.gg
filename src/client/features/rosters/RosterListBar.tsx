import { ChevronRight, FoldVertical, Group, List, SlidersHorizontal } from 'lucide-react'
import { posthog } from 'posthog-js'
import { createContext, type ReactNode, useContext } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { DropdownMenuCheckboxItem, MenuSection } from '../../components/Menu'
import { countLabel } from '../../text'
import type { ShelfArrangement } from './builder/shelves'
import { keepCompactLoadout, keepRosterArrangement, keepRosterLayout, type RosterLayout } from './rosterArrangement'

/** Read where the shelves draw it, so a change to the bar leaves the memoised shelves as they were. */
export const ListBar = createContext<ReactNode>(null)

export const ListBarSlot = () => useContext(ListBar)

/** Above a roster's units, and scrolled away with them: what the list adds up to, and how it is shown. */
export function RosterListBar({
  units,
  models,
  onStats,
  statsDisabled,
  variantMenu,
  display,
  layout,
}: {
  units: number
  /** Absent until the list is priced. */
  models?: number
  /** Absent on a list a battle or tournament froze, as the stats read the current data. */
  onStats?: () => void
  statsDisabled?: boolean
  /** Drawn here only on a phone, where the header has no room for it beside the roster's name. */
  variantMenu: ReactNode
  display: ReactNode
  layout: RosterLayout
}) {
  const counts = (
    <>
      <span>{countLabel(units, 'unit')}</span>
      {models === undefined ? null : (
        <>
          <span aria-hidden>·</span>
          <span>{countLabel(models, 'model')}</span>
        </>
      )}
    </>
  )
  return (
    <div
      data-slot="roster-list-bar"
      // A shelf of cards starts with room of its own, which the bar sits partly in; a list's shelf has none.
      className={cn('flex min-h-9 flex-wrap items-center gap-x-1 text-xs text-dim', layout === 'cards' && '-mb-2')}
    >
      {onStats ? (
        <button
          type="button"
          title="List stats"
          disabled={statsDisabled}
          onClick={() => {
            posthog.capture('roster_stats_opened')
            onStats()
          }}
          className="-ml-1.5 flex min-h-9 items-center gap-1.5 rounded-md px-1.5 outline-none hover:bg-raised hover:text-bone focus-visible:ring-2 focus-visible:ring-primary"
        >
          {counts}
          <span className="sr-only">List stats</span>
          <ChevronRight className="size-3.5 text-faint print:hidden" aria-hidden />
        </button>
      ) : (
        <span className="flex items-center gap-1.5">{counts}</span>
      )}
      <span className="ml-auto flex items-center gap-1" data-print-hide>
        <span className="contents sm:hidden">{variantMenu}</span>
        {display}
      </span>
    </div>
  )
}

export function RosterDisplayMenu({
  layout,
  compactLoadout,
  arrangement,
  hasAttachedUnits,
}: {
  layout: RosterLayout
  compactLoadout: boolean
  arrangement: ShelfArrangement
  hasAttachedUnits: boolean
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="-mr-2" />}>
        <SlidersHorizontal aria-hidden />
        <span className="max-sm:sr-only">Display</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-max">
        <MenuSection label="Display">
          <DropdownMenuCheckboxItem
            checked={layout === 'list'}
            closeOnClick
            onCheckedChange={(checked) => {
              const next = checked ? 'list' : 'cards'
              keepRosterLayout(next)
              posthog.capture('roster_layout_changed', { layout: next })
            }}
          >
            <List /> Show as list
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={compactLoadout}
            closeOnClick
            onCheckedChange={(checked) => {
              keepCompactLoadout(checked)
              posthog.capture('roster_loadout_compact_changed', { compact: checked })
            }}
          >
            <FoldVertical /> Compact loadouts
          </DropdownMenuCheckboxItem>
          {hasAttachedUnits ? (
            <DropdownMenuCheckboxItem
              checked={arrangement === 'attached'}
              closeOnClick
              onCheckedChange={(checked) => {
                const next = checked ? 'attached' : 'role'
                keepRosterArrangement(next)
                posthog.capture('roster_arrangement_changed', { arrangement: next })
              }}
            >
              <Group /> Group attached units
            </DropdownMenuCheckboxItem>
          ) : null}
        </MenuSection>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
