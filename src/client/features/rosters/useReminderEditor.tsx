import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useMemo, useState } from 'react'
import {
  armyReminder,
  fieldedReminders,
  reminderKey,
  reminderKeysOf,
  reminderTimingCountsByUnit,
  savedAbilityReminder,
  suggestReminderTimings,
  suggestReminderWhileDestroyed,
  type ReminderSubject,
} from '../../../core/reminders'
import type { RosterPick } from '../../../core/roster'
import { reminderAbilitiesQuery } from '../../queries'
import { ownWords } from '../../../core/sourceText'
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
  const [editing, setEditing] = useState<{ draft: ReminderDraft; rule: ReactNode } | null>(null)
  const resetAbilityAlert = abilityAlerts.reset
  const controls = {
    active: (subject: ReminderSubject) => savedAbilityReminder(abilityAlerts.settings, reminderKeysOf(subject)) !== undefined,
    onSelect: (subject: ReminderSubject, rule: ReactNode) => {
      const key = reminderKey(subject)
      const description = ownWords(subject.description ?? '') ?? ''
      const suggested = subject.reminder ?? {
        timings: suggestReminderTimings(description),
        ...(suggestReminderWhileDestroyed(description) ? { whileDestroyed: true as const } : {}),
      }
      resetAbilityAlert()
      // An alert saved under the rule's name before VS Data keyed it stays the one it edits (`reminderKeysOf`).
      const saved = savedAbilityReminder(abilityAlerts.settings, reminderKeysOf(subject))
      const draft: ReminderDraft = saved
        ? { ...saved, description: subject.description ?? saved.description }
        : {
            key,
            ability: subject.name,
            description: subject.description ?? '',
            timings: suggested.timings,
            ...(!armyReminder(subject) && suggested.whileDestroyed ? { whileDestroyed: true } : {}),
          }
      setEditing({ draft, rule })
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
        void abilityAlerts.save(reminder).then(
          () => setEditing(null),
          () => {},
        )
      }
      onRemove={
        abilityAlerts.settings.some((reminder) => reminder.key === editing.draft.key)
          ? () =>
              void abilityAlerts.remove(editing.draft.key).then(
                () => setEditing(null),
                () => {},
              )
          : undefined
      }
    />
  ) : null

  return { controls, countsByUnit, dialog }
}
