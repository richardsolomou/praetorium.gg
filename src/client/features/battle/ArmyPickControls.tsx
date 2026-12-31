import { combatChoiceRule } from '../../../core/choiceRule'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { armyChoiceUsesOf } from '../../../core/armyChoiceLimits'
import { type BattleChoice, battleChipLabels, savedBattleChoice } from '../../../core/battleChoices'
import { pressedClass } from '../../components/pressedClass'
import type { Army } from '../../sides'
import type { ArmyPickFields, SendPick } from './ArmyPickRow'

/** What a pick's row reads of its options: their names, and the army's uses of each under whichever spelling was saved. */
export function readPickOptions(army: Army, choice: BattleChoice) {
  const rule = combatChoiceRule(choice.rule)
  const uses = armyChoiceUsesOf(army.choiceUses, rule)
  const labelOf = (option: string) => savedBattleChoice(choice, [option])[0]!
  const usesOf = (label: string) => uses.filter((use) => labelOf(use.option) === label)
  return {
    rule,
    limits: army.roster?.built?.choiceLimits,
    labels: choice.options.map(({ label }) => label),
    short: battleChipLabels(rule.rule, choice.options),
    nameOf: (label: string) => choice.options.find((option) => option.label === label)?.name ?? label,
    labelOf,
    usesOf,
    overLimit: (label: string) => usesOf(label).some((use) => use.overLimit),
  }
}

export function PickGroup({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <fieldset aria-label={label} className={cn('m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0', className)}>
      {children}
    </fieldset>
  )
}

/** An option to press; `blocked` can't be pressed as the rule stands, and `spent` is struck out. */
export function PickOption({
  name,
  pressed,
  blocked,
  spent,
  disabled,
  className,
  mark,
  onPick,
  children,
}: {
  name: string
  pressed: boolean
  blocked: boolean
  spent: boolean
  disabled: boolean
  className?: string
  mark?: string
  onPick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-pressed={pressed}
      aria-label={name}
      disabled={disabled || blocked}
      className={cn(pressedClass, 'gap-1.5', spent && 'border-dashed bg-transparent text-faint disabled:opacity-100', className)}
      onClick={onPick}
    >
      <span className={cn(!pressed && !blocked && 'text-bone', spent && 'line-through')}>{children}</span>
      {mark ? <PickMark>{mark}</PickMark> : null}
    </Button>
  )
}

export function CompletePick({
  completion,
  pending,
  onSend,
  className,
}: {
  completion: ArmyPickFields
  pending: boolean
  onSend: SendPick
  className?: string
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn('h-8 px-2 text-xs text-parchment', className)}
      disabled={pending}
      onClick={() => onSend(completion)}
    >
      Completed
    </Button>
  )
}

export function PickNotes({ notes }: { notes: readonly string[] }) {
  return notes.map((text) => (
    <p key={text} className="text-xs text-dim">
      {text}
    </p>
  ))
}

export function PickMark({ children }: { children: ReactNode }) {
  return <span className="text-[0.6875rem] opacity-75">{children}</span>
}

export function HeldPick({ name, over = false, mark, children }: { name: string; over?: boolean; mark?: string; children: ReactNode }) {
  return (
    <span
      aria-label={name}
      className={cn(
        pressedClass,
        'inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary/15 text-primary',
        over && 'border-destructive/50 text-destructive',
      )}
    >
      {children}
      {mark ? <PickMark>{mark}</PickMark> : null}
    </span>
  )
}

export function ChooseOrRolled({
  choose,
  roll,
  rolled,
  legend,
  title,
  disabled,
  className,
  onChange,
}: {
  choose: number
  roll: number
  rolled: boolean
  legend: string
  title?: string
  disabled: boolean
  className?: string
  onChange: (rolled: boolean) => void
}) {
  return (
    <fieldset className={cn('m-0 inline-flex min-w-0 overflow-hidden rounded-md border border-edge p-0', className)} title={title}>
      <legend className="sr-only">{legend}</legend>
      {[false, true].map((value) => (
        <button
          key={String(value)}
          type="button"
          aria-pressed={rolled === value}
          disabled={disabled}
          className="min-h-8 px-2.5 text-xs text-dim aria-pressed:bg-primary/15 aria-pressed:text-primary"
          onClick={() => onChange(value)}
        >
          {value ? `Rolled ${roll}` : `Choose ${choose}`}
        </button>
      ))}
    </fieldset>
  )
}
