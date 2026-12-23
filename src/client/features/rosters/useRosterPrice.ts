import { hashKey, useQuery } from '@tanstack/react-query'
import { type Dispatch, type SetStateAction, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RosterPick } from '../../../core/roster'
import { type Fielded, setupPriceQuery } from '../../queries'
import { keptUnits, pricedPicksOf, samePriceContext, survivingUnits } from './builder/pricePlaceholder'
import { settledWarlord, withWarlord } from './builder/usePicks'
import { type KeyedPick, unitsByPick } from './rosterPicks'

const NO_UNITS = [] as const

/**
 * The server's price and legality for the list as it stands.
 *
 * The answer also says how many of each datasheet the list may hold, and settles
 * which unit is the Warlord once the units it judged are known.
 */
export function useRosterPrice({
  setup,
  picks,
  positioned,
  editable,
  frozen,
  selected,
  setPicks,
  settles = true,
}: {
  setup: Parameters<typeof setupPriceQuery>[0]
  picks: readonly KeyedPick[]
  positioned: readonly RosterPick[]
  editable: boolean
  /** A frozen list's fielding, which reads it on the rules version it was played on. */
  frozen: Fielded
  selected: number | null
  setPicks: Dispatch<SetStateAction<KeyedPick[]>>
  /** Whether a price may settle the Warlord yet (`useDeviceCopyTakenIn`). */
  settles?: boolean
}) {
  const priceRequest = setupPriceQuery(frozen ? { ...setup, fielded: frozen } : setup, positioned, editable)
  /** An earlier answer with whatever the list has since let go of taken out of it, or nothing where it priced another setup. */
  const standIn = <T extends { units: readonly { key: number }[] }>(previous: T | null | undefined, previousKey?: readonly unknown[]) => {
    if (!previous || !samePriceContext(previousKey, priceRequest.queryKey)) return undefined
    const kept = survivingUnits(previousKey?.at(-1), positioned)
    if (!kept) return undefined
    const units = keptUnits(previous.units, kept)
    return units === previous.units ? previous : { ...previous, units: [...units] }
  }
  const {
    data: answer,
    dataUpdatedAt: pricedAt,
    isPlaceholderData,
    isPending: priceLoading,
    isError: priceFailed,
    refetch: retryPrice,
  } = useQuery({
    ...priceRequest,
    // A frozen list already carries its cards and its total; the price is only the
    // applied datasheet behind a unit somebody opened.
    enabled: Boolean(setup.catalogueId) && (!frozen || selected !== null),
    /**
     * The last answer, with whatever the list has since let go of taken out of it.
     *
     * The total stays as it was until the new one lands, the same way an added unit
     * is not counted until then: a number one request behind corrects itself, and a
     * number this page worked out for itself could be wrong in ways it cannot know.
     */
    placeholderData: (previous, previousQuery) => standIn(previous, previousQuery?.queryKey),
    // The app's queries run whatever the connection, which turns this off; a price that failed offline asks again here.
    refetchOnReconnect: true,
  })
  // A failed price drops its placeholder, so the last answer is held here: a list that can't be priced, as offline before
  // the rules download, keeps its cards at their last price, which is marked out of date, rather than reading as empty.
  const [last, setLast] = useState<{ answer: NonNullable<typeof answer>; key: readonly unknown[] }>()
  if (answer && !isPlaceholderData && last?.answer !== answer) setLast({ answer, key: priceRequest.queryKey })
  const failedFor = !frozen && priceFailed && !answer ? hashKey(priceRequest.queryKey) : null
  // Worked out again only for another failed request, as the key holds the picks `standIn` reads.
  // oxlint-disable-next-line react/memo-dependencies, react-hooks/exhaustive-deps
  const held = useMemo(() => (failedFor ? standIn(last?.answer, last?.key) : undefined), [failedFor, last])
  const priced = answer ?? held
  /** Whether the units and total shown are an earlier price's, as while the list reprices or after its price failed. */
  const pricePending = isPlaceholderData || held !== undefined
  // The picks the last settled price was built from, which a placeholder keeps units of (`placeholderData`).
  const [pricedFrom, setPricedFrom] = useState(positioned)
  if (priced && !pricePending && pricedFrom !== positioned) setPricedFrom(positioned)
  /** While the list reprices, the pick each place's kept unit was priced from, so an edit can tell a stale unit. */
  const pricedPicks = useMemo(
    () => (pricePending ? pricedPicksOf(pricedFrom, positioned) : undefined),
    [pricePending, pricedFrom, positioned],
  )
  const evaluatedPicks = useRef(new Map(picks.map((pick) => [pick.key, pick])))
  const evaluatedAt = useRef(0)
  const evaluatedFor = useRef<typeof priced>(undefined)
  useLayoutEffect(() => {
    // A list the cache already priced, as one returned to by giving a VS pick's Warlord up, answers at its earlier time with
    // its own answer, so it is settled; a settling that changes nothing keeps the same answer, so it is not settled again.
    if (!settles || !priced || pricePending || (pricedAt <= evaluatedAt.current && evaluatedFor.current === priced)) return
    const regrouped = picks.length !== evaluatedPicks.current.size || picks.some((pick) => !evaluatedPicks.current.has(pick.key))
    evaluatedAt.current = Math.max(evaluatedAt.current, pricedAt)
    evaluatedFor.current = priced
    evaluatedPicks.current = new Map(picks.map((pick) => [pick.key, pick]))
    const placed = unitsByPick(priced.units, picks.length)
    const warlord = editable ? settledWarlord(picks, placed, regrouped) : null
    if (warlord)
      setPicks((current) =>
        current.map((pick, at) => {
          const toggle = placed[at]?.toggles.find((candidate) => candidate.name === 'Warlord')
          return toggle ? withWarlord(pick, placed[at], toggle.key, at === warlord.index) : pick
        }),
      )
  }, [editable, picks, pricePending, priced, pricedAt, setPicks, settles])

  const unitLimits = useMemo(
    () => new Map(!priceFailed ? priced?.unitLimits?.map((unit) => [unit.id, unit.limit]) : []),
    [priceFailed, priced?.unitLimits],
  )
  const limitUnlocks = useMemo(
    () =>
      new Map(!priceFailed ? priced?.unitLimits?.flatMap((unit) => (unit.unlockedBy ? [[unit.id, unit.unlockedBy] as const] : [])) : []),
    [priceFailed, priced?.unitLimits],
  )
  const listedAs = useMemo(
    () => new Map(!priceFailed ? priced?.unitLimits?.flatMap((unit) => (unit.listedAs ? [[unit.id, unit.listedAs] as const] : [])) : []),
    [priceFailed, priced?.unitLimits],
  )
  const units = priced?.units ?? NO_UNITS
  /** The priced units by pick, with a gap at a pick the price could not build. */
  const pickUnits = useMemo(() => unitsByPick(units, picks.length), [units, picks.length])

  // What each datasheet the builder fields by VS Data starts as when added.
  const firstPicks = useMemo(
    () => new Map(!priceFailed ? priced?.unitLimits?.flatMap((unit) => (unit.vs ? [[unit.id, unit.vs] as const] : [])) : []),
    [priceFailed, priced?.unitLimits],
  )
  return {
    priceRequest,
    priced,
    units,
    pickUnits,
    pricePending,
    /** The units and total are an earlier price's because the list's own price failed. */
    priceOutOfDate: held !== undefined,
    pricedPicks,
    priceLoading,
    priceFailed,
    retryPrice,
    unitLimits,
    limitUnlocks,
    listedAs,
    firstPicks,
    evaluatedPicks,
  }
}
