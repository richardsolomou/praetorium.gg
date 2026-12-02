import { useQuery } from '@tanstack/react-query'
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
  const query = useQuery({ ...rosterVariantComparisonQuery(savedId ?? ''), enabled: comparing })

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

  const open = variants.findIndex((variant) => variant.id === savedId)
  const priced = useMemo(
    () => (comparing && units && livePoints !== null ? { picks: comparedPicks(positioned, units), points: livePoints } : null),
    [comparing, livePoints, positioned, units],
  )
  // While the editor prices an edit, the list as last priced stands in, so the marks and the panel change once, not twice.
  // Kept as state set while rendering, React's way to remember a value from an earlier render.
  const [lastPriced, setLastPriced] = useState(priced)
  if (priced?.picks && priced !== lastPriced) setLastPriced(priced)
  const shown = priced?.picks ? priced : comparing ? lastPriced : null
  const live = shown?.picks ?? null
  const comparison = useMemo((): Comparison | null => {
    // A group made or left since it was read keeps the view to what the editor and the read both hold.
    if (!query.data || query.data.members.length !== variants.length) return null
    const withLive = withLiveList(query.data, open, live)
    if (!live || !shown) return withLive
    return {
      ...withLive,
      members: withLive.members.map((member, index) => (index === open ? { ...member, points: shown.points, compared: true } : member)),
    }
  }, [live, open, query.data, shown, variants.length])

  const reference = variants.findIndex((variant) => variant.id === against)
  const marks = useMemo((): RosterMarks | null => {
    if (!comparing || !comparison || !live || reference < 0 || reference === open) return null
    return comparison.members[reference]!.compared ? rosterMarks(comparison, open, reference) : null
  }, [comparing, comparison, live, open, reference])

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
