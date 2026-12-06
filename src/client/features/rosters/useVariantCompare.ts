import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMatch, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { posthog } from 'posthog-js'
import type { RosterPick } from '../../../core/roster'
import { comparedPicks } from '../../../shared/comparedPicks'
import { isOffline } from '../../offline/reads'
import { useMediaQuery } from '../../useMediaQuery'
import { LOADOUT_INLINE } from './builder/useRosterPanes'
import { rosterVariantComparisonKey } from '../../queries/queryKeys'
import { rosterVariantComparisonQuery } from '../../queries/rosters'
import type { KeyedPick } from './rosterPicks'
import type { RosterVariant } from './RosterVariantMenu'
import { type Comparison, type RosterMarks, rosterMarks, withLiveList } from './variantCompare'

/**
 * Where comparing stands: read and marked, still reading or pricing, offline before the group was read, failed to read,
 * unable to build the list compared with from the current army data, unable to build the open list as saved, or unable to
 * price the open list, so nothing can be marked.
 */
export type CompareStatus = 'ready' | 'loading' | 'offline' | 'failed' | 'unbuildable' | 'unbuilt' | 'unpriced'

/** The list a list is compared with unless the player chooses another: the base, or from the base its first variant. */
export const defaultAgainst = (variants: readonly RosterVariant[], open: string | undefined) =>
  (variants[0]?.id === open ? variants[1]?.id : variants[0]?.id) ?? ''

/** The list another list is compared with once it opens: the same one, unless it is that one. */
export const compareFor = (variants: readonly RosterVariant[], against: string, id: string) =>
  id === against ? defaultAgainst(variants, id) : against

/**
 * Comparing the open list with the others of its variant group, inside the editor. The mode and the list compared with live
 * in the address, so opening another list of the group keeps comparing. The open list is read from what the editor holds,
 * so its marks follow every edit before it saves.
 */
