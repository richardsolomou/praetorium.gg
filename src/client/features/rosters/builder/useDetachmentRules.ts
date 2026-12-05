import { useQuery } from '@tanstack/react-query'
import type { ReminderSubject } from '../../../../core/reminders'
import { detachmentRuleSubjectsQuery } from '../../../queries'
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
 * The rules of a list's detachments, as the datasheet's ability summary names them: the one list fielding reads
 * (`detachmentRuleSubjects`), which a download answers from its own construction data. None while it is asked for.
 */
export function useDetachmentRules(catalogueId: string, detachmentIds: readonly string[]) {
  return useQuery(detachmentRuleSubjectsQuery(catalogueId, detachmentIds)).data ?? NO_RULES
}

const NO_RULES: readonly ReminderSubject[] = []
