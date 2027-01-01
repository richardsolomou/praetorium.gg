import { FoldVertical, Group, List, Search, SlidersHorizontal } from 'lucide-react'
import { posthog } from 'posthog-js'
import { createContext, type ReactNode, useContext } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger, MenuSection } from '../../components/Menu'
import { SearchField } from '../../components/SearchField'
import { countLabel } from '../../text'
import type { ShelfArrangement } from './builder/shelves'
import { keepCompactLoadout, keepRosterArrangement, keepRosterLayout, type RosterLayout } from './rosterArrangement'

/** Read where the shelves draw it, so a change to the bar leaves the memoised shelves as they were. */
export const ListBar = createContext<ReactNode>(null)

export const ListBarSlot = () => useContext(ListBar)

// Focused as it mounts, within the press that opened it, since a phone raises its keyboard for nothing later.
const focusField = (row: HTMLDivElement | null) => row?.querySelector('input')?.focus()

/**
 * Above a roster's units, and scrolled away with them: what the list adds up to, its variants and history, and how it is
 * shown. A search opened from it stays in view.
 */
export function RosterListBar({
  units,
  models,
  variantMenu,
  historyButton,
  find,
  onFind,
  display,
  layout,
}: {
  units: number
  /** Absent until the list is priced. */
  models?: number
  variantMenu: ReactNode
  /** The list's version history, which only its owner reads. */
  historyButton: ReactNode
  /** What is typed to find a unit in the list; null while the field is put away. */
  find: string | null
  /** Absent from a list with no units. */
  onFind?: (query: string | null) => void
  display: ReactNode
  layout: RosterLayout
}) {
  return (
    <>
      <div
        data-slot="roster-list-bar"
        // A container, so its buttons drop their labels by the room this column has rather than the screen's.
        // A shelf of cards starts with room of its own, which the bar sits partly in; a list's shelf has none.
        className={cn('@container flex min-h-9 flex-wrap items-center gap-x-1 text-xs text-dim', layout === 'cards' && '-mb-2')}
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
          {onFind ? (
            <Button
              variant={find === null ? 'ghost' : 'secondary'}
              size="xs"
              className="text-bone"
              aria-pressed={find !== null}
              onClick={() => onFind(find === null ? '' : null)}
            >
              <Search aria-hidden />
              <span className="@max-[22.5rem]:sr-only">Find</span>
            </Button>
          ) : null}
          {display}
        </span>
      </div>
      {onFind && find !== null ? (
        <div ref={focusField} data-print-hide className="sticky top-0 z-20 -mx-(--gutter) bg-void px-(--gutter) pt-2 pb-1">
          <SearchField
            value={find}
            onChange={onFind}
            placeholder="Find by name, wargear, keyword…"
            label="Find a unit in this roster"
            clearLabel="Show every unit"
            maxLength={80}
            inputClassName="h-9"
          />
        </div>
      ) : null}
    </>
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
        <span className="@max-[22.5rem]:sr-only">Display</span>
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
