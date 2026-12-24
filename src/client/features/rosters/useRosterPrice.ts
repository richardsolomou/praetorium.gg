import { hashKey, replaceEqualDeep, useQuery, useQueryClient } from '@tanstack/react-query'
import { type Dispatch, type SetStateAction, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
  // A frozen list already carries its cards and its total; the price is only the
  // applied datasheet behind a unit somebody opened.
  const enabled = Boolean(setup.catalogueId) && (!frozen || selected !== null)
  const {
    data: answer,
    dataUpdatedAt: pricedAt,
    isPlaceholderData,
    isPending: priceLoading,
    isError: requestFailed,
    refetch: retryPrice,
  } = useQuery({
    ...priceRequest,
    enabled,
    /**
     * The last answer, with whatever the list has since let go of taken out of it.
     *
     * The total stays as it was until the new one lands, the same way an added unit
     * is not counted until then: a number one request behind corrects itself, and a
     * number this page worked out for itself could be wrong in ways it cannot know.
     */
    placeholderData: (previous, previousQuery) => standIn(previous, previousQuery?.queryKey),
  })
  // Reconnecting asks again for a list without an answer of its own, as one that failed offline. The app's queries run
  // whatever the connection, which turns the query's own reconnect refetch off, and a refetch joins a read under way
  // unless the query holds data, so one begun offline, which can wait on the device's rules with no end, is cancelled first.
  const queryClient = useQueryClient()
  const askAgain = useEffectEvent(() => {
    if (!enabled || (answer && !isPlaceholderData)) return
    void queryClient.cancelQueries({ queryKey: priceRequest.queryKey, exact: true }).then(() => retryPrice())
  })
  // The browser's own event, as React Query's online state starts online in every page and hears the connection only
  // while something listens, so a builder opened offline would never hear it come back.
  useEffect(() => {
    const online = () => askAgain()
    window.addEventListener('online', online)
    return () => window.removeEventListener('online', online)
  }, [])
  // A failed price drops its placeholder, so the last answer is held here: a list that can't be priced, as offline before
  // the rules download, keeps its cards at their last price, which is marked out of date, rather than reading as empty.
  const [last, setLast] = useState<{ answer: NonNullable<typeof answer>; key: readonly unknown[] }>()
  if (answer && !isPlaceholderData && last?.answer !== answer) setLast({ answer, key: priceRequest.queryKey })
  // A price settles as null where the service can't price the list, as without its army's catalogue, which is failing too.
  const failedFor = !frozen && !answer && (requestFailed || answer === null) ? hashKey(priceRequest.queryKey) : null
  // Both read as failed, so a list holding an earlier price still offers Retry and drops the limits that price no longer proves.
  const priceFailed = requestFailed || failedFor !== null
  // Worked out again only for another failed request, as the key holds the picks `standIn` reads.
  // oxlint-disable-next-line react/memo-dependencies, react-hooks/exhaustive-deps
  const held = useMemo(() => (failedFor ? standIn(last?.answer, last?.key) : undefined), [failedFor, last])
  // Held only while the answer is missing or null, which then still reads as unpriced where nothing is held.
  const priced = held ?? answer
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
  // Each price is a new answer, so a unit it leaves as it was keeps its object, and with it its card as drawn.
  const answered = priced?.units ?? NO_UNITS
  const [kept, setKept] = useState({ from: answered, units: answered })
  const units = kept.from === answered ? kept.units : replaceEqualDeep(kept.units, answered)
  if (kept.from !== answered) setKept({ from: answered, units })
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
