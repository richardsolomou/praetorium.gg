import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { armyChoiceStanding, armyChoiceUsesOf, choiceLimitOf, picksOnlyAtStart } from '../../../core/armyChoiceLimits'
import {
  armyChoiceClock,
  armyChoiceCompletion,
  armyChoicePress,
  type ChoiceBattle,
  momentPickRolled,
  nextPickRound,
} from '../../../core/armyChoicePress'
import type { ArmyChoiceUse, Command } from '../../../core/battle'
import { type BattleChoice, battleChipLabels, savedBattleChoice } from '../../../core/battleChoices'
import { pressedClass } from '../../components/pressedClass'
import { armyPickCorrectable, CorrectArmyPick } from './CorrectArmyPick'
import { ArmyPickParts } from './ArmyPickParts'
import type { Army } from '../../sides'
import type { SendCommand } from './useCommand'

/** The fields of a `use-army-choice` for the army that a row sends. */
export type ArmyPickFields = Omit<Extract<Command, { kind: 'use-army-choice' }>, 'kind' | 'rule' | 'unitKey' | 'playerId'>
/** What a later step of a pick sent as several commands relies on, and what the player is told if it doesn't land. */
export type PickStep = Pick<NonNullable<Parameters<SendCommand>[1]>, 'holds' | 'failed'>
export type SendPick = (fields: ArmyPickFields, step?: PickStep) => void

const rounds = (marks: readonly number[]) => marks.map((round) => `R${round}`).join(' ')
const and = (items: readonly string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? ''))

/**
 * The army's line of one army-wide pick whose list froze its limits, as the authority reads it (`armyChoiceStanding`):
 * spent options struck with the round they were used, the extra uses left, a pick that holds for the battle on one
 * line, picks that build up above what is left to add, the Choose / Rolled switch where the rule has dice, and what
 * synced over the limit. A rule its list froze no limits for keeps the row it always had (`unlimited`).
 */
