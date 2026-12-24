import { enforces, pointsBudgetOf } from './battle'

/** `waivable` marks a broken list rule a roster may switch off; an unmarked error always stops the list. */
type LegalityError = { entryName: string; message: string; waivable?: true }

type PricedRosterLegality = {
  points: number
  detachmentError: string | null
  errors: readonly LegalityError[]
}

type RosterAllowance = { limit: number; pointsBudget?: number | null; waivedRules?: readonly string[] }

/** The errors that stop a list being fielded: every one, or those `list-rules` can't waive once the roster switched it off. */
export const blockingErrors = <E extends LegalityError>(errors: readonly E[], waivedRules: readonly string[] | undefined): E[] =>
  errors.filter((error) => !error.waivable || enforces(waivedRules, 'list-rules'))

/** Every reason a list cannot be fielded, most important first. */
export function rosterProblems(
  priced: PricedRosterLegality,
  roster: RosterAllowance,
): { kind: 'over-limit' | 'not-legal'; message: string }[] {
  const budget = pointsBudgetOf(roster)
  const overLimit = priced.points > budget && enforces(roster.waivedRules, 'points-limit')
  return [
    ...(overLimit ? [{ kind: 'over-limit' as const, message: `roster has ${priced.points} points, over its ${budget}-point limit` }] : []),
    ...[priced.detachmentError, ...blockingErrors(priced.errors, roster.waivedRules).map((error) => `${error.entryName}: ${error.message}`)]
      .filter((message): message is string => Boolean(message))
      .map((message) => ({ kind: 'not-legal' as const, message })),
  ]
}

/** Why a list cannot be fielded, if it cannot: the one answer a battle and a sealed event read. */
export const rosterUseProblem = (priced: PricedRosterLegality, roster: RosterAllowance) => rosterProblems(priced, roster)[0] ?? null

export const rosterUseError = (priced: PricedRosterLegality, roster: RosterAllowance) => rosterUseProblem(priced, roster)?.message ?? null

/**
 * What the library, Discover and their filters say of a list. One playing without the list rules can be fielded, but is
 * still not legal, so it never reads or counts as a legal list.
 */
export const rosterLegalityProblem = (priced: PricedRosterLegality, roster: RosterAllowance) =>
  rosterUseProblem(priced, { ...roster, waivedRules: roster.waivedRules?.filter((rule) => rule !== 'list-rules') })
