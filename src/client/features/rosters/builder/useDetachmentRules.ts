import { useQueries } from '@tanstack/react-query'
import { useCallback } from 'react'
import { detachmentRuleSubject, type ReminderSubject } from '../../../../core/reminders'
import { detachmentDetailQuery } from '../../../queries'
import { detachmentRulesOwner } from '../../../components/UnitFromVsData'

/**
 * Whose rules each of a faction's detachments holds, by detachment id, so a datasheet showing them reads their VS Data
 * records as the detachment's page does, rather than as the datasheet's own.
 */
export const detachmentRuleOwners = (
  catalogueId: string,
  faction: { slug: string; detachments: readonly { id: string; slug: string; vsDataId?: string }[] } | null | undefined,
) =>
  Object.fromEntries(
    (faction?.detachments ?? []).map((detachment) => [
      detachment.id,
      detachmentRulesOwner(catalogueId, faction!.slug, detachment.slug, detachment.vsDataId),
    ]),
  )

/**
 * A detachment rule as a datasheet shows it: the detachment holding it (`detachmentId`), whose owner reads it, and the VS
 * Data record it is (`vsDataId`) where the detachment's reference names one. Both are optional, as a caller may hold only
 * the reminder subject, whose id starts with the detachment's.
 */
export type DetachmentRule = ReminderSubject & { detachmentId?: string; vsDataId?: string; armySwitch?: ArmySwitch }

/** A rule that is one switch for the whole army, by the name a unit's datasheet gives it (`armyWideSwitch`). */
type ArmySwitch = { name: string }

type DetachmentRuleCard = Parameters<typeof detachmentRuleSubject>[1] & { vsDataId?: string; armySwitch?: ArmySwitch }

/** A detachment's rule card as the datasheet's ability summary names it, with the ids it is read by. */
export const detachmentRule = (detachmentId: string, rule: DetachmentRuleCard) => ({
  ...detachmentRuleSubject(detachmentId, rule),
  detachmentId,
  ...(rule.vsDataId ? { vsDataId: rule.vsDataId } : {}),
  ...(rule.armySwitch ? { armySwitch: rule.armySwitch } : {}),
})

/**
 * The details of one of a list's detachments, by its id among its faction's: read by the list's own book ID, which the
 * service and an offline download both answer, as the builder, a battle and the print pack all read it.
 */
export const listDetachmentQuery = (
  catalogueId: string,
  detachments: readonly { id: string; slug: string }[] | undefined,
  detachmentId: string,
) => detachmentDetailQuery(catalogueId, detachments?.find((detachment) => detachment.id === detachmentId)?.slug ?? '')

/** The rules of a list's detachments, as the datasheet's ability summary names them. */
export function useDetachmentRules(
  catalogueId: string,
  detachments: readonly { id: string; slug: string }[] | undefined,
  detachmentIds: readonly string[],
) {
  return useQueries({
    queries: detachmentIds.map((id) => listDetachmentQuery(catalogueId, detachments, id)),
    combine: useCallback(
      (details: { data?: { rules: DetachmentRuleCard[] } | null }[]) =>
        detachmentIds.flatMap((id, at) => details[at]?.data?.rules.map((rule) => detachmentRule(id, rule)) ?? []),
      [detachmentIds],
    ),
  })
}
