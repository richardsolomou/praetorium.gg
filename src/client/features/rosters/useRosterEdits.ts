import { hasWarlordToggle } from '../../../core/unitChoices'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { toast } from 'sonner'
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { attachedUnitCount } from '../../../core/attachedUnits'
import { canTransport } from '../../../core/battleUnits'
import type { RosterPick } from '../../../core/roster'
import { frozenUnits } from '../../../core/rosterSnapshot'
import { unitBattleDetailsQuery } from '../../queries'
import { advanceOnboarding } from '../onboarding/onboarding'
import { plansRedeploy, type ReserveStart } from '../../../core/startingPlan'
import { editedPicks, putBacks, startedList, startTags } from './builder/startModel'
import { samePriceContext } from './builder/pricePlaceholder'
import { removedUnit } from './builder/removedUnit'
import { offerUndo } from './builder/offerUndo'
import { type AttachLink, batchFits, heldWith, pickEditor, requestedUnit } from './builder/usePicks'
import type { FrozenRoster } from './ListBuilder'
import type { KeyedPick } from './rosterPicks'
import type { useRosterPrice } from './useRosterPrice'

/** Stands in where no unit is a transport, whose capacity is all the judgement reads of them. */
const NO_DETAILS: Parameters<typeof frozenUnits>[2] = []

// The judgement of where units start and the add queue read refs while rendering and settle state once a price lands.
// oxlint-disable react/refs, react/set-state-in-effect, react/memo-dependencies

/**
 * Adds wait in a queue for the price that describes the list they are added to, because only that price says whether the
 * roster's limits leave room for them.
 */