export function ArmyPickRow({
  army,
  choice,
  battle,
  disabled,
  pending = false,
  groupLabel,
  onSend,
  className,
  unlimited,
}: {
  army: Army
  choice: BattleChoice
  battle: ChoiceBattle
  /** Whether this device can't record: it doesn't play the army, or the battle isn't running. Its actions are hidden. */
  disabled: boolean
  /**
   * Whether a command is on its way: every control stays where it is, disabled, so Completed and Correct don't vanish
   * and come back on each press.
   */
  pending?: boolean
  groupLabel: string
  onSend: SendPick
  className?: string
  /** The row as it always was, for a rule its list froze no limits for. */
  unlimited: ReactNode
}) {
  const clock = armyChoiceClock(battle, army.playerId)
  const inert = disabled || pending
  // The switch is set for one moment: the next starts on Choose again, as the mock-up's rounds do.
  const moment = clock ? clock.order(clock.now) : null
  const [rolledAt, setRolledAt] = useState<number | null>(null)
  const rolled = moment !== null && rolledAt === moment
  const limits = army.roster?.built?.choiceLimits
  const rule = choice.rule.name
  const limit = choiceLimitOf(limits, rule)
  if (!clock || !limit || (!limit.selection && !limit.allActive)) return unlimited
  // A pick made of parts, as Code Chivalric's Deed and Quality, has a row of its own.
  if (limit.selection?.parts && !limit.allActive)
    return (
      <ArmyPickParts
        army={army}
        choice={choice}
        battle={battle}
        clock={clock}
        limit={{ ...limit, selection: limit.selection }}
        disabled={disabled}
        pending={pending}
        groupLabel={groupLabel}
        onSend={onSend}
        className={className}
      />
    )
  const selection = limit.selection
  const labels = choice.options.map(({ label }) => label)
  // Chosen and rolled options never mix at one moment, so once this moment has a pick the switch shows how it came.
  const picked = selection?.roll ? momentPickRolled(army.choiceUses, rule, selection, clock) : null
  const how = picked ? picked.rolled === true : rolled
  const standing = armyChoiceStanding(limits, rule, army.choiceUses, clock, labels)
  const short = battleChipLabels(rule, choice.options)
  const nameOf = (label: string) => choice.options.find((option) => option.label === label)?.name ?? label
  const uses = armyChoiceUsesOf(army.choiceUses, rule)
  const usesOf = (label: string) => uses.filter((use) => savedBattleChoice(choice, [use.option])[0] === label)
  // The authority lets a later pick stand even where it synced over the limit, as a Hyper-adaptation recorded offline in
  // round 2 past round 1's, so a rule that doesn't build up reads active what stands without such picks: the valid one
  // stays lit, and the one over the limit is marked red. Picks that build up keep one over the limit beside the rest, and
  // a Contract reads as the authority does, since Completed marks its latest open use, over the limit or not.
  const valid =
    selection?.stacks || selection?.lasts === 'until-completed'
      ? standing
      : armyChoiceStanding(
          limits,
          rule,
          army.choiceUses.filter((use) => !use.overLimit),
          clock,
          labels,
        )
  const active = new Set(savedBattleChoice(choice, valid.active))
  const thisRound = (label: string) => usesOf(label).some((use) => use.round === battle.round && use.completed === undefined)
  const overLimit = (label: string) => usesOf(label).some((use) => use.overLimit)
  const press = (label: string) => armyChoicePress(limits, choice, army.choiceUses, clock, label, how)
  const send = (label: string) => onSend(press(label).change)
  const once = selection?.repeat === 'once-per-battle'
  // Why a held option holds: until it is completed; for the battle where the battle locks it or the rule picks only
  // in the first battle round or before it, as round 1's Gift under Final Ingredient alone, whose lock the added pick
  // lifts; else it is the only one standing of a rule that picks again, as Manifold Maladies' Gift, and comes off once
  // another stands beside it.
  const heldFor =
    selection?.lasts === 'until-completed'
      ? 'held until completed'
      : standing.locked || (selection && picksOnlyAtStart(selection))
        ? 'held for the battle'
        : 'held until another is picked'

  /**
   * An option as a chip: pressed where used this round, struck where spent, dimmed while this moment is full. Only the
   * rounds it was used in are written on it; why it can't be pressed is in its name, and a full moment or a pick synced
   * over the limit gets one line under the row, so no chip grows onto a line of its own.
   */
  const chip = (label: string, history: boolean) => {
    const pressed = thisRound(label)
    // A pressed option is asked too: one only carried into this round, as round 1's Gift held for the battle beside the
    // one Final Ingredient added, can't be taken off, so it reads held.
    const blocked = press(label).blocked
    // A roll that spends nothing, as Combat Drugs', leaves the option open: its rounds read "Rolled", not "Used".
    const earlier = history ? usesOf(label).filter((use) => use.round < battle.round) : []
    const free = (use: ArmyChoiceUse) => use.rolled === true && selection?.roll?.spends === false
    const shown = [...new Set(earlier.filter((use) => !free(use)).map((use) => use.round))]
    const rolledIn = [...new Set(earlier.filter(free).map((use) => use.round))].filter((round) => !shown.includes(round))
    const mark = [shown.length ? `Used ${rounds(shown)}` : '', rolledIn.length ? `Rolled ${rounds(rolledIn)}` : '']
      .filter(Boolean)
      .join(' · ')
    const over = overLimit(label)
    // Its name also says this round's use, as every pick row's does, though the chip shows it only as pressed.
    const current = pressed ? usesOf(label).filter((use) => use.round === battle.round && use.completed === undefined) : []
    // A copy carried into this round names the round its option was picked in, the latest one not carried before it.
    const pickedIn = (use: ArmyChoiceUse) =>
      use.carried
        ? Math.max(
            ...usesOf(label)
              .filter((each) => !each.carried && each.round < use.round)
              .map((each) => each.round),
            0,
          ) || use.round
        : use.round
    const used = [...new Set([...shown, ...current.filter((use) => !free(use)).map(pickedIn)])].sort((left, right) => left - right)
    const rolledOpen = [...rolledIn, ...(current.length && current.every(free) ? [battle.round] : [])]
    const name = [
      nameOf(label),
      used.length ? `used in round${used.length > 1 ? 's' : ''} ${used.join(', ')}` : '',
      rolledOpen.length ? `rolled in round${rolledOpen.length > 1 ? 's' : ''} ${rolledOpen.join(', ')}, so still open` : '',
      blocked === 'spent' ? 'already used this battle, with no extra use left' : '',
      blocked === 'active' ? 'already active' : '',
      blocked === 'at-once' ? 'too many picked at once' : '',
      blocked === 'always-active' ? 'always active' : '',
      blocked === 'locked' ? heldFor : '',
      over ? 'recorded over the limit' : '',
    ]
      .filter(Boolean)
      .join(', ')
    // A held option that stands can't change: it reads as the active chips of a pick that builds up do, with nothing to
    // press. One held but not lit, as a Contract a later one synced over the limit replaced (`valid`), stays a disabled chip.
    if (blocked === 'locked' && (pressed || active.has(label)))
      return (
        <span
          key={label}
          aria-label={name}
          className={cn(
            pressedClass,
            'inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary/15 text-primary',
            over && 'border-destructive/50 text-destructive',
          )}
        >
          {short.get(label)}
          {mark ? <span className="text-[0.6875rem] opacity-75">{mark}</span> : null}
        </span>
      )
    return (
      <Button
        key={label}
        variant="outline"
        size="sm"
        aria-pressed={pressed || active.has(label)}
        aria-label={name}
        disabled={inert || Boolean(blocked)}
        // A blocked option keeps its look, so a spent one reads struck and an active one lit; one left over in a full
        // moment dims, as any disabled button does.
        className={cn(
          pressedClass,
          'gap-1.5',
          blocked && blocked !== 'at-once' && 'disabled:opacity-100',
          blocked === 'spent' && 'border-dashed bg-transparent text-faint',
          over && 'border-destructive/50 text-destructive aria-pressed:border-destructive/50 aria-pressed:text-destructive',
        )}
        onClick={() => send(label)}
      >
        <span className={cn(!pressed && !active.has(label) && !blocked && 'text-bone', blocked === 'spent' && 'line-through')}>
          {short.get(label)}
        </span>
        {mark ? <span className="text-[0.6875rem] opacity-75">{mark}</span> : null}
      </Button>
    )
  }

  // Every option kept active by another rule, as Paragons of Terror keeps every Dread ability, or by this one from the
  // start: nothing to press. A rule whose picks made every option active keeps its row, so the latest can be taken back.
  const starts = new Set(savedBattleChoice(choice, selection?.starts ?? []))
  if (!selection || limit.allActive || labels.every((label) => starts.has(label)))
    return (
      <fieldset aria-label={groupLabel} className={cn('m-0 border-0 p-0 flex min-w-0 flex-wrap gap-1.5', className)}>
        {labels.map((label) => (
          <span
            key={label}
            aria-label={`${nameOf(label)}, always active${limit.allActive ? `, from ${limit.allActive}` : ''}`}
            className={cn(pressedClass, 'inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary/15 text-primary')}
          >
            {short.get(label)}
          </span>
        ))}
      </fieldset>
    )

  const switcher = selection.roll ? (
    <fieldset
      className="m-0 inline-flex min-w-0 self-start overflow-hidden rounded-md border border-edge p-0"
      title={picked ? 'Take back this pick to change it' : undefined}
    >
      <legend className="sr-only">
        How {rule} is picked this time{picked ? ', as this pick was; take it back to change it' : ''}
      </legend>
      {[false, true].map((value) => (
        <button
          key={String(value)}
          type="button"
          aria-pressed={how === value}
          disabled={inert || picked !== null}
          className="min-h-8 px-2.5 text-xs text-dim aria-pressed:bg-primary/15 aria-pressed:text-primary"
          onClick={() => setRolledAt(value ? moment : null)}
        >
          {value ? `Rolled ${selection.roll!.count}` : `Choose ${selection.choose}`}
        </button>
      ))}
    </fieldset>
  ) : null

  const extra = once
    ? standing.extraUses
        .filter(({ left }) => left > 0)
        .map(
          ({ source, options, left }) =>
            `${left} extra use${left > 1 ? 's' : ''}${options ? ` of ${and(options.map((option) => short.get(savedBattleChoice(choice, [option])[0]!) ?? option))}` : ''} left, from ${source}`,
        )
    : []
  // A rule that picks only in some rounds, as Harbingers of Dread, says when the next opens; its options stay pressable,
  // as a pick recorded late is never refused.
  const next = nextPickRound(selection, battle.round)
  // This moment holds as many picks as it can: one line says so, in place of a reason on every option left over.
  const full = labels.some((label) => !thisRound(label) && press(label).blocked === 'at-once')
  const count = how && selection.roll ? selection.roll.count : selection.choose
  const kind = selection.roll ? (how ? 'rolled ' : 'chosen ') : ''
  const overs = labels.filter(overLimit).map((label) => short.get(label) ?? label)
  const overNote = overs.length ? [`${and(overs)} went over the limit when the picks synced.`] : []
  const notes = [
    ...(full ? [count === 1 ? `The ${kind}option is picked.` : `${count === 2 ? 'Both' : `All ${count}`} ${kind}options are picked.`] : []),
    ...overNote,
    ...(next === null ? [] : [next ? `Next pick in round ${next}` : 'No more picks open this battle']),
    ...extra,
  ]

  // A Contract not yet completed can be marked so in any round, the one it was picked in too.
  const completion = selection.lasts === 'until-completed' && !disabled ? armyChoiceCompletion(army.choiceUses, rule) : null
  const completed = (place: string) =>
    completion ? (
      <Button
        variant="ghost"
        size="sm"
        className={cn('h-8 px-2 text-xs text-parchment', place)}
        disabled={pending}
        onClick={() => onSend(completion)}
      >
        Completed
      </Button>
    ) : null
  // Correct is the player's own: the opponent and spectators read the row only.
  const correct = (place: string) =>
    disabled || !armyPickCorrectable(army, choice, battle, clock) ? null : (
      <CorrectArmyPick army={army} choice={choice} battle={battle} clock={clock} onSend={onSend} className={place} disabled={pending} />
    )
  const lines = (texts: readonly string[]) =>
    texts.map((text) => (
      <p key={text} className="text-xs text-dim">
        {text}
      </p>
    ))

  // A pick that holds for the battle, or until it is completed, reads as one line once made, with each open use: one a
  // device synced over the limit shows beside the pick it couldn't take the place of.
  if (standing.locked) {
    const held = labels.filter((label) => active.has(label) || usesOf(label).some((use) => use.completed === undefined))
    return (
      <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
          <fieldset aria-label={groupLabel} className="m-0 border-0 p-0 flex min-w-0 flex-wrap gap-1.5">
            {held.map((label) => chip(label, false))}
          </fieldset>
          <span className="text-xs text-dim">{selection.lasts === 'until-completed' ? 'Until completed' : 'All battle'}</span>
          {completed('ml-auto')}
          {correct(completion ? '' : 'ml-auto')}
        </div>
        {lines(overNote)}
      </div>
    )
  }

  const done = completed('ml-auto shrink-0')
  const fix = correct(done ? 'shrink-0' : 'ml-auto shrink-0')
  const foot =
    notes.length || done || fix ? (
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-col gap-1">{lines(notes)}</div>
        {done}
        {fix}
      </div>
    ) : null

  // Picks that build up, as Harbingers of Dread: what stays on above what is left to add this round.
  if (selection.stacks) {
    const on = labels.filter((label) => active.has(label))
    const left = labels.filter((label) => !active.has(label))
    return (
      <div className={cn('flex min-w-0 flex-col gap-2.5', className)}>
        {on.length ? (
          <div className="flex flex-col gap-1.5">
            <p className="text-xs text-dim">{selection.lasts === 'battle' ? 'Active all battle' : 'Active'}</p>
            <fieldset aria-label={`${groupLabel}, active`} className="m-0 border-0 p-0 flex min-w-0 flex-wrap gap-1.5">
              {on.map((label) =>
                thisRound(label) ? (
                  chip(label, false)
                ) : (
                  <span
                    key={label}
                    aria-label={`${nameOf(label)}, active${usesOf(label)[0] ? `, from round ${usesOf(label)[0]!.round}` : ''}${overLimit(label) ? ', recorded over the limit' : ''}`}
                    className={cn(
                      pressedClass,
                      'inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary/15 text-primary',
                      overLimit(label) && 'border-destructive/50 text-destructive',
                    )}
                  >
                    {short.get(label)}
                    {usesOf(label)[0] ? <span className="text-[0.6875rem] opacity-75">R{usesOf(label)[0]!.round}</span> : null}
                  </span>
                ),
              )}
            </fieldset>
          </div>
        ) : null}
        {left.length ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-dim">Add this round</p>
              {switcher ? <div className="ml-auto">{switcher}</div> : null}
            </div>
            <fieldset aria-label={groupLabel} className="m-0 border-0 p-0 flex min-w-0 flex-wrap gap-1.5">
              {left.map((label) => chip(label, true))}
            </fieldset>
          </div>
        ) : null}
        {foot}
      </div>
    )
  }

  return (
    <div className={cn('flex min-w-0 flex-col gap-2.5', className)}>
      {switcher}
      <fieldset aria-label={groupLabel} className="m-0 border-0 p-0 flex min-w-0 flex-wrap gap-1.5">
        {labels.map((label) => chip(label, once))}
      </fieldset>
      {foot}
    </div>
  )
}
