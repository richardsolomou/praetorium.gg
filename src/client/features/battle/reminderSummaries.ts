import type { RuleSummary } from '../../../contracts/rules'
import type { BuiltRoster } from '../../../core/battle'
import type { RosterReminder } from '../../../core/reminders'
import { datasheetUnit, useSourcedRuleSummaries, useVsDataSummaries } from '../../components/UnitFromVsData'

export type ReminderSummarySource = {
  owner: string | null
  abilityId?: string
  /** The VS Data record a fielded alert froze, read in the rules version of the list's book, `catalogueId`. */
  vsDataId?: string
  catalogueId?: string
}

/**
 * An alert's rule is found through the unit it alerts for, or any unit for an army rule, by the ability's
 * id in its key, as a text that joins no VS Data record of its own (Keep Huntin'!) is found only this way;
 * no unit reaches a Detachment rule, Enhancement or upgrade, so one frozen without its record shows by its
 * name alone.
 */
export function reminderSummarySource(
  reminder: Pick<RosterReminder, 'key' | 'unit' | 'vsDataId'>,
  built: Pick<BuiltRoster, 'catalogueId' | 'picks'> | undefined,
): ReminderSummarySource {
  // A wargear ability VS Data gives no BSData id is keyed `wargear:vs:<VS Data id>:<unit>` (`vsAbilityId`).
  const [kind, first, second] = reminder.key.split(':')
  const id = first === 'vs' ? second : first
  const pick = built?.picks?.[reminder.unit?.index ?? 0]
  return {
    owner: built && pick ? datasheetUnit(pick.catalogueId ?? built.catalogueId, pick.entryId) : null,
    // An army or core rule's key names it by its name, which is no BSData id.
    ...(id && kind !== 'faction' && kind !== 'core' ? { abilityId: id } : {}),
    ...(built && reminder.vsDataId ? { vsDataId: reminder.vsDataId, catalogueId: built.catalogueId } : {}),
  }
}

type Summary = RuleSummary | null | undefined

/**
 * Undefined while asked for, null where none; an alert frozen with its VS Data record reads that record's
 * summary alone, in the list's rules version and then the current one, whatever its words, and one without
 * reads as its unit and name find it (`sourced`).
 */
export function reminderRuleSummary(
  source: Pick<ReminderSummarySource, 'vsDataId'>,
  byId: (id: string) => Summary,
  sourced: () => Summary,
) {
  return source.vsDataId ? byId(source.vsDataId) : sourced()
}

export function useReminderSummaries(rules: readonly { reminder: RosterReminder; source: ReminderSummarySource }[]): Summary[] {
  // An alert with its record is never found by its name, so it asks nothing by name.
  const unrecorded = rules.flatMap(({ reminder, source }, at) =>
    source.vsDataId
      ? []
      : [
          {
            at,
            rule: {
              text: reminder.description,
              name: reminder.ability,
              owner: source.owner,
              ...(source.abilityId ? { abilityId: source.abilityId } : {}),
            },
          },
        ],
  )
  const sourced = useSourcedRuleSummaries(unrecorded.map(({ rule }) => rule))
  const sourcedAt = new Map(unrecorded.map(({ at }, index) => [at, sourced[index]]))
  // One battle's list reads in one rules version, so the first recorded alert's book stands for all of them.
  const byId = useVsDataSummaries(
    rules.find(({ source }) => source.vsDataId)?.source.catalogueId ?? '',
    rules.map(({ source }) => source.vsDataId),
  )
  return rules.map(({ source }, at) => reminderRuleSummary(source, byId, () => sourcedAt.get(at)))
}
