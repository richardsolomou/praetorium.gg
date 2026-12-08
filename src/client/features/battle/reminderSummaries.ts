import type { BuiltRoster } from '../../../core/battle'
import type { RosterReminder } from '../../../core/reminders'
import { datasheetUnit } from '../../components/UnitFromVsData'

/** Where an alert's rule finds its summary from the battle's frozen list, which `ReminderDialog` reads it through. */
export type ReminderSummarySource = { owner: string | null; abilityId?: string; anyOwner?: true }

/**
 * An alert's rule as its datasheet reads it: through the unit it alerts for, or any unit of the army for an army rule, and
 * by the ability's id in its key, a BSData id VS Data may alias it by or a VS Data id itself. A text that joins no VS Data
 * record of its own, as Keep Huntin'! does, finds its summary only this way. A Detachment rule, Enhancement or upgrade is
 * its detachment's record, which no unit reaches, so where the unit finds none it reads as its words do.
 */
export function reminderSummarySource(
  reminder: Pick<RosterReminder, 'key' | 'unit'>,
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
  }
}
