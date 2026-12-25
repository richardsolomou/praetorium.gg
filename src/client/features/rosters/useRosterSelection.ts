import { useState } from 'react'
import { toggled } from '../../../core/collections'
import { ROSTER_BATCH_MAX, type RosterBatchAction } from '../../../core/rosterLibrary'
import type { RosterActions, SavedRoster } from './rosterLibrary'

/** The rosters ticked to be changed together. */
export function useRosterSelection({
  shown,
  onScreen,
  batch,
}: {
  shown: readonly SavedRoster[]
  onScreen: readonly string[]
  batch: RosterActions['batch']
}) {
  const [active, setActive] = useState(false)
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set())
  const selected = shown.filter((roster) => ids.has(roster.id))
  // Select all reaches only the rosters on screen, up to what one batch change accepts.
  const selectable = onScreen.slice(0, ROSTER_BATCH_MAX)
  const stop = () => {
    setActive(false)
    setIds(new Set())
    batch.reset()
  }
  return {
    active,
    selected,
    start: (id?: string) => {
      if (id !== undefined) setIds(new Set([id]))
      setActive(true)
    },
    stop,
    change: (action: RosterBatchAction, chosen: string[]) => batch.mutate({ ids: chosen, action }, { onSuccess: stop }),
    of: (id: string) =>
      active
        ? {
            checked: ids.has(id),
            disabled: batch.isPending || (!ids.has(id) && selected.length >= ROSTER_BATCH_MAX),
            onCheckedChange: (checked: boolean) => setIds((current) => toggled(current, id, checked)),
          }
        : undefined,
    selectAll: (all: boolean) => setIds(new Set(all ? selectable : [])),
    allSelected: selectable.length > 0 && selectable.every((id) => ids.has(id)),
    someSelected: selectable.some((id) => ids.has(id)),
  }
}
