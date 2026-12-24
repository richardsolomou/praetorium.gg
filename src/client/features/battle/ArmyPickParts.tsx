import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  type ArmyPartStanding,
  armyChoiceStanding,
  armyChoiceUsesOf,
  type ChoiceClock,
  type FrozenChoiceLimit,
  picksOnlyAtStart,
} from '../../../core/armyChoiceLimits'
import { armyChoiceCompletion, armyChoicePress, type ChoiceBattle } from '../../../core/armyChoicePress'
import type { ArmyChoiceUse } from '../../../core/battle'
import { type BattleChoice, battleChipLabels, savedBattleChoice } from '../../../core/battleChoices'
import { pressedClass } from '../../components/pressedClass'
import type { Army } from '../../sides'
import type { SendPick } from './ArmyPickRow'
import { armyPickCorrectable, CorrectArmyPick } from './CorrectArmyPick'

const HELD = 'inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary/15 text-primary'
const MARK = 'text-[0.6875rem] opacity-75'

/**
 * The army's line of a pick made of parts, as Code Chivalric's Oath is a Deed and a Quality: one band with each part
 * under its own label, read as the authority reads it (`armyChoiceStanding`'s `parts`). An open part shows its options
 * and its own Choose / Rolled switch; a held one reads as one line, with Completed where it holds until then and Correct
 * for that part alone; a part that builds up, as the Qualities of Heroes of Legend's extra Oaths, shows what stays on
 * above what is left to add. The opponent reads the same lines with nothing to press.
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
  /** Whether this device can't record: its actions are hidden. */
  disabled: boolean
  /** Whether a command is on its way: every control stays where it is, disabled. */
  pending: boolean
  groupLabel: string
  onSend: SendPick
  className?: string
}) {
  // Each part's switch is set for one moment, as the one-part row's is: the next starts on Choose again.
  const moment = clock.order(clock.now)
  const [rolledAt, setRolledAt] = useState<Readonly<Record<string, number>>>({})
  const rule = choice.rule.name
  const limits = army.roster?.built?.choiceLimits
  const { selection } = limit
  const labels = choice.options.map(({ label }) => label)
  const standing = armyChoiceStanding(limits, rule, army.choiceUses, clock, labels)
  const short = battleChipLabels(rule, choice.options)
  const nameOf = (label: string) => choice.options.find((option) => option.label === label)?.name ?? label
  const labelOf = (option: string) => savedBattleChoice(choice, [option])[0]!
  const uses = armyChoiceUsesOf(army.choiceUses, rule)
  const usesOf = (label: string) => uses.filter((use) => labelOf(use.option) === label)
  const overLimit = (label: string) => usesOf(label).some((use) => use.overLimit)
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
  /** A chip that stands with nothing to press: a held pick, or one a part keeps on. */
  const held = (chip: string, use: ArmyChoiceUse | undefined, how: string, round?: boolean) => {
    const mark = marks(use, round)
    const over = overLimit(chip)
    return (
      <span
        key={chip}
        aria-label={[nameOf(chip), how, use?.rolled ? 'rolled' : '', over ? 'recorded over the limit' : ''].filter(Boolean).join(', ')}
        className={cn(pressedClass, HELD, over && 'border-destructive/50 text-destructive')}
      >
        {short.get(chip)}
        {mark ? <span className={MARK}>{mark}</span> : null}
      </span>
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
      <span className={MARK}>Completed R{use.completed}</span>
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
        {completion ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 px-2 text-xs text-parchment"
            disabled={pending}
            onClick={() => onSend(completion)}
          >
            Completed
          </Button>
        ) : null}
        {disabled || !armyPickCorrectable(army, choice, battle, clock, part) ? null : (
          <CorrectArmyPick army={army} choice={choice} battle={battle} clock={clock} onSend={onSend} part={part} disabled={pending} />
        )}
      </>
    )
    const switcher = part.roll ? (
      <fieldset className="m-0 inline-flex min-w-0 overflow-hidden rounded-md border border-edge p-0">
        <legend className="sr-only">How {part.name} is picked this time</legend>
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={rolled === value}
            disabled={disabled || pending}
            className="min-h-8 px-2.5 text-xs text-dim aria-pressed:bg-primary/15 aria-pressed:text-primary"
            onClick={() => setRolledAt((current) => ({ ...current, [part.name]: value ? moment : -Infinity }))}
          >
            {value ? `Rolled ${part.roll!.count}` : `Choose ${part.choose}`}
          </button>
        ))}
      </fieldset>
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
        <Button
          key={chip}
          variant="outline"
          size="sm"
          aria-pressed={active.has(chip)}
          aria-label={name}
          disabled={disabled || pending || Boolean(blocked)}
          className={cn(pressedClass, 'gap-1.5', blocked === 'spent' && 'border-dashed bg-transparent text-faint disabled:opacity-100')}
          onClick={() => onSend(press(chip).change)}
        >
          <span className={cn(!active.has(chip) && !blocked && 'text-bone', blocked === 'spent' && 'line-through')}>{short.get(chip)}</span>
        </Button>
      )
    }
    const group = (shown: readonly string[], render: (chip: string) => ReactNode, name = part.name) => (
      <fieldset aria-label={`${groupLabel}, ${name}`} className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0">
        {shown.map(render)}
      </fieldset>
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

    // A held part reads as one line: its pick and how long it holds, or the pick completed where none can follow it.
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

  // Where another rule opens a pick past the first, as Heroes of Legend: whether this is one, or what the next waits on.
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
      {notes.map((text) => (
        <p key={text} className="text-xs text-dim">
          {text}
        </p>
      ))}
    </div>
  )
}
