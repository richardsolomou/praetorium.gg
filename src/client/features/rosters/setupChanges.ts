import {
  allowsPointsBudget,
  BORROWED_DISPOSITION_BUDGET,
  borrowedDispositionError,
  customPointsBudget,
  detachmentLimit,
  detachmentPointBudget,
  detachmentPointsError,
  enforces,
  isKotcLimit,
  type OptionalRuleId,
  plays,
  pointsBudgetOf,
} from '../../../core/battleFormat'
import { blockingErrors } from '../../../core/rosterLegality'
import { dispositionsFor } from '../../components/rosterSetup'
import { countLabel } from '../../text'
import type { RosterSetup, RosterSetupFaction } from './RosterSetupDialog'
import type { RosterSetupReview } from './rosterSetupReview'

/**
 * A faction's chosen Detachments at a list's size, where a waived restriction still shapes the choice: a size with no
 * cap on Detachments or their points offers a different set.
 */
export function detachmentChoice(
  faction: RosterSetupFaction | null | undefined,
  setup: Pick<RosterSetup, 'detachmentIds' | 'limit' | 'waivedRules'>,
) {
  const singleDetachment = isKotcLimit(setup.limit) && enforces(setup.waivedRules, 'detachments')
  const selected = faction?.detachments.filter((detachment) => setup.detachmentIds.includes(detachment.id)) ?? []
  const allowance = detachmentPointBudget(setup.limit, faction?.battleSizes)
  const spent = selected.reduce((sum, detachment) => sum + (detachment.points ?? 0), 0)
  return {
    singleDetachment,
    selected,
    /** What the list holds that the faction no longer offers. */
    unavailableIds: faction ? setup.detachmentIds.filter((id) => !faction.detachments.some((detachment) => detachment.id === id)) : [],
    allowance,
    spent,
    pointsError: detachmentPointsError(selected, allowance, setup.waivedRules),
    toggled: (id: string) =>
      setup.detachmentIds.includes(id)
        ? setup.detachmentIds.filter((candidate) => candidate !== id)
        : singleDetachment
          ? [id]
          : [...setup.detachmentIds, id].slice(0, detachmentLimit(setup.limit, setup.waivedRules)),
  }
}

/**
 * The Force Dispositions a setup can name, with the one it borrows under the King of the Colosseum optional rule: a
 * disposition alone, never the detachment's rules, enhancements or stratagems.
 */
export function dispositionChoice(faction: RosterSetupFaction | null | undefined, setup: RosterSetup) {
  const { selected, spent } = detachmentChoice(faction, setup)
  const ownPoints = selected.some((detachment) => detachment.points == null) ? null : spent
  const borrowable = plays(setup.optionalRules, 'kotc-borrowed-disposition')
    ? (faction?.detachments ?? []).filter(
        (detachment) =>
          !setup.detachmentIds.includes(detachment.id) &&
          detachment.points != null &&
          ownPoints !== null &&
          ownPoints + detachment.points <= BORROWED_DISPOSITION_BUDGET,
      )
    : []
  const borrowed = borrowable.find((detachment) => detachment.id === setup.borrowedDetachmentId) ?? null
  return {
    borrowable,
    borrowedError: borrowedDispositionError(
      setup.limit,
      setup.optionalRules,
      { points: ownPoints },
      setup.borrowedDetachmentId ? { points: borrowed?.points ?? null } : null,
    ),
    dispositions:
      faction?.withoutDetachments?.dispositions ??
      dispositionsFor(faction?.detachments ?? [], borrowed ? [...setup.detachmentIds, borrowed.id] : setup.detachmentIds),
  }
}

/** The setup with a disposition it can still name: its own while that is offered, or the only one there is. */
export function withOfferedDisposition(faction: RosterSetupFaction | null | undefined, setup: RosterSetup): RosterSetup {
  const { dispositions } = dispositionChoice(faction, setup)
  const disposition =
    dispositions.length === 1
      ? dispositions[0]!.id
      : dispositions.some((entry) => entry.id === setup.disposition)
        ? setup.disposition
        : null
  return { ...setup, disposition }
}

