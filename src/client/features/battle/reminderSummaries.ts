import type { RuleSummary } from '../../../contracts/rules'
import type { BuiltRoster } from '../../../core/battle'
import type { RosterReminder } from '../../../core/reminders'
import { datasheetUnit, useSourcedRuleSummaries, useVsDataSummaries } from '../../components/UnitFromVsData'

/** Where an alert's rule finds its summary from the battle's frozen list, which `ReminderDialog` reads it through. */
export type ReminderSummarySource = {
  owner: string | null
  abilityId?: string
  anyOwner?: true
  /** The VS Data record a fielded alert froze, read in the rules version of the list's book, `catalogueId`. */
  vsDataId?: string
  catalogueId?: string
}

/**
 * An alert's rule as its datasheet reads it: through the unit it alerts for, or any unit of the army for an army rule, and
 * by the ability's id in its key, a BSData id VS Data may alias it by or a VS Data id itself. A text that joins no VS Data
 * record of its own, as Keep Huntin'! does, finds its summary only this way. A Detachment rule, Enhancement or upgrade is
 * its detachment's record, which no unit reaches, so where the unit finds none it reads as its words do. An alert a battle
 * froze with its VS Data record (`vsDataId`) reads by that record instead (`reminderRuleSummary`).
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
    ...(kind === 'detachment' || kind === 'enhancement' || kind === 'upgrade' ? { anyOwner: true as const } : {}),
    ...(built && reminder.vsDataId ? { vsDataId: reminder.vsDataId, catalogueId: built.catalogueId } : {}),
  }
}

type Summary = RuleSummary | null | undefined

/**
 * An alert's rule summary as the phone's dialog and the watch both read it; undefined while asked for, null where none,
 * when the alert shows by its name alone. One frozen with its VS Data record reads that record's summary alone, in the
 * list's rules version and then the current one (`useVsDataSummaries`), whatever its words, blank ones included. One
 * frozen without a record, as every alert before records were frozen, reads as its words, unit and name find it
 * (`sourced`).
 */
export function reminderRuleSummary(
  source: Pick<ReminderSummarySource, 'vsDataId'>,
  byId: (id: string) => Summary,
  sourced: () => Summary,
) {
  return source.vsDataId ? byId(source.vsDataId) : sourced()
}

/** Each alert's rule summary by `reminderRuleSummary`, given the source `reminderSummarySource` finds for it. */
export function useReminderSummaries(rules: readonly { reminder: RosterReminder; source: ReminderSummarySource }[]): Summary[] {
  // An alert without a record reads as before; one with its record never by its name, so it asks nothing by name.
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
              ...(source.anyOwner ? { anyOwner: source.anyOwner } : {}),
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
