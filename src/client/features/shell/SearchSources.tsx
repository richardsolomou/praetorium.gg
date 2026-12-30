import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { toggled } from '../../../core/collections'
import { NON_MATCHED_PLAY_KINDS, type NonMatchedPlayKind } from '../../../core/name'
import { FilterChip } from '../../components/FilterChip'
import { keepHiddenDatasheetSources, useHiddenDatasheetSources } from '../../datasheetSources'
import type { GlobalSearchResult } from '../../functions'

const LABELS: Record<NonMatchedPlayKind, string> = { legends: 'Legends', crucible: 'Crucible' }

/** Search follows the choice the roster picker and faction pages keep on this device. */
export function useSearchSources(results: GlobalSearchResult[]) {
  const hidden = useHiddenDatasheetSources()
  return useMemo(() => {
    const isHidden = ({ nonMatchedPlay }: GlobalSearchResult) => Boolean(nonMatchedPlay && hidden.has(nonMatchedPlay))
    return {
      shown: results.some(isHidden) ? results.filter((result) => !isHidden(result)) : results,
      found: NON_MATCHED_PLAY_KINDS.filter((kind) => results.some((result) => result.nonMatchedPlay === kind)),
    }
  }, [results, hidden])
}

/** Nothing unless the search found one of either kind, so it takes no room from any other search. */
export function SearchSources({ found, className = '' }: { found: readonly NonMatchedPlayKind[]; className?: string }) {
  const hidden = useHiddenDatasheetSources()
  if (!found.length) return null
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      {found.map((kind) => (
        <FilterChip
          key={kind}
          label={LABELS[kind]}
          hint={`Show ${LABELS[kind]} datasheets`}
          pressed={!hidden.has(kind)}
          onToggle={() => keepHiddenDatasheetSources(toggled(hidden, kind))}
        />
      ))}
    </div>
  )
}

export const onlyHiddenFound = (found: readonly NonMatchedPlayKind[]) =>
  `Only ${found.map((kind) => LABELS[kind]).join(' and ')} datasheets match.`

export function ShowHiddenSources({ found }: { found: readonly NonMatchedPlayKind[] }) {
  const hidden = useHiddenDatasheetSources()
  const show = () => keepHiddenDatasheetSources(new Set([...hidden].filter((source) => !found.some((kind) => kind === source))))
  return (
    <Button variant="outline" size="sm" onClick={show}>
      Show them
    </Button>
  )
}
