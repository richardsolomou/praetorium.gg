import { BellRing } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { groupedReminders, type RosterReminder } from '../../../core/reminders'
import type { ReminderDismissalScope } from './reminderDismissals'
import { RuleText } from '../../components/RuleText'
import { DatasheetUnit } from '../../components/UnitFromVsData'
import { useReminderSummaries, type ReminderSummarySource } from './reminderSummaries'
import { RuleSummarySkeleton, RuleSummaryText } from '../../components/RuleSummaryText'
import { useMissionSummary } from '../../ruleSummaries'
import { MISSION_ACTION_REMINDER_PREFIX } from '../../missionActionReminders'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { DropdownMenuItem } from '../../components/Menu'
import { ReminderChoiceUses } from './ArmyChoiceUses'
import type { ComponentProps } from 'react'

export function ReminderDialog({
  reminders,
  moment,
  confirmLabel,
  summarySource,
  onDismiss,
  onDone,
  choiceUses,
}: {
  reminders: readonly RosterReminder[]
  moment: string
  confirmLabel: string
  summarySource: (reminder: RosterReminder) => ReminderSummarySource
  onDismiss: (reminders: readonly RosterReminder[], scope: ReminderDismissalScope) => void
  onDone: () => void
  /** The viewer's army, whose use of an alert's army-wide pick, as this round's Combat Doctrine, is recorded under it. */
  choiceUses?: Omit<ComponentProps<typeof ReminderChoiceUses>, 'rule'>
}) {
  const groups = groupedReminders(reminders)
  return (
    <BattlePromptDialog open minimizedLabel="Battle reminders">
      <BattleDialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BellRing className="size-4 text-parchment" /> Battle {groups.length === 1 ? 'reminder' : 'reminders'}
          </DialogTitle>
          <DialogDescription>{moment}</DialogDescription>
        </DialogHeader>

        <DialogBody>
          <div className="phone-bleed divide-y divide-edge border-y border-edge">
            {groups.map(({ reminder, members, units }) => (
              <article key={reminder.key} className="bleed-px-0 py-3">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-semibold text-bone">{reminder.ability}</h3>
                  {groups.length > 1 ? <HideFor ability={reminder.ability} onHide={(scope) => onDismiss(members, scope)} /> : null}
                </div>
                {units ? <p className="mt-0.5 text-xs text-dim">{units}</p> : null}
                {reminder.key.startsWith(MISSION_ACTION_REMINDER_PREFIX) ? (
                  <MissionActionText id={reminder.description} />
                ) : (
                  <ReminderRule reminder={reminder} source={summarySource(reminder)} />
                )}
                {choiceUses ? <ReminderChoiceUses {...choiceUses} rule={reminder.ability} /> : null}
              </article>
            ))}
          </div>
        </DialogBody>

        {/* One reminder's Hide for… sits beside the button that closes it, both under the thumb. */}
        <DialogFooter className="flex-row justify-end gap-2">
          {groups.length === 1 ? (
            <HideFor ability={groups[0]!.reminder.ability} onHide={(scope) => onDismiss(groups[0]!.members, scope)} footer />
          ) : null}
          <Button onClick={onDone}>{confirmLabel}</Button>
        </DialogFooter>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

/** An ability's alert, described by its rule's summary as the datasheet of the unit it alerts for shows it. */
function ReminderRule({ reminder, source }: { reminder: RosterReminder; source: ReminderSummarySource }) {
  if (source.vsDataId) return <RecordedRule reminder={reminder} source={source} />
  return (
    <DatasheetUnit.Provider value={source.owner}>
      <RuleText text={reminder.description} rules={[]} name={reminder.ability} abilityId={source.abilityId} className="mt-2 text-xs" />
    </DatasheetUnit.Provider>
  )
}

/**
 * An alert a battle froze with its VS Data record, described by that record's summary as the watch
 * describes it (`reminderRuleSummary`), its words blank or not; where none is found it shows by its name alone.
 */
function RecordedRule({ reminder, source }: { reminder: RosterReminder; source: ReminderSummarySource }) {
  const [summary] = useReminderSummaries([{ reminder, source }])
  if (summary === undefined) return <RuleSummarySkeleton className="mt-2" />
  return summary ? <RuleSummaryText summary={summary} className="mt-2 text-xs" /> : null
}

/** A mission action's alert, described by its VS Data action ID: that action's summary, formatted. */
function MissionActionText({ id }: { id: string }) {
  const { summary, pending } = useMissionSummary('mission-action', id)
  if (summary) return <RuleSummaryText summary={summary} className="mt-2 text-xs" />
  return pending ? <RuleSummarySkeleton className="mt-2" /> : null
}

function HideFor({
  ability,
  onHide,
  footer = false,
}: {
  ability: string
  onHide: (scope: ReminderDismissalScope) => void
  footer?: boolean
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant={footer ? 'outline' : 'ghost'}
            size={footer ? 'default' : 'sm'}
            className={cn(!footer && 'h-7 px-2 text-xs', 'max-sm:min-h-10 max-sm:px-3.5 max-sm:text-[0.9375rem]')}
            aria-label={`Hide ${ability} for a period`}
          />
        }
      >
        Hide for…
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem onClick={() => onHide('phase')}>This phase</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onHide('turn')}>This turn</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onHide('round')}>This round</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onHide('battle')}>This battle</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
