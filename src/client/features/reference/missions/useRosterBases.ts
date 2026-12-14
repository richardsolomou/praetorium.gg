import { useQueries, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { loadoutDatasheetsQuery, setupPriceQuery, sharedRosterQuery } from '../../../queries'
import { useVsDataUnitLookup } from '../../../components/UnitFromVsData'
import { basesTellModelsApart, baseNeeds, pickKinds } from '../../rosters/builder/baseNeeds'
import { normalisePicks } from '../../rosters/rosterPicks'
import { plannedBases, type PlannedBase } from './deploymentPlanner'

/**
 * A unit of the roster to place: undefined bases while they load, null where its models can't be counted or, with
 * `failed`, where a read they need failed.
 */
export type PlannerUnit = { pick: number; name: string; bases: PlannedBase[] | null | undefined; failed?: boolean }

const readStates = (results: readonly { data?: unknown; isPending: boolean; isError: boolean }[]) =>
  results.map((result) => ({
    data: result.data as Parameters<typeof pickKinds>[1],
    pending: result.isPending,
    failed: result.isError,
  }))

const NO_SETUP = { catalogueId: '', detachmentIds: [], disposition: null, limit: 0 }

/**
 * A saved roster's units with each model's base, as the roster builder counts them (`baseNeeds`): from the pick's model
 * cards, or, for a pick with nothing to choose whose bases depend on which models it fields, from its loadout's read.
 */
export function useRosterBases(rosterId: string | null) {
  const saved = useQuery({ ...sharedRosterQuery(rosterId ?? ''), enabled: Boolean(rosterId) })
  const roster = rosterId ? (saved.data ?? null) : null
  const picks = useMemo(() => (roster ? normalisePicks(roster.picks) : []), [roster])
  const price = useQuery({ ...setupPriceQuery(roster ?? NO_SETUP, picks), enabled: picks.length > 0 })
  const { lookup: vsUnit, failed: vsFailed } = useVsDataUnitLookup(roster?.catalogueId ?? '', Boolean(roster))
  const priced = price.data?.units
  const bookOf = useCallback((pick: number) => picks[pick]?.catalogueId ?? roster?.catalogueId ?? '', [picks, roster])
  const read = useMemo(
    () => (priced ?? []).filter((unit) => !unit.models.length && basesTellModelsApart(vsUnit(bookOf(unit.key), unit.entryId)?.bases)),
    [priced, vsUnit, bookOf],
  )
  const reads = useQueries({
    queries: read.map((unit) =>
      loadoutDatasheetsQuery(bookOf(unit.key), unit.entryId, roster!.detachmentIds, picks, unit.key, undefined, false, roster!.catalogueId),
    ),
    combine: readStates,
  })
  // Kept across renders, since a drag redraws the planner on every move.
  const units = useMemo(
    () =>
      priced?.map((unit): PlannerUnit => {
        const vs = vsUnit(bookOf(unit.key), unit.entryId)
        const sheets = reads[read.indexOf(unit)]
        // A failed read is not an answer that the sizes are unknown, so it never draws stand-ins.
        if (vsFailed || sheets?.failed) return { pick: unit.key, name: unit.name, bases: null, failed: true }
        // A pending answer is still loading, never a stand-in.
        if (vs === undefined || sheets?.pending) return { pick: unit.key, name: unit.name, bases: undefined }
        const kinds = pickKinds(unit, sheets?.data, Boolean(picks[unit.key]?.vs))
        const needs = baseNeeds(vs?.bases, kinds, unit.size.models)
        return { pick: unit.key, name: unit.name, bases: plannedBases(needs, unit.size.models) }
      }),
    [priced, picks, vsUnit, vsFailed, bookOf, read, reads],
  )
  return {
    units,
    loading: Boolean(rosterId) && (saved.isPending || (picks.length > 0 && price.isPending)),
    failed: saved.isError || saved.data === null || price.isError,
  }
}