export function useRosterEdits({
  picks,
  setPicks,
  annotated,
  held,
  allocateKey,
  takenIn,
  catalogueId,
  price: {
    priced,
    units,
    pickUnits,
    pricePending,
    pricedPicks,
    priceLoading,
    priceFailed,
    priceRequest,
    unitLimits,
    limitUnlocks,
    listedAs,
    firstPicks,
  },
  frozen,
  building,
  editable,
  locked,
  requested,
  onRequestedAdd,
  setSelected,
}: {
  picks: KeyedPick[]
  setPicks: Dispatch<SetStateAction<KeyedPick[]>>
  annotated: readonly RosterPick[]
  held: Readonly<Record<string, number>>
  allocateKey: () => number
  /** Counts each time the list is taken in whole, which numbers its units afresh. */
  takenIn: number
  catalogueId: string
  price: ReturnType<typeof useRosterPrice>
  frozen?: FrozenRoster
  building: boolean
  editable: boolean
  locked: boolean
  requested?: { entryId: string; onSettled: () => void }
  /** Told when a requested datasheet is added, so a list being read can switch to Edit. */
  onRequestedAdd?: (entryId: string) => void
  setSelected: (index: number | null) => void
}) {
  const edit = useMemo(
    () =>
      pickEditor(
        setPicks,
        {
          catalogueId,
          units: pickUnits,
          limits: pricePending ? undefined : unitLimits,
          listedAs,
          firstPicks,
          repricing: pricedPicks ?? pricePending,
        },
        allocateKey,
      ),
    [allocateKey, catalogueId, firstPicks, listedAs, pickUnits, pricePending, pricedPicks, setPicks, unitLimits],
  )
  const carried = units.some(canTransport)
  const { data: battleDetails, isPlaceholderData: battleDetailsPending } = useQuery({
    ...unitBattleDetailsQuery(
      catalogueId,
      picks.map((pick) => pick.entryId),
    ),
    enabled: !frozen && carried,
    placeholderData: keepPreviousData,
  })
  // A crawler that caches responses by address alone can answer with another list's price, naming places this list lacks.
  const pricedOtherPicks = priced?.units.some((unit) => picks[unit.key] === undefined) ?? false
  // Reported, so a price held back here stays as visible as the crash it replaces.
  useEffect(() => {
    if (pricedOtherPicks) posthog.captureException(new Error('A roster price names picks this list lacks'), { operation: 'roster_starts' })
  }, [pricedOtherPicks])
  // Deferred so the cards draw and scroll first, with the last judgement on screen until the next follows.
  const judgedDetails = useDeferredValue(battleDetails)
  const pricedOnly = pricePending || pricedOtherPicks
  const startsPending = pricedOnly || (carried && (battleDetailsPending || !judgedDetails || judgedDetails !== battleDetails))
  // The picks the last judgement described, so the next one knows which units the player has since changed.
  const judgedPicks = useRef(picks)
  // Judged only once the price and details describe these picks, so positions line up.
  const planned = useMemo(() => {
    if (frozen || !priced || startsPending) return null
    return {
      units: frozenUnits(annotated, priced.units, judgedDetails ?? NO_DETAILS),
      scoutsTransport: judgedDetails?.find((detail) => detail.scoutsTransport)?.scoutsTransport,
      cardOf: (at: number) => picks[priced.units[at]!.key]!.key,
    }
  }, [annotated, frozen, judgedDetails, picks, priced, startsPending])
  const currentStarts = useMemo(
    () => planned && startedList(planned.units, planned.cardOf, editedPicks(judgedPicks.current, picks), planned.scoutsTransport),
    [picks, planned],
  )
  if (currentStarts) judgedPicks.current = picks
  // Kept while an edit is priced, as the dialog planning starts stays open through it.
  const shownPlanned = useRef(planned)
  if (planned) shownPlanned.current = planned
  // The last judgement stays on screen while an edit is priced; it names units by key, so it still means the same units.
  const shownStarts = useRef(currentStarts)
  if (currentStarts) shownStarts.current = currentStarts
  const currentTags = useMemo(
    () =>
      !frozen && priced && !pricedOnly
        ? startTags(frozenUnits(annotated, priced.units, NO_DETAILS), (at) => picks[priced.units[at]!.key]!.key)
        : null,
    [annotated, frozen, picks, priced, pricedOnly],
  )
  const shownTags = useRef(currentTags)
  if (currentTags) shownTags.current = currentTags
  const frozenStarts = useMemo(
    () => (frozen ? { tags: startTags(frozen.units), scoutsFor: startedList(frozen.units).scoutsFor } : null),
    [frozen],
  )
  // An edit that leaves a unit unable to start where it was planned puts it back on the battlefield, but no details at all
  // means the army data could not be read, which says nothing about what fits in a transport.
  const going = useMemo(
    () => (currentStarts && (!carried || battleDetails?.length) ? putBacks(currentStarts.dropped, picks) : []),
    [battleDetails?.length, carried, currentStarts, picks],
  )
  useEffect(() => {
    if (!building || !going.length) return
    edit.putBack(going.map(({ pick }) => pick.key))
    // Keyed by unit, so an effect that runs twice shows one toast.
    for (const { name: unit, place, pick } of going) {
      const lost = pick.embarkedIn === undefined ? `can no longer start in ${place}` : `no longer fits in ${place}`
      toast(`${unit} ${lost}, so it starts on the battlefield.`, { id: `put-back-${pick.key}`, duration: 3000, className: 'ph-no-capture' })
    }
  }, [building, edit, going])
  const starts = shownTags.current
    ? { tags: shownTags.current, scoutsFor: shownStarts.current?.scoutsFor, aboard: shownStarts.current?.aboard }
    : null
  const editor = useRef(edit)
  const listed = useRef({ picks, pickUnits })
  /**
   * Read once the edit has landed, since no edit is a reliable step of a list's size: duplicating an attached character
   * adds a pick to a unit already there, and dropping the unit it joined leaves it standing alone.
   */
  const reporting = useRef<{
    event: 'roster_unit_added' | 'roster_unit_removed' | 'roster_unit_restored' | 'roster_unit_duplicated'
    reference?: 'datasheet' | 'loadout'
  } | null>(null)
  useLayoutEffect(() => {
    editor.current = edit
    listed.current = { picks, pickUnits }
    const report = reporting.current
    if (!report) return
    reporting.current = null
    posthog.capture(report.event, { unit_count: attachedUnitCount(picks), ...(report.reference ? { reference: report.reference } : {}) })
    if (report.event === 'roster_unit_added') advanceOnboarding('roster', 'roster-add', 'roster-list')
  }, [edit, picks, pickUnits])
  const [requestRefusal, setRequestRefusal] = useState<string | null>(null)
  // They go with the builder, and with the numbering their units are known by.
  const undoable = useRef(new Set<string>())
  useEffect(() => {
    const offered = undoable.current
    return () => {
      for (const id of offered) toast.dismiss(id)
      offered.clear()
    }
    // Both are only what ends the offer: neither is read here.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [takenIn, editable])
  const drop = useCallback(
    (index: number) => {
      const removed = removedUnit(listed.current.picks, index)
      const unit = listed.current.pickUnits[index]
      editor.current.drop(index)
      reporting.current = { event: 'roster_unit_removed' }
      setSelected(null)
      if (!removed) return
      const id = `removed-unit-${removed.pick.key}`
      const warlord = Boolean(removed.pick.vs?.warlord ?? (unit && hasWarlordToggle(unit.toggles)))
      undoable.current.add(id)
      offerUndo(id, removed.pick.nickname || unit?.name || 'Unit', () => {
        if (listed.current.picks.length >= 100) {
          setRequestRefusal('A roster can hold up to 100 units.')
          return
        }
        editor.current.restore(removed, warlord)
        reporting.current = { event: 'roster_unit_restored' }
      })
    },
    [setSelected],
  )
  const [queuedAdds, setQueuedAdds] = useState<
    { entryId: string; context: readonly unknown[]; link?: AttachLink; loadout?: readonly RosterPick[] }[]
  >([])
  const queueAdd = (entryId: string, extra: { link?: AttachLink; loadout?: readonly RosterPick[] }) => {
    const adding = extra.loadout ?? [{ entryId }]
    const exceedsRoster = (queuedPicks: readonly unknown[]) => picks.length + queuedPicks.length + adding.length > 100
    setRequestRefusal(exceedsRoster(queuedAdds.flatMap((entry) => entry.loadout ?? [entry])) ? 'A roster can hold up to 100 units.' : null)
    setQueuedAdds((current) => {
      const queuedPicks = current.flatMap((entry) => entry.loadout ?? [entry])
      if (exceedsRoster(queuedPicks) || !batchFits(adding, held, unitLimits, queuedPicks, listedAs)) return current
      return [...current, { entryId, context: priceRequest.queryKey, ...extra }]
    })
  }
  // Stable, so a keystroke in the picker's search does not redraw every row it lists.
  const latestQueueAdd = useRef(queueAdd)
  latestQueueAdd.current = queueAdd
  const add = useCallback((entryId: string, link?: AttachLink) => latestQueueAdd.current(entryId, link ? { link } : {}), [])
  const applyLoadout = useCallback((loadout: readonly RosterPick[]) => {
    if (loadout[0]) latestQueueAdd.current(loadout[0].entryId, { loadout })
  }, [])
  useEffect(() => {
    const next = queuedAdds[0]
    if (!next) return
    if (!editable) {
      setQueuedAdds([])
      return
    }
    if (pricePending || priceLoading || priceFailed) return
    setQueuedAdds((current) => current.slice(1))
    if (!samePriceContext(next.context, priceRequest.queryKey)) return
    const wanted = next.loadout ?? [{ entryId: next.entryId }]
    const outcome = wanted
      .map((pick, at) => requestedUnit(pick.entryId, heldWith(held, wanted, at, [], listedAs), unitLimits, limitUnlocks))
      .find((answer) => answer.kind === 'refused')
    if (outcome?.kind === 'refused') {
      setRequestRefusal(outcome.message)
      return
    }
    if (next.loadout) editor.current.apply(next.loadout)
    else editor.current.add(next.entryId, next.link)
    reporting.current = { event: 'roster_unit_added', ...(next.loadout ? { reference: 'loadout' as const } : {}) }
    if (next.link) posthog.capture('roster_attachment_updated', { attached: true })
  }, [editable, held, limitUnlocks, listedAs, priceFailed, priceLoading, pricePending, priceRequest.queryKey, queuedAdds, unitLimits])
  const requestHandled = useRef(false)
  const requestedHeld = requested ? (held[requested.entryId] ?? 0) : 0
  const limitsKnown = Boolean(priced) && !pricePending && !priceFailed
  useEffect(() => {
    if (!requested || requestHandled.current) return
    if (locked) {
      requestHandled.current = true
      setRequestRefusal('This roster is locked. Unlock it to add units.')
      requested.onSettled()
      return
    }
    if (!editable) return
    const outcome = requestedUnit(requested.entryId, requestedHeld, limitsKnown ? unitLimits : null, limitUnlocks)
    if (outcome.kind === 'pending') return
    requestHandled.current = true
    if (outcome.kind === 'add') {
      editor.current.add(requested.entryId)
      onRequestedAdd?.(requested.entryId)
      reporting.current = { event: 'roster_unit_added', reference: 'datasheet' }
    } else {
      setRequestRefusal(outcome.message)
      posthog.capture('roster_unit_add_refused', { reason: outcome.reason, reference: 'datasheet' })
    }
    requested.onSettled()
  }, [editable, limitUnlocks, limitsKnown, locked, onRequestedAdd, requested, requestedHeld, unitLimits])
  const duplicate = useCallback((index: number) => {
    editor.current.duplicate(index)
    reporting.current = { event: 'roster_unit_duplicated' }
  }, [])
  const join = useCallback((index: number, targetKey: number | undefined) => {
    editor.current.join(index, targetKey)
    posthog.capture('roster_attachment_updated', { attached: targetKey !== undefined })
  }, [])
  const startIn = useCallback((key: number, start: { embarkedIn?: number; startsIn?: ReserveStart; redeploys?: true }) => {
    editor.current.startIn(key, start)
    const reserved = plansRedeploy(start) ? 'redeploy' : (start.startsIn ?? 'battlefield')
    posthog.capture('roster_start_planned', { start: start.embarkedIn === undefined ? reserved : 'embarked' })
  }, [])

  return {
    edit,
    planned: shownPlanned.current,
    startsPending,
    starts,
    frozenStarts,
    drop,
    add,
    applyLoadout,
    duplicate,
    join,
    startIn,
    requestRefusal,
  }
}
