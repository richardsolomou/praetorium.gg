import { useQueries, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { attachedUnitList, attachedUnitName } from '../../../core/attachedUnits'
import { isNewOrders } from '../../../core/battle'
import { currentStratagemId } from '../../../core/legacyStratagemIds'
import { type PhaseUnitRow, phaseUnits } from '../../../core/phaseReminders'
import { phaseSheet, type SheetDetachmentRule, type SheetRule } from '../../../core/phaseSheet'
import type { RosterPick } from '../../../core/roster'
import { nicknamedUnit } from '../../../core/unitNotes'
import { datasheetUnit, useVsDataSummaries } from '../../components/UnitFromVsData'
import { combatantDatasheetsQuery, detachmentRulesQuery } from '../../queries'
import { listDetachmentQuery } from './builder/useDetachmentRules'

/** A list as it stands in the builder, for reading as a whole before a game. */
export type ReadRoster = {
  catalogueId: string
  detachments: readonly { id: string; name: string }[]
  /** The faction's Detachments, by which each of the list's is found. */
  offered: readonly { id: string; slug: string }[] | undefined
  picks: readonly RosterPick[]
  /** Each pick's unit by name, by the pick's position; none while the price is still to name it. */
  unitNames: readonly (string | undefined)[]
}

/** One row for each unit as the game counts it, and every unit's datasheet as the list fields it, as the simulator reads them. */
export function useRosterCombatants({ catalogueId, detachments, picks, unitNames }: ReadRoster) {
  const rows = useMemo(() => {
    const name = (index: number) => nicknamedUnit(unitNames[index] ?? 'Unit', picks[index]?.nickname)
    return attachedUnitList(picks.map(({ attachedTo }, key) => ({ key, attachedTo }))).map(
      ({ host, joined }): PhaseUnitRow & { pickIndex: number } => ({
        key: String(host.key),
        name: attachedUnitName(
          name(host.key),
          joined.map((unit) => name(unit.key)),
        ),
        pickIndex: host.key,
      }),
    )
  }, [picks, unitNames])
  const { data, isError, refetch } = useQuery(
    combatantDatasheetsQuery({
      catalogueId,
      detachmentIds: detachments.map(({ id }) => id),
      picks: [...picks],
      pickIndices: rows.map((row) => row.pickIndex),
      inactivePicks: [],
    }),
  )
  return { rows, data, isError, refetch }
}

/** Whose rule an entry is, so `RuleText` finds a datasheet's ability that names no record of its own. */
export const sheetRuleOwner = ({ catalogueId, picks }: Pick<ReadRoster, 'catalogueId' | 'picks'>, { sheetId, pickIndex }: SheetRule) =>
  sheetId === undefined ? null : datasheetUnit(picks[pickIndex ?? -1]?.catalogueId ?? catalogueId, sheetId)

/** The list's phase sheet, null until everything it lists has been read. */
export function usePhaseSheet(roster: ReadRoster) {
  const { catalogueId, detachments, offered } = roster
  const combatants = useRosterCombatants(roster)
  const { rows, data } = combatants
  const cards = useQuery({
    ...detachmentRulesQuery(
      catalogueId,
      detachments.map(({ name }) => name),
    ),
    // An army that takes no Detachment still has the core Stratagems to read.
    enabled: Boolean(catalogueId),
  })
  const details = useQueries({ queries: detachments.map(({ id }) => listDetachmentQuery(catalogueId, offered, id)) })
  const units = useMemo(() => phaseUnits(rows, data), [rows, data])
  const detachmentRules = details.flatMap(({ data: detail }, at): SheetDetachmentRule[] =>
    (detail?.rules ?? []).map((rule) => ({
      name: rule.name,
      detachment: detachments[at]!.name,
      ...(rule.vsDataId ? { vsDataId: rule.vsDataId } : {}),
      ...('reminder' in rule ? { reminder: rule.reminder } : {}),
    })),
  )
  const abilities = units.flatMap(({ placed, untimed }) => [...placed.map(({ line }) => line.ability), ...untimed])
  const summaryOf = useVsDataSummaries(
    catalogueId,
    [...abilities, ...detachmentRules].map(({ vsDataId }) => vsDataId),
  )
  // Rules that share a name are one entry only where their summaries say the same.
  const ruleKey = ({ vsDataId, words }: SheetRule) => {
    if (words !== undefined) return words
    const summary = vsDataId ? summaryOf(vsDataId) : null
    return summary ? JSON.stringify(summary) : (vsDataId ?? '')
  }
  const summariesRead = [...abilities, ...detachmentRules].every(({ vsDataId }) => !vsDataId || summaryOf(vsDataId) !== undefined)
  const detachmentOf = new Map(
    details.flatMap(({ data: detail }, at) =>
      (detail?.stratagems ?? []).map((stratagem) => [currentStratagemId(stratagem.id), detachments[at]!.name] as const),
    ),
  )
  const failed = combatants.isError || cards.isError || details.some((detail) => detail.isError)
  const ready = Boolean(data) && !cards.isPending && details.every((detail) => !detail.isPending) && summariesRead
  const retry = () => void Promise.all([combatants, cards, ...details].filter((read) => read.isError).map((read) => read.refetch()))
  if (!ready || failed) return { sheet: null, failed, retry, unread: [] }
  const stratagems = [
    ...(cards.data?.stratagems ?? []).map((stratagem) => ({
      ...stratagem,
      detachment: detachmentOf.get(currentStratagemId(stratagem.key)) ?? detachments[0]?.name,
    })),
    ...(cards.data?.core ?? []),
  ].filter((stratagem) => !isNewOrders(stratagem))
  return {
    sheet: phaseSheet({ units, detachmentRules, stratagems, ruleKey }),
    failed,
    retry,
    // A unit whose datasheet can't be read has no abilities to list, which the sheet says rather than leaving it out.
    unread: rows.flatMap((row, at) => (data?.[at] ? [] : [row.name])),
  }
}
