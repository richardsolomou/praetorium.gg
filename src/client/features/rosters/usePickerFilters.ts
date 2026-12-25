import { useCallback, useMemo, useState } from 'react'
import { toggled } from '../../../core/collections'
import { NON_MATCHED_PLAY_KINDS } from '../../../core/name'
import { keepHiddenDatasheetSources, useHiddenDatasheetSources } from '../../datasheetSources'
import type { PickerFilter } from './builder/Picker'

/** Legends and Crucible are a setting of this device; every other filter lasts as long as the builder is open. */
export function usePickerFilters() {
  const [localFilters, setLocalFilters] = useState<Set<PickerFilter>>(new Set())
  const hiddenSources = useHiddenDatasheetSources()
  const pickerFilters = useMemo(
    () => new Set<PickerFilter>([...localFilters, ...NON_MATCHED_PLAY_KINDS.filter((kind) => !hiddenSources.has(kind))]),
    [localFilters, hiddenSources],
  )
  const togglePickerFilter = useCallback(
    (filter: PickerFilter) => {
      if (filter === 'legends' || filter === 'crucible') keepHiddenDatasheetSources(toggled(hiddenSources, filter))
      else setLocalFilters((current) => toggled(current, filter))
    },
    [hiddenSources],
  )
  return { hiddenSources, pickerFilters, togglePickerFilter }
}
