import { BellRing } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { UnitState } from '../../../core/battle'
import { attachedUnits, joinedWith } from '../../../core/attachedUnits'
import { attachedUnitLabels, unitsToReserves } from '../../../core/battleUnits'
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
import { type ComponentProps, useState } from 'react'

export function ReminderDialog({
  reminders,
  moment,
  confirmLabel,
  summarySource,
  onDismiss,
  onDone,
  choiceUses,
  reserves,
}: {
  reminders: readonly RosterReminder[]
  moment: string
  confirmLabel: string
  summarySource: (reminder: RosterReminder) => ReminderSummarySource
  onDismiss: (reminders: readonly RosterReminder[], scope: ReminderDismissalScope) => void
  onDone: () => void
  choiceUses?: Omit<ComponentProps<typeof ReminderChoiceUses>, 'rule'>
  /** For the reminders that ask which units go into Strategic Reserves. */
  reserves?: {
    units: readonly UnitState[]
    asks: (reminder: RosterReminder) => boolean
    pending: boolean
    /** Closes the window while the picked units move, so it comes back only if one didn't. */
    moving: boolean
    onMove: (unitKeys: readonly string[]) => void
  }
}) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const groups = groupedReminders(reminders).map((group) => {
    const asking = reserves ? group.members.filter(reserves.asks) : []
    const reached = new Set(asking.flatMap((member) => unitsToReserves(reserves?.units ?? [], member)))
    return { ...group, leaving: reserves?.units.filter((unit) => reached.has(unit)) ?? [] }
  })
  const offered = new Set(groups.flatMap(({ leaving }) => leaving.map((unit) => unit.key)))
  const picked = [...ticked].filter((key) => offered.has(key))
  const tick = (key: string, on: boolean) =>
    setTicked((current) => new Set(on ? [...current, key] : [...current].filter((each) => each !== key)))
  const onlyReserves = groups.every(({ leaving }) => leaving.length > 0)
  return (
    <BattlePromptDialog open={!reserves?.moving} minimizedLabel={onlyReserves ? 'Units to reserves' : 'Battle reminders'}>
      <BattleDialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BellRing className="size-4 text-parchment" />{' '}
            {onlyReserves ? 'Units to reserves' : `Battle ${groups.length === 1 ? 'reminder' : 'reminders'}`}
          </DialogTitle>
          <DialogDescription>{moment}</DialogDescription>
        </DialogHeader>

        <DialogBody>
          <div className="phone-bleed divide-y divide-edge border-y border-edge">
            {groups.map(({ reminder, members, units, leaving }) => (
              <article key={reminder.key} className="bleed-px-0 py-3">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-semibold text-bone">{reminder.ability}</h3>
                  {groups.length > 1 ? <HideFor ability={reminder.ability} onHide={(scope) => onDismiss(members, scope)} /> : null}
                </div>
                {units && !leaving.length ? <p className="mt-0.5 text-xs text-dim">{units}</p> : null}
                {reminder.key.startsWith(MISSION_ACTION_REMINDER_PREFIX) ? (
                  <MissionActionText id={reminder.description} />
                ) : (
                  <ReminderRule reminder={reminder} source={summarySource(reminder)} />
                )}
                {choiceUses ? <ReminderChoiceUses {...choiceUses} rule={reminder.ability} /> : null}
                {reserves && leaving.length ? (
                  <LeavingUnits
                    ability={reminder.ability}
                    army={reserves.units}
                    leaving={leaving}
                    ticked={ticked}
                    disabled={reserves.pending}
                    onTick={tick}
                  />
                ) : null}
              </article>
            ))}
          </div>
        </DialogBody>

        <DialogFooter className="flex-row flex-wrap justify-end gap-2">
          {groups.length === 1 ? (
            <HideFor ability={groups[0]!.reminder.ability} onHide={(scope) => onDismiss(groups[0]!.members, scope)} footer />
          ) : null}
          {reserves && offered.size ? (
            <Button disabled={reserves.pending} onClick={() => (picked.length ? reserves.onMove(picked) : onDone())}>
              {picked.length ? `Move ${picked.length} to reserves` : 'Keep all'}
            </Button>
          ) : (
            <Button onClick={onDone}>{confirmLabel}</Button>
          )}
        </DialogFooter>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

function LeavingUnits({
  ability,
  army,
  leaving,
  ticked,
  disabled,
  onTick,
}: {
  ability: string
  army: readonly UnitState[]
  leaving: readonly UnitState[]
  ticked: ReadonlySet<string>
  disabled: boolean
  onTick: (key: string, on: boolean) => void
}) {
  return (
    <fieldset className="mt-2">
      <legend className="sr-only">Units to put into Strategic Reserves with {ability}</legend>
      {leaving.map((unit) => {
        const { name, joined } = attachedUnitLabels(army, {
          host: unit,
          joined: attachedUnits(army, unit.key).filter((each) => each !== unit && !each.destroyed),
        })
        return (
          <label key={unit.key} className="flex min-h-11 cursor-pointer items-center gap-3 border-t border-edge py-1.5 text-sm">
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-parchment"
              checked={ticked.has(unit.key)}
              disabled={disabled}
              onChange={(event) => onTick(unit.key, event.target.checked)}
            />
            <span className="min-w-0">
              <span className="block text-bone">{name}</span>
              {joined.length ? <span className="block text-xs text-dim">{joinedWith(joined)}</span> : null}
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}

function ReminderRule({ reminder, source }: { reminder: RosterReminder; source: ReminderSummarySource }) {
  if (source.vsDataId) return <RecordedRule reminder={reminder} source={source} />
  return (
    <DatasheetUnit.Provider value={source.owner}>
      <RuleText text={reminder.description} rules={[]} name={reminder.ability} abilityId={source.abilityId} className="mt-2 text-xs" />
    </DatasheetUnit.Provider>
  )
}

/**
 * Described by its frozen record's summary (`reminderRuleSummary`), its words blank or not; where none is
 * found it shows by its name alone.
 */
function RecordedRule({ reminder, source }: { reminder: RosterReminder; source: ReminderSummarySource }) {
  const [summary] = useReminderSummaries([{ reminder, source }])
  if (summary === undefined) return <RuleSummarySkeleton className="mt-2" />
  return summary ? <RuleSummaryText summary={summary} className="mt-2 text-xs" /> : null
}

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
