import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMatch, useNavigate } from '@tanstack/react-router'
import { useCallback, useMemo, useState } from 'react'
import type { RosterPick } from '../../../core/roster'
import { comparedPicks } from '../../../shared/comparedPicks'
import { isOffline } from '../../offline/reads'
import { useMediaQuery } from '../../useMediaQuery'
import { LOADOUT_INLINE } from './builder/useRosterPanes'
import { rosterVariantComparisonQuery } from '../../queries/rosters'
import type { RosterVariant } from './RosterVariantMenu'
import { type Comparison, type RosterMarks, rosterMarks, withLiveList } from './variantCompare'

/**
 * Comparing the open list with the others of its variant group, inside the editor. The mode and the list compared with live
 * in the address, so opening another list of the group keeps comparing. The open list is read from what the editor holds,
 * so its marks follow every edit before it saves.
 */
export function useVariantCompare({
  savedId,
  variants,
  positioned,
  units,
  livePoints,
}: {
  savedId: string | undefined
  variants: readonly RosterVariant[]
  positioned: readonly RosterPick[]
  /** The editor's priced units, or null while they are being priced. */
  units: Parameters<typeof comparedPicks>[1] | null
  livePoints: number | null
}) {
  const navigate = useNavigate()
  const requested = useMatch({ from: '/rosters/$id/', shouldThrow: false, select: (match) => match.search.compare })
  const comparing = Boolean(savedId && requested && variants.length > 1)
  const against = variants.some((variant) => variant.id === requested) ? requested! : (variants[0]?.id ?? '')
  // A phone starts on the marked roster and opens the panel from the strip; a wide screen shows both at once.
  const inline = useMediaQuery(LOADOUT_INLINE, true)
  const [panelChoice, setPanelShown] = useState<boolean | null>(null)
  const panelShown = panelChoice ?? inline
  // The previous read stays up while the list compared with changes, so the view does not empty between reads.
  const query = useQuery({ ...rosterVariantComparisonQuery(savedId ?? '', against), enabled: comparing, placeholderData: keepPreviousData })

  const setAgainst = useCallback(
    (id: string | undefined) =>
      void navigate({
        to: '.',
        search: (previous: Record<string, unknown>) => ({ ...previous, compare: id }),
        replace: true,
        resetScroll: false,
      }),
    [navigate],
  )

  const priced = useMemo(
    () => (comparing && units && livePoints !== null ? { picks: comparedPicks(positioned, units), points: livePoints } : null),
    [comparing, livePoints, positioned, units],
  )
  // While the editor prices an edit, the list as last priced stands in, so the marks and the panel change once, not twice.
  // Kept as state set while rendering, React's way to remember a value from an earlier render.
  const [lastPriced, setLastPriced] = useState(priced)
  if (priced?.picks && priced !== lastPriced) setLastPriced(priced)
  const shown = priced?.picks ? priced : comparing ? lastPriced : null
  const live = shown?.picks ? shown : null
  const comparison = useMemo(
    (): Comparison | null => (query.data && savedId ? withLiveList(query.data, savedId, live) : null),
    [live, query.data, savedId],
  )

  const marks = useMemo((): RosterMarks | null => {
    const open = comparison?.members.find((member) => member.id === savedId)
    const reference = comparison?.members.find((member) => member.id === against)
    if (!comparing || !comparison || !live || !open?.units || !reference?.units || open === reference) return null
    return rosterMarks(comparison, open, reference)
  }, [against, comparing, comparison, live, savedId])

  return {
    comparing,
    against,
    setAgainst,
    start: () => {
      setPanelShown(null)
      setAgainst(variants[0]?.id)
    },
    stop: () => setAgainst(undefined),
    comparison,
    pending: query.isPending,
    unavailable: !comparison && (query.isError || (query.isPending && isOffline())),
    marks,
    panelShown,
    setPanelShown,
  }
}
