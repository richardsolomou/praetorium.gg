import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useMemo, useState } from 'react'
import {
  armyReminder,
  armyReminderKey,
  fieldedReminders,
  reminderKey,
  reminderTimingCountsByUnit,
  subjectReminder,
  subjectReminders,
  type AbilityReminder,
  type ReminderSubject,
  type ReminderSuggestion,
} from '../../../core/reminders'
import type { RosterPick } from '../../../core/roster'
import { reminderAbilitiesQuery } from '../../queries'
import { ReminderEditorDialog, type ReminderDraft } from './ReminderEditorDialog'
import type { useAbilityReminders } from './useAbilityReminders'
import type { useRosterPrice } from './useRosterPrice'

/**
 * The ability reminders a player sets from a unit's loadout or datasheet, and how many
 * each card on the roster carries.
 */
export function useReminderEditor({
  abilityAlerts,
  editable,
  catalogueId,
  detachmentIds,
  positioned,
  units,
}: {
  abilityAlerts: ReturnType<typeof useAbilityReminders>
  editable: boolean
  catalogueId: string
  detachmentIds: string[]
  positioned: readonly RosterPick[]
  units: ReturnType<typeof useRosterPrice>['units']
}) {
  // `alsoSaved`: the other alerts that fire for the ability the dialog opened on (`subjectReminders`), saved and removed with it.
  const [editing, setEditing] = useState<{ draft: ReminderDraft; alsoSaved: AbilityReminder[]; rule: ReactNode } | null>(null)
  const resetAbilityAlert = abilityAlerts.reset
  const controls = {
    active: (subject: ReminderSubject) => subjectReminder(abilityAlerts.settings, subject) !== undefined,
    onSelect: (subject: ReminderSubject, rule: ReactNode) => {
      const key = reminderKey(subject)
      // What the rule's producer suggests from its VS Data record or its text's facts (`reminderSuggestionOf`): an empty
      // list it records stays empty, and the editor never reads the rule's words itself.
      const suggested: ReminderSuggestion = subject.reminder ?? { timings: [] }
      resetAbilityAlert()
      // An alert saved on a copy the sheet merged into this one opens under its own key, so saving it replaces it.
      const [saved, ...alsoSaved] = subjectReminders(abilityAlerts.settings, subject)
      const draft: ReminderDraft = saved
        ? { ...saved, description: subject.description ?? saved.description }
        : {
            key,
            ability: subject.name,
            description: subject.description ?? '',
            timings: suggested.timings,
            ...(!armyReminder(subject) && suggested.whileDestroyed ? { whileDestroyed: true } : {}),
          }
      setEditing({ draft, alsoSaved, rule })
    },
  }
  const { data: reminderAbilities } = useQuery({
    ...reminderAbilitiesQuery(catalogueId, detachmentIds, positioned),
    enabled: editable && abilityAlerts.settings.length > 0 && Boolean(catalogueId && positioned.length),
  })
  const countsByUnit = useMemo(
    () => reminderTimingCountsByUnit(fieldedReminders(abilityAlerts.settings, { detachmentIds, units }, reminderAbilities ?? [])),
    [abilityAlerts.settings, detachmentIds, reminderAbilities, units],
  )
  const dialog = editing ? (
    <ReminderEditorDialog
      key={editing.draft.key}
      draft={editing.draft}
      rule={editing.rule}
      full={!abilityAlerts.fits(editing.draft.key)}
      error={abilityAlerts.error}
      onClose={() => setEditing(null)}
      onSave={(reminder) =>
        void abilityAlerts
          .save(
            reminder,
            // Each other alert keeps its own key, ability and words and takes the new timings, and the destroyed-unit
            // choice where both are unit alerts, as an army rule's copy, as Dark Pacts beside its granted chip, has none.
            ...editing.alsoSaved.map((other) => ({
              ...other,
              timings: reminder.timings,
              ...(armyReminderKey(other.key) || armyReminderKey(reminder.key) ? {} : { whileDestroyed: reminder.whileDestroyed }),
            })),
          )
          .then(
            () => setEditing(null),
            () => {},
          )
      }
      onRemove={
        abilityAlerts.settings.some((reminder) => reminder.key === editing.draft.key)
          ? () =>
              void abilityAlerts.remove(editing.draft.key, ...editing.alsoSaved.map(({ key }) => key)).then(
                () => setEditing(null),
                () => {},
              )
          : undefined
      }
    />
  ) : null

  return { controls, countsByUnit, dialog }
}
