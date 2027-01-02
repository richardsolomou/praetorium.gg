import { useQueries } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { attachmentHost } from '../../../../core/attachedUnits'
import { transportLabel } from '../../../../core/battleUnits'
import type { RosterPick } from '../../../../core/roster'
import { loadoutDatasheetsQuery } from '../../../queries'
import { useVsDataUnitLookup } from '../../../components/UnitFromVsData'
import { basesTellModelsApart, baseNeeds, pickKinds } from '../../rosters/builder/baseNeeds'
import { plannedBases, type PlannedBase } from './deploymentPlanModel'

/**
 * A unit of the roster to place: undefined bases while they load, null where its models can't be counted or, with
 * `failed`, where a read they need failed.
 */
export type PlannerUnit = {
  pick: number
  name: string
  bases: PlannedBase[] | null | undefined
  failed?: boolean
  /** The pick this unit is attached to, through any chain of attachments, which the planner handles it as part of. */
  host?: number
}

/** A priced unit of the roster, keyed by its pick's place in `picks`. */
type PricedUnit = Parameters<typeof pickKinds>[0] & { key: number; name: string; entryId: string; size: { models: number } }

export type PlannedRoster = {
  catalogueId: string
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  /** What the player calls each pick, by its place in `picks`, which leaves annotations out. */
  nicknames: readonly (string | undefined)[]
  units: readonly PricedUnit[] | undefined
}

const readStates = (results: readonly { data?: unknown; isPending: boolean; isError: boolean }[]) =>
  results.map((result) => ({
    data: result.data as Parameters<typeof pickKinds>[1],
    pending: result.isPending,
    failed: result.isError,
  }))

/**
 * Counts bases as the roster builder does (`baseNeeds`): from the pick's model cards, or, for a pick with nothing to choose
 * whose bases depend on the models it fields, from its loadout's read.
 */
export function useRosterBases({ catalogueId, detachmentIds, picks, nicknames, units: priced }: PlannedRoster) {
  const bookOf = useCallback((pick: number) => picks[pick]?.catalogueId ?? catalogueId, [picks, catalogueId])
  const { lookup: vsUnit, failed: vsFailed } = useVsDataUnitLookup(
    catalogueId,
    (priced ?? []).map((unit) => ({ book: bookOf(unit.key), entryId: unit.entryId })),
  )
  const read = useMemo(
    () => (priced ?? []).filter((unit) => !unit.models.length && basesTellModelsApart(vsUnit(bookOf(unit.key), unit.entryId)?.bases)),
    [priced, vsUnit, bookOf],
  )
  const reads = useQueries({
    queries: read.map((unit) =>
      loadoutDatasheetsQuery(bookOf(unit.key), unit.entryId, detachmentIds, picks, unit.key, undefined, false, catalogueId),
    ),
    combine: readStates,
  })
  // Kept across renders, since a drag redraws the planner on every move.
  return useMemo(() => {
    // Named as the reserves plan and the battle name them, so a unit reads the same on both tabs.
    const labelled = (priced ?? []).map((unit) => ({ key: String(unit.key), name: unit.name, nickname: nicknames[unit.key] }))
    return priced?.map((unit): PlannerUnit => {
      const vs = vsUnit(bookOf(unit.key), unit.entryId)
      const sheets = reads[read.indexOf(unit)]
      const host = attachmentHost(picks, unit.key)
      const name = transportLabel(labelled, String(unit.key)) ?? unit.name
      const named = { pick: unit.key, name, ...(host === unit.key ? {} : { host }) }
      // A failed read is not an answer that the sizes are unknown, so it never draws stand-ins.
      if (vsFailed || sheets?.failed) return { ...named, bases: null, failed: true }
      // A pending answer is still loading, never a stand-in.
      if (vs === undefined || sheets?.pending) return { ...named, bases: undefined }
      const kinds = pickKinds(unit, sheets?.data, Boolean(picks[unit.key]?.vs))
      const needs = baseNeeds(vs?.bases, kinds, unit.size.models)
      return { ...named, bases: plannedBases(needs, unit.size.models) }
    })
  }, [priced, picks, nicknames, vsUnit, vsFailed, bookOf, read, reads])
}
