import { FORMAT_RULE_IDS, OPTIONAL_RULE_IDS, type FormatRuleId, type OptionalRuleId } from '../core/battleFormat'
import { picksSchema, savedPrepSchema } from '../contracts/schemas'
import type { ProductOperator } from './productOperator'
import { flooredPicks } from '../core/printedDefaults'
import { picksWithoutPlan } from '../core/startingPlan'
import { withoutUnitNotes } from '../core/unitNotes'
import { detachmentIds } from '../core/savedRoster'

export { detachmentIds }

type RosterColumns = {
  detachmentIds: readonly string[]
  picks: readonly unknown[]
  prep: { remindersEnabled?: boolean } | null
  waivedRules?: readonly string[]
  optionalRules?: readonly string[]
  borrowedDetachmentId?: string | null
  baseRosterId?: string | null
  copiedFromRosterId?: string | null
  /** Without it the product database keeps each unit on its cheapest choices rather than its printed defaults. */
  printedDefaults?: true
}

export function rosterRow<R extends RosterColumns>(roster: R) {
  return {
    ...roster,
    detachmentId: JSON.stringify(roster.detachmentIds),
    picks: JSON.stringify(roster.picks),
    prep: roster.prep ? JSON.stringify({ ...roster.prep, remindersEnabled: roster.prep.remindersEnabled ?? true }) : null,
    tags: '[]',
    waivedRules: JSON.stringify(roster.waivedRules ?? []),
    optionalRules: JSON.stringify(roster.optionalRules ?? []),
    borrowedDetachmentId: roster.borrowedDetachmentId ?? null,
    baseRosterId: roster.baseRosterId ?? null,
    copiedFromRosterId: roster.copiedFromRosterId ?? null,
    printedDefaults: roster.printedDefaults,
  }
}

/** Typed as a device's copy can hold it, which an older app may have left without an answer. */
const planVisibility = (row: { startingPlanShown?: boolean | null }): { startingPlanShown?: boolean | null } => ({
  startingPlanShown: row.startingPlanShown === true,
})

export function rosterFromRow(row: NonNullable<Awaited<ReturnType<ProductOperator['roster']>>>, includePrep = false) {
  const prep = includePrep && row.prep ? savedPrepSchema.parse(JSON.parse(row.prep)) : null
  // Every stored roster holds current IDs (`scripts/rewriteRosterIds.ts`, and each save through `sentRosterIds`), so
  // only history and ingress read through the ID maps.
  return {
    id: row.id,
    name: row.name,
    automaticName: row.automaticName,
    catalogueId: row.catalogueId,
    detachmentIds: detachmentIds(row.detachmentId),
    disposition: row.disposition,
    limit: row.limit,
    pointsBudget: row.pointsBudget ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    // A row the deploy's migration has not reached yet still keeps its units' cheapest choices.
    picks: row.printedDefaults ? picksSchema.parse(JSON.parse(row.picks)) : flooredPicks(picksSchema.parse(JSON.parse(row.picks))),
    ...(includePrep
      ? {
          prep,
          remindersEnabled: prep?.remindersEnabled ?? true,
        }
      : { prep: null }),
    waivedRules: waivedRulesFrom(row.waivedRules),
    optionalRules: optionalRulesFrom(row.optionalRules),
    borrowedDetachmentId: row.borrowedDetachmentId,
    baseRosterId: row.baseRosterId,
    copiedFromRosterId: row.copiedFromRosterId ?? null,
    locked: row.locked,
    archived: row.archived,
    visibility: row.visibility,
    source: row.source,
    ...planVisibility(row),
  }
}

/**
 * Without unit notes, nor where units start unless its owner shows that, and with neither its variant base nor the list it
 * was copied from, either of which can be a list the reader may not open.
 */
export function readerRosterFromRow(row: NonNullable<Awaited<ReturnType<ProductOperator['roster']>>>) {
  const roster = { ...rosterFromRow(row), baseRosterId: null, copiedFromRosterId: null }
  return { ...roster, picks: withoutUnitNotes(roster.startingPlanShown ? roster.picks : picksWithoutPlan(roster.picks)) }
}

export function optionalRulesFrom(value: string | null): OptionalRuleId[] {
  if (!value) return []
  const parsed: unknown = JSON.parse(value)
  return Array.isArray(parsed) ? parsed.filter((id): id is OptionalRuleId => OPTIONAL_RULE_IDS.some((known) => known === id)) : []
}

export function waivedRulesFrom(value: string | null): FormatRuleId[] {
  if (!value) return []
  const parsed: unknown = JSON.parse(value)
  return Array.isArray(parsed) ? parsed.filter((id): id is FormatRuleId => FORMAT_RULE_IDS.some((known) => known === id)) : []
}
