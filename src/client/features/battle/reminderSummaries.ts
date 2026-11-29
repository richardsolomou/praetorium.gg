import type { BuiltRoster } from '../../../core/battle'
import type { RosterReminder } from '../../../core/reminders'
import { datasheetUnit } from '../../components/UnitFromVsData'

/** Where an alert's rule finds its summary from the battle's frozen list, which `ReminderDialog` reads it through. */
export type ReminderSummarySource = { owner: string | null; abilityId?: string }

/**
 * An alert's rule as its datasheet reads it: through the unit it alerts for, or any unit of the army for an army rule, and
 * by the ability's BSData id in its key, which VS Data may alias it by. A text that joins no VS Data record of its own, as
 * Keep Huntin'! does, finds its summary only this way.
 */
export function reminderSummarySource(
  reminder: Pick<RosterReminder, 'key' | 'unit'>,
  built: Pick<BuiltRoster, 'catalogueId' | 'picks'> | undefined,
): ReminderSummarySource {
  const [kind, id] = reminder.key.split(':')
  const pick = built?.picks?.[reminder.unit?.index ?? 0]
  return {
    owner: built && pick ? datasheetUnit(pick.catalogueId ?? built.catalogueId, pick.entryId) : null,
    // An army or core rule's key names it by its name, which is no BSData id.
    ...(id && kind !== 'faction' && kind !== 'core' ? { abilityId: id } : {}),
  }
}
