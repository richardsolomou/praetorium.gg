import { FoldVertical, Group, List, SlidersHorizontal } from 'lucide-react'
import { posthog } from 'posthog-js'
import { createContext, type ReactNode, useContext } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger, MenuSection } from '../../components/Menu'
import { countLabel } from '../../text'
import type { ShelfArrangement } from './builder/shelves'
import { keepCompactLoadout, keepRosterArrangement, keepRosterLayout, type RosterLayout } from './rosterArrangement'

/** Read where the shelves draw it, so a change to the bar leaves the memoised shelves as they were. */
export const ListBar = createContext<ReactNode>(null)

export const ListBarSlot = () => useContext(ListBar)

/** Above a roster's units, and scrolled away with them: what the list adds up to, its variants and history, and how it is shown. */
export function RosterListBar({
  units,
  models,
  variantMenu,
  historyButton,
  display,
  layout,
}: {
  units: number
  /** Absent until the list is priced. */
  models?: number
  variantMenu: ReactNode
  /** The list's version history, which only its owner reads. */
  historyButton: ReactNode
  display: ReactNode
  layout: RosterLayout
}) {
  return (
    <div
      data-slot="roster-list-bar"
      // A shelf of cards starts with room of its own, which the bar sits partly in; a list's shelf has none.
      className={cn('flex min-h-9 flex-wrap items-center gap-x-1 text-xs text-dim', layout === 'cards' && '-mb-2')}
    >
      {/* One line high, so where the buttons leave no room the models wrap out of sight rather than the buttons onto a second row. */}
      <span className="flex h-[1lh] min-w-13 flex-1 flex-wrap gap-x-1.5 overflow-hidden whitespace-nowrap">
        <span>{countLabel(units, 'unit')}</span>
        {models === undefined ? null : (
          <span className="flex gap-1.5">
            <span aria-hidden>·</span>
            <span>{countLabel(models, 'model')}</span>
          </span>
        )}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1" data-print-hide>
        {variantMenu}
        {historyButton}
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
      <DropdownMenuTrigger render={<Button variant="ghost" size="xs" className="-mr-2" />}>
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
