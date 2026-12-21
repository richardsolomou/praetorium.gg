import { Bookmark, EllipsisVertical, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { memo } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { RosterPick } from '../../../../core/roster'
import { loadoutNoun, type PickerLoadout } from './pickerRows'
import { PointsChip } from './PointsChip'
import { DropdownMenuItem } from '../../../components/Menu'

type Props = {
  loadout: PickerLoadout
  /** The datasheet's name, absent when this rules version does not offer it. */
  datasheet: string | null
  /** The datasheet of each unit in an attached unit, which stands as a row of its own rather than under one datasheet. */
  members?: readonly string[]
  addable: boolean
  /** Points beyond the list's room, shown without blocking the add. */
  over?: number | null
  unavailableReason: string | null
  onPreview: (entryId: string, name: string) => void
  /** Adds the saved picks, named for the notice that adding from Read switches to Edit. */
  onApply: (picks: readonly RosterPick[], name: string) => void
  onRename: (loadout: PickerLoadout) => void
  onDelete: (loadout: PickerLoadout) => void
}

/** A saved loadout, laid out like the datasheet row it sits under so both read and tab the same way. */
export const LoadoutRow = memo(function LoadoutRow({
  loadout,
  datasheet,
  members,
  addable,
  over = null,
  unavailableReason,
  onPreview,
  onApply,
  onRename,
  onDelete,
}: Props) {
  const noun = loadoutNoun(loadout)
  const Icon = members ? Users : Bookmark
  const name = (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <Icon className="size-3.5 shrink-0 text-faint" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-xs leading-tight font-semibold">{loadout.name}</span>
        {members ? <span className="mt-0.5 block text-2xs text-dim">{members.join(' · ')}</span> : null}
        {unavailableReason ? <span className="mt-1 block text-2xs font-normal normal-case text-discarded">{unavailableReason}</span> : null}
      </span>
    </span>
  )
  const row = (
    <div
      data-saved-loadout={loadout.name}
      className={`flex flex-wrap items-center gap-1.5 border-b border-edge bleed-px-2.5 py-1.5 hover:bg-raised ${members ? 'phone-bleed' : ''}`}
    >
      {datasheet ? (
        <button
          type="button"
          className="flex min-w-12 flex-1 items-center text-left hover:text-info"
          aria-label={`View ${datasheet} datasheet for saved ${noun} ${loadout.name}`}
          onClick={() => onPreview(loadout.picks[0].entryId, datasheet)}
        >
          {name}
        </button>
      ) : (
        <span className="flex min-w-12 flex-1">{name}</span>
      )}
      <span className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Saved ${noun} actions for ${loadout.name}`}
                className="size-6 text-faint hover:text-bone"
              />
            }
          >
            <EllipsisVertical />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={() => onRename(loadout)}>
              <Pencil /> Rename {noun}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => onDelete(loadout)}>
              <Trash2 /> Delete {noun}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <PointsChip points={loadout.points} over={over} />
        <Button
          size="sm"
          className="shrink-0 px-2"
          aria-label={`Add saved ${noun} ${loadout.name}`}
          disabled={!addable}
          onClick={() => onApply(loadout.picks, loadout.name)}
        >
          <Plus className="size-3" />
          Add
        </Button>
      </span>
    </div>
  )
  // A unit's own loadout hangs off its datasheet row; an attached unit's stands on its own.
  // A unit's own loadouts hang off its runner, so on a phone they keep their indent and run out to the right edge only.
  return members ? row : <div className="runner ml-1 max-sm:-mr-(--gutter,0px)">{row}</div>
})