export function useVariantCompare({
  savedId,
  variants,
  picks,
  takenIn,
  annotated,
  units,
  livePoints,
  builtAsSaved,
  listBook,
  priceFailed,
  retryPrice,
}: {
  savedId: string | undefined
  variants: readonly RosterVariant[]
  /** The editor's picks with their own keys, which a mark follows. */
  picks: readonly KeyedPick[]
  /** How many times the editor has taken in a list whole, numbering its units afresh. */
  takenIn: number
  /** The same picks by position with their starting transports, as a saved list keeps them. */
  annotated: readonly RosterPick[]
  /** The editor's priced units, or null while they are being priced. */
  units: Parameters<typeof comparedPicks>[1] | null
  livePoints: number | null
  /** Whether the editor's price built every unit as saved, rather than setting aside something the data no longer offers. */
  builtAsSaved: boolean
  /** The list's own book, which a unit may name or leave out. */
  listBook: string
  /** Whether the editor's price failed, and how to ask for it again. */
  priceFailed: boolean
  retryPrice: () => void
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const requested = useMatch({ from: '/rosters/$id/', shouldThrow: false, select: (match) => match.search.compare })
  const comparing = Boolean(savedId && requested && variants.length > 1)
  // A list is never compared with itself: one carried over from the list compared with before falls back to the default.
  const against =
    requested && requested !== savedId && variants.some((variant) => variant.id === requested)
      ? requested
      : defaultAgainst(variants, savedId)
  // A phone starts on the marked roster and opens the panel from the strip; a wide screen shows both at once.
  const inline = useMediaQuery(LOADOUT_INLINE, true)
  const [panelChoice, setPanelShown] = useState<boolean | null>(null)
  const panelShown = panelChoice ?? inline
  // The header's Variants menu reads the group too, for each list's points and changes, without comparing.
  const [listing, setListing] = useState(false)
  const reading = Boolean(savedId && variants.length > 1 && (comparing || listing))
  // The previous read stays up while the list compared with changes, so the view does not empty between reads.
  const query = useQuery({ ...rosterVariantComparisonQuery(savedId ?? '', against), enabled: reading, placeholderData: keepPreviousData })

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
    () =>
      reading && units && livePoints !== null
        ? {
            picks: comparedPicks(annotated, units, listBook),
            points: livePoints,
            keys: picks.map((pick) => pick.key),
            takenIn,
          }
        : null,
    [annotated, reading, listBook, livePoints, picks, takenIn, units],
  )
  // While the editor prices an edit, the list as last priced stands in, so the marks and the panel change once, not twice.
  // Kept as state set while rendering, React's way to remember a value from an earlier render. Its marks follow each unit
  // by its key, so a unit removed meanwhile takes its mark with it rather than passing it to the next one.
  const [lastPriced, setLastPriced] = useState(builtAsSaved ? priced : null)
  // Only a list built as saved is remembered, so one priced with something set aside never stands in later.
  if (priced?.picks && builtAsSaved && priced !== lastPriced) setLastPriced(priced)
  // A list priced with something set aside is not the list as saved, so it is not compared, as no other list would be.
  const shown = !builtAsSaved ? null : priced?.picks ? priced : reading ? lastPriced : null
  const live = shown?.picks ? shown : null
  const comparison = useMemo((): Comparison | null => {
    if (!query.data || !savedId) return null
    // A list priced with something set aside has no units or total to compare, whatever an earlier read held for it.
    if (!builtAsSaved)
      return {
        ...query.data,
        members: query.data.members.map((member) => (member.id === savedId ? { ...member, units: null, points: null } : member)),
      }
    return withLiveList(query.data, savedId, live)
  }, [builtAsSaved, live, query.data, savedId])
  const open = comparison?.members.find((member) => member.id === savedId)
  const reference = comparison?.members.find((member) => member.id === against)

  const marks = useMemo((): RosterMarks | null => {
    // A failed price leaves no cards of the list as edited, so no mark is drawn against them.
    if (!comparing || priceFailed || !comparison || !live || !open?.units || !reference?.units || open === reference) return null
    // Marks held from before the editor took in a list whole may name units by keys that now belong to others, so they wait
    // for its price; an edit here never reuses a key, so its held marks stay.
    if (live.takenIn !== takenIn) return null
    return rosterMarks(comparison.datasheets, open.units, reference.units, live.keys)
  }, [comparing, comparison, live, open, priceFailed, reference, takenIn])

  // A fresh read without the list compared with, or holding only the open list, as after a split in another tab, ends
  // comparing: the group the editor knows is no longer the group there is.
  const gone = Boolean(
    comparing &&
    query.data &&
    !query.isPlaceholderData &&
    (!query.data.members.some((member) => member.id === against) || query.data.members.length < 2),
  )
  useEffect(() => {
    if (gone) setAgainst(undefined)
  }, [gone, setAgainst])
  // A list in the address the editor's group no longer holds gives way to the default; the address then names that one, so
  // what it says is what is compared.
  useEffect(() => {
    if (comparing && !gone && requested !== against) setAgainst(against)
  }, [against, comparing, gone, requested, setAgainst])

  const status = ((): CompareStatus => {
    if (!comparison && isOffline()) return 'offline'
    if (!builtAsSaved) return 'unbuilt'
    if (priceFailed) return 'unpriced'
    // A read that failed for want of a connection says so; one that failed otherwise, or found no group to read, says so even
    // with an earlier or seeded read still on screen.
    if (query.isError && isOffline()) return 'offline'
    if (query.isError || (query.isSuccess && query.data === null)) return 'failed'
    if (!comparison) return 'loading'
    // With no price of the open list yet, or only one from before a list was taken in whole, the marks wait for its price.
    if (!live || live.takenIn !== takenIn) return 'loading'
    if (reference) return reference.units ? 'ready' : 'unbuildable'
    // A list outside the lists already read is read anew, the earlier read standing in meanwhile, which needs a connection.
    return isOffline() ? 'offline' : 'loading'
  })()

  return {
    comparing,
    against,
    setAgainst,
    start: () => {
      posthog.capture('roster_variant_comparison_started', { other_variants: variants.length - 1 })
      setPanelShown(null)
      setAgainst(defaultAgainst(variants, savedId))
    },
    stop: () => setAgainst(undefined),
    comparison,
    status,
    retry: () => (status === 'unpriced' ? retryPrice() : void query.refetch()),
    /**
     * Puts the group as read on screen for another list of it before that list opens, so its marks and panel show at once;
     * stale from the start, so the opened list reads its own group afresh.
     */
    seed: (target: string, targetAgainst: string) => {
      const data = query.data
      const key = rosterVariantComparisonKey(target, targetAgainst)
      if (!data || queryClient.getQueryData(key)) return
      if (!data.members.some((member) => member.id === target) || !data.members.some((member) => member.id === targetAgainst)) return
      queryClient.setQueryData(key, data, { updatedAt: 0 })
    },
    marks,
    /** Reads the group while the header's Variants menu is open, so its lists show their points and changes. */
    setListing,
    panelShown,
    setPanelShown,
    /** Whether the panel sits beside the roster, rather than over it as on a phone. */
    inline,
  }
}
