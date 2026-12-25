import { type ReactNode, useState } from 'react'
import { cn } from '@/lib/utils'
import {
  type ArmyPartStanding,
  armyChoiceStanding,
  type ChoiceClock,
  type FrozenChoiceLimit,
  picksOnlyAtStart,
} from '../../../core/armyChoiceLimits'
import { armyChoiceCompletion, armyChoicePress, type ChoiceBattle } from '../../../core/armyChoicePress'
import type { ArmyChoiceUse } from '../../../core/battle'
import { type BattleChoice, savedBattleChoice } from '../../../core/battleChoices'
import { pressedClass } from '../../components/pressedClass'
import type { Army } from '../../sides'
import type { SendPick } from './ArmyPickRow'
import { ChooseOrRolled, CompletePick, HeldPick, PickGroup, PickMark, PickNotes, PickOption, readPickOptions } from './ArmyPickControls'
import { armyPickCorrectable, CorrectArmyPick } from './CorrectArmyPick'

/**
 * The army's line of a pick made of parts, as Code Chivalric's Oath is a Deed and a Quality, each part
 * read by `armyChoiceStanding`'s `parts` and corrected alone.
 */
export function ArmyPickParts({
  army,
  choice,
  battle,
  clock,
  limit,
  disabled,
  pending,
  groupLabel,
  onSend,
  className,
}: {
  army: Army
  choice: BattleChoice
  battle: ChoiceBattle
  clock: ChoiceClock
  limit: FrozenChoiceLimit & { selection: NonNullable<FrozenChoiceLimit['selection']> }
  disabled: boolean
  /** Whether a command is on its way: every control stays in place, disabled. */
  pending: boolean
  groupLabel: string
  onSend: SendPick
  className?: string
}) {
  // Each part's switch is set for one moment: the next starts on Choose again.
  const moment = clock.order(clock.now)
  const [rolledAt, setRolledAt] = useState<Readonly<Record<string, number>>>({})
  const { rule, limits, labels, short, nameOf, labelOf, usesOf, overLimit } = readPickOptions(army, choice)
  const { selection } = limit
  const standing = armyChoiceStanding(limits, rule, army.choiceUses, clock, labels)
  const parts = standing.parts ?? []
  const lead = parts.find(({ part }) => part.lasts === 'until-completed')

  const label = (text: string, end: ReactNode) => (
    <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
      <p className="text-xs text-dim">{text}</p>
      <div className="ml-auto flex items-center gap-1">{end}</div>
    </div>
  )
  const marks = (use: ArmyChoiceUse | undefined, round?: boolean) =>
    [use?.rolled ? 'Rolled' : '', round && use ? `R${use.round}` : ''].filter(Boolean).join(' ')
  const held = (chip: string, use: ArmyChoiceUse | undefined, how: string, round?: boolean) => {
    const over = overLimit(chip)
    return (
      <HeldPick
        key={chip}
        name={[nameOf(chip), how, use?.rolled ? 'rolled' : '', over ? 'recorded over the limit' : ''].filter(Boolean).join(', ')}
        over={over}
        mark={marks(use, round)}
      >
        {short.get(chip)}
      </HeldPick>
    )
  }
  /** A pick completed by now, as a fulfilled Deed: dashed, not struck, as it was done rather than spent. */
  const fulfilled = (chip: string, use: ArmyChoiceUse) => (
    <span
      key={chip}
      aria-label={`${nameOf(chip)}, completed in round ${use.completed}`}
      className={cn(pressedClass, 'inline-flex items-center gap-1.5 rounded-md border border-dashed border-edge text-faint')}
    >
      {short.get(chip)}
      <PickMark>Completed R{use.completed}</PickMark>
    </span>
  )

  const row = ({ part, active: on, locked }: ArmyPartStanding) => {
    const chips = labels.filter((each) => part.options.some((option) => labelOf(option) === each))
    const active = new Set(savedBattleChoice(choice, on))
    const rolled = part.roll !== undefined && rolledAt[part.name] === moment
    const press = (chip: string) => armyChoicePress(limits, choice, army.choiceUses, clock, chip, rolled)
    const open = (chip: string) => usesOf(chip).findLast((use) => use.completed === undefined)
    const done = (chip: string) => usesOf(chip).findLast((use) => use.completed !== undefined && use.completed <= battle.round)
    const completion = part.lasts === 'until-completed' && !disabled ? armyChoiceCompletion(army.choiceUses, rule, part) : null
    const actions = (
      <>
        {completion ? <CompletePick completion={completion} pending={pending} onSend={onSend} /> : null}
        {disabled || !armyPickCorrectable(army, choice, battle, clock, part) ? null : (
          <CorrectArmyPick army={army} choice={choice} battle={battle} clock={clock} onSend={onSend} part={part} disabled={pending} />
        )}
      </>
    )
    const switcher = part.roll ? (
      <ChooseOrRolled
        choose={part.choose}
        roll={part.roll.count}
        rolled={rolled}
        legend={`How ${part.name} is picked this time`}
        disabled={disabled || pending}
        onChange={(value) => setRolledAt((current) => ({ ...current, [part.name]: value ? moment : -Infinity }))}
      />
    ) : null
    const pickable = (chip: string) => {
      const blocked = press(chip).blocked
      const completed = done(chip)
      const name = [
        nameOf(chip),
        completed ? `completed in round ${completed.completed}` : '',
        blocked === 'spent' ? 'already picked this battle' : '',
        blocked === 'active' ? 'already active' : '',
        blocked === 'locked' || blocked === 'at-once' ? 'already picked' : '',
        overLimit(chip) ? 'recorded over the limit' : '',
      ]
        .filter(Boolean)
        .join(', ')
      if (completed && blocked) return fulfilled(chip, completed)
      return (
        <PickOption
          key={chip}
          name={name}
          pressed={active.has(chip)}
          blocked={Boolean(blocked)}
          spent={blocked === 'spent'}
          disabled={disabled || pending}
          onPick={() => onSend(press(chip).change)}
        >
          {short.get(chip)}
        </PickOption>
      )
    }
    const group = (shown: readonly string[], render: (chip: string) => ReactNode, name = part.name) => (
      <PickGroup label={`${groupLabel}, ${name}`}>{shown.map(render)}</PickGroup>
    )

    // A part that builds up, as the Qualities of Heroes of Legend's extra Oaths: what stays on, then what is left to add.
    if (selection.stacks && part.lasts === 'battle') {
      const kept = chips.filter((chip) => active.has(chip))
      const left = chips.filter((chip) => !active.has(chip))
      return (
        <div key={part.name} className="flex flex-col gap-2.5">
          {kept.length ? (
            <div className="flex flex-col gap-1.5">
              {label(`${part.name}, active all battle`, actions)}
              {group(kept, (chip) => held(chip, open(chip), 'active all battle', true), `${part.name}, active`)}
            </div>
          ) : null}
          {!locked && left.length ? (
            <div className="flex flex-col gap-1.5">
              {label(
                kept.length ? `Add a ${part.name}` : part.name,
                kept.length ? (
                  switcher
                ) : (
                  <>
                    {switcher}
                    {actions}
                  </>
                ),
              )}
              {group(left, pickable)}
            </div>
          ) : null}
        </div>
      )
    }

    if (locked) {
      const standingChips = chips.filter((chip) => active.has(chip) || open(chip))
      const completedChips = standingChips.length ? [] : chips.filter((chip) => done(chip))
      return (
        <div key={part.name} className="flex flex-col gap-1.5">
          {label(part.name, actions)}
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
            {group([...standingChips, ...completedChips], (chip) =>
              standingChips.includes(chip)
                ? held(chip, open(chip), part.lasts === 'until-completed' ? 'until completed' : 'all battle')
                : fulfilled(chip, done(chip)!),
            )}
            {standingChips.length ? (
              <span className="text-xs text-dim">{part.lasts === 'until-completed' ? 'Until completed' : 'All battle'}</span>
            ) : null}
          </div>
        </div>
      )
    }

    return (
      <div key={part.name} className="flex flex-col gap-1.5">
        {label(
          part.name,
          <>
            {switcher}
            {actions}
          </>,
        )}
        {group(chips, pickable)}
      </div>
    )
  }

  const from = limit.selectionFrom
  const extra = from && parts.some((part) => part.extra && !part.locked) ? `Extra pick, from ${from}` : null
  const leadLeft = lead ? lead.part.options.some((option) => !usesOf(labelOf(option)).length) : false
  const next =
    from && lead && !picksOnlyAtStart(selection) && parts.every((part) => part.locked) && lead.active.length && leadLeft
      ? `Next pick once this ${lead.part.name} is completed, from ${from}`
      : null
  const overs = labels.filter(overLimit).map((chip) => short.get(chip) ?? chip)
  const notes = [
    ...(extra ? [extra] : []),
    ...(next ? [next] : []),
    ...(overs.length ? [`${overs.join(', ')} went over the limit when the picks synced.`] : []),
  ]
  return (
    <div className={cn('flex min-w-0 flex-col gap-3', className)}>
      {parts.map(row)}
      <PickNotes notes={notes} />
    </div>
  )
}