/** The setup at another battle size, with every detachment it holds: `detachmentsProblem` says when they no longer fit. */
export const atBattleSize = (setup: RosterSetup, limit: number): RosterSetup => ({
  ...setup,
  limit,
  pointsBudget: allowsPointsBudget(limit) ? customPointsBudget(limit, setup.pointsBudget) : null,
  // Only King of the Colosseum pays for a borrowed disposition, so another size would keep one it can't play.
  borrowedDetachmentId: isKotcLimit(limit) ? setup.borrowedDetachmentId : null,
})

/** What the bar's pickers change. A save carries nothing else, so it can never write back an access or a rule set elsewhere meanwhile. */
export const pickedSetup = ({ catalogueId, detachmentIds, disposition, limit, pointsBudget, borrowedDetachmentId }: RosterSetup) => ({
  catalogueId,
  detachmentIds,
  disposition,
  limit,
  pointsBudget,
  borrowedDetachmentId,
})

/** The optional rules with one switched. Dropping a rule drops what it bought, so a list keeps no disposition it no longer pays for. */
export function withOptionalRule(setup: RosterSetup, rule: OptionalRuleId): Partial<RosterSetup> {
  const on = plays(setup.optionalRules, rule)
  return {
    optionalRules: on ? setup.optionalRules.filter((id) => id !== rule) : [...setup.optionalRules, rule],
    ...(on && rule === 'kotc-borrowed-disposition' ? { borrowedDetachmentId: null, disposition: null } : {}),
  }
}

/** Why a setup's detachments can't be saved as they are, or null when they can. */
export function detachmentsProblem(faction: RosterSetupFaction, setup: RosterSetup): string | null {
  if (faction.withoutDetachments) return setup.detachmentIds.length ? `${faction.displayName} armies take no detachment.` : null
  const { unavailableIds, pointsError } = detachmentChoice(faction, setup)
  const most = detachmentLimit(setup.limit, setup.waivedRules)
  if (!setup.detachmentIds.length) return 'Choose a detachment.'
  if (unavailableIds.length) return 'Remove the unavailable detachments.'
  if (setup.detachmentIds.length > most) return `This battle size allows at most ${countLabel(most, 'detachment')}.`
  return pointsError
}

const carried = (unit: RosterSetupReview['before']['units'][number]) => [
  ...unit.enhancements,
  ...unit.upgrades,
  ...unit.choices.flatMap((choice) => (choice.chosen ? [`${choice.key}=${choice.chosen}`] : [])),
]

/**
 * Whether a change can save without its player reading a review first: every unit keeps its choices, and nothing is
 * illegal, over budget or unchecked that was not before.
 */
export function savesWithoutReview({ source, candidate, before, after }: RosterSetupReview) {
  // An empty list has no units to lose or break, only a borrowed disposition it can no longer pay for.
  if (!source.picks.length) return !after.borrowedError || after.borrowedError === before.borrowedError
  if (JSON.stringify(source.picks) !== JSON.stringify(candidate.picks)) return false
  // A detachment can give a unit an Enhancement of its own, which no pick holds.
  const held = new Map(after.units.map((unit) => [unit.key, new Set(carried(unit))]))
  if (!before.units.every((unit) => carried(unit).every((item) => held.get(unit.key)?.has(item)))) return false
  const problems = (draft: typeof source, price: typeof before) => [
    ...(price.detachmentError ? [price.detachmentError] : []),
    ...(price.borrowedError ? [price.borrowedError] : []),
    ...blockingErrors(price.errors, draft.waivedRules).map((error) => `${error.entryName}: ${error.message}`),
    ...price.unhandled,
  ]
  // Going further over the points is a new problem, though the list was over already.
  const overrun = (draft: typeof source, price: typeof before) => Math.max(price.points - pointsBudgetOf(draft), 0)
  if (enforces(candidate.waivedRules, 'points-limit') && overrun(candidate, after) > overrun(source, before)) return false
  const known = new Set(problems(source, before))
  return problems(candidate, after).every((problem) => known.has(problem))
}
