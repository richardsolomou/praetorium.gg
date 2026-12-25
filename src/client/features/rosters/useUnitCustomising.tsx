import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { RemoveCustomisation, useCustomiseMode } from './builder/CustomUnit'
import type { KeyedPick } from './rosterPicks'

/**
 * Customise mode is the open pane's, never the unit's, so anything drawn for it hangs on `customising` and not on
 * `pick.custom`, which a customised unit keeps outside the mode.
 */
export function useUnitCustomising({
  picks,
  takenIn,
  open,
  enabled,
  onSelect,
  onRemove,
}: {
  picks: readonly KeyedPick[]
  takenIn: number
  /** The position of the unit whose loadout the pane shows. */
  open: number | null
  enabled: boolean
  onSelect: (index: number) => void
  onRemove: (index: number) => void
}) {
  const { customising, start, done: doneCustomising } = useCustomiseMode(enabled && open !== null ? picks[open]?.key : undefined, takenIn)
  // The pane keeps its scroll from unit to unit, so Customise on a unit it isn't showing draws it afresh, at the statline it changes first.
  const [paneDrawn, setPaneDrawn] = useState(0)
  // Read from a ref so the menu's handlers keep one identity as the selection moves, and the unit cards aren't redrawn.
  const latest = useRef({ picks, takenIn, open })
  useLayoutEffect(() => {
    latest.current = { picks, takenIn, open }
  }, [picks, takenIn, open])
  const customise = useCallback(
    (index: number) => {
      const key = latest.current.picks[index]?.key
      if (key === undefined) return
      if (index !== latest.current.open) setPaneDrawn((drawn) => drawn + 1)
      onSelect(index)
      start(key)
    },
    [onSelect, start],
  )
  // Asked while that unit is open in customise mode, the mode and the pane stay, showing it as printed.
  const [removing, setRemoving] = useState<{ key: number; takenIn: number } | null>(null)
  // A list taken in afresh numbers its units anew, so the key asked about may since name another unit.
  const removingAt = removing && removing.takenIn === takenIn ? picks.findIndex((pick) => pick.key === removing.key) : -1
  const removeCustom = useCallback((index: number) => {
    const key = latest.current.picks[index]?.key
    if (key !== undefined) setRemoving({ key, takenIn: latest.current.takenIn })
  }, [])
  const removeDialog = (
    <RemoveCustomisation
      open={removingAt >= 0 && enabled}
      onClose={() => setRemoving(null)}
      onConfirm={() => {
        onRemove(removingAt)
        setRemoving(null)
      }}
    />
  )
  return { customising, doneCustomising, paneDrawn, customise, removeCustom, removeDialog }
}
