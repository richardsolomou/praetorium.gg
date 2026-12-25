import {
  allowsPointsBudget,
  BORROWED_DISPOSITION_BUDGET,
  borrowedDispositionError,
  customPointsBudget,
  detachmentLimit,
  enforces,
  isKotcLimit,
  plays,
  pointsBudgetOf,
} from '../../../core/battle'
import { blockingErrors } from '../../../core/rosterLegality'
import { dispositionsFor } from '../../components/rosterSetup'
import { countLabel } from '../../text'
import { detachmentChoice } from './ArmyChoiceFields'
import type { RosterSetup, RosterSetupFaction } from './RosterSetupDialog'
import type { RosterSetupReview } from './rosterSetupReview'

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

/**
 * Whether a change can save without its player reading a review first: every unit keeps its choices, and nothing is
 * illegal, over budget or unchecked that was not before.
 */
export function savesWithoutReview({ source, candidate, before, after }: RosterSetupReview) {
  if (JSON.stringify(source.picks) !== JSON.stringify(candidate.picks)) return false
  const problems = (draft: typeof source, price: typeof before) => [
    ...(price.points > pointsBudgetOf(draft) && enforces(draft.waivedRules, 'points-limit') ? ['over budget'] : []),
    ...(price.detachmentError ? [price.detachmentError] : []),
    ...(price.borrowedError ? [price.borrowedError] : []),
    ...blockingErrors(price.errors, draft.waivedRules).map((error) => `${error.entryName}: ${error.message}`),
    ...price.unhandled,
  ]
  const known = new Set(problems(source, before))
  return problems(candidate, after).every((problem) => known.has(problem))
}
