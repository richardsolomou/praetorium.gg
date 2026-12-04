import type { BuiltRoster } from '../../../core/battle'
import type { RosterReminder } from '../../../core/reminders'
import { datasheetUnit } from '../../components/UnitFromVsData'

/** Where an alert's rule finds its summary from the battle's frozen list, which `ReminderDialog` reads it through. */
export type ReminderSummarySource = {
  owner: string | null
  abilityId?: string
  anyOwner?: true
  /** A Detachment rule keyed by its VS Data id, whose summary is found by that id, in the list's book. */
  vsDataId?: string
  catalogueId?: string
}

/**
 * An alert's rule as its datasheet reads it: through the unit it alerts for, or any unit of the army for an army rule, and
 * by the ability's BSData id in its key, which VS Data may alias it by. A text that joins no VS Data record of its own, as
 * Keep Huntin'! does, finds its summary only this way. A Detachment rule's words name its detachment's record, which no
 * unit reaches, so where the unit finds none it reads as its words do.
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
    ...(kind === 'detachment' ? { anyOwner: true as const } : {}),
    ...(kind === 'detachment' && built && vsDataIdOf(id) ? { vsDataId: vsDataIdOf(id)!, catalogueId: built.catalogueId } : {}),
  }
}

/** The VS Data id a Detachment rule's alert key names after its Detachment, where it names one: VS Data's ids are dotted, a name's slug never is. */
const vsDataIdOf = (id: string | undefined) => {
  const named = id?.slice(id.indexOf('/') + 1)
  return named?.includes('.') ? named : undefined
}
