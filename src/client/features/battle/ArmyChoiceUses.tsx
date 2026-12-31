import { type ChoiceRule, choiceRuleKey, combatChoiceRule, exactChoiceName, sameChoiceRule } from '../../../core/choiceRule'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { type BattleChoice, battleChipLabels, savedBattleChoice } from '../../../core/battleChoices'
import { armyWideChoices, type ChoiceUseChange, choiceUsesOf, pressedChoiceChange } from '../../../core/armyChoiceUses'
import type { ArmyChoiceUse } from '../../../core/battle'
import type { ChoiceBattle } from '../../../core/armyChoicePress'
import { Problem } from '../../components/Problem'
import { pressedClass } from '../../components/pressedClass'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'
import type { Army } from '../../sides'
import { armyCombatantsQuery } from './armyPickSources'
import type { SendCommand } from './useCommand'
import { PANEL_BAND, PANEL_INSET } from './panelBand'
import { type ArmyPickFields, ArmyPickRow, type PickStep } from './ArmyPickRow'

/**
 * Read across every unit fielded, as not every unit holds its army's rules (a Rhino has no Tyrannical
 * Motivation); `failed` is a load that went wrong, never a retired rules version, whose datasheets are
 * gone for good.
 */
export function useArmyWideChoices(army: Army, token: string): { choices: BattleChoice[]; failed: boolean } {
  const { data, error } = useQuery({ ...armyCombatantsQuery(army, token), enabled: Boolean(army.roster?.built?.picks?.length) })
  const choices = useMemo(() => armyWideChoices(data ?? []), [data])
  // A refetch that fails, as when the CP list mounts the read again, keeps what it last read, and the chips
  // still work from it.
  const failure = data === undefined ? error : null
  return { choices, failed: Boolean(failure) && !(failure instanceof RetiredRulesVersion) }
}

const LOAD_FAILED = 'The army-wide picks could not be loaded. Try again shortly.'

/** How a screen reader hears an option: its name and the rounds the army used it in, as the chip shows them. */
const optionLabel = (name: string, rounds: readonly number[]) =>
  rounds.length ? `${name}, used in round${rounds.length > 1 ? 's' : ''} ${rounds.join(', ')}` : name

const recorder = (army: Army, send: SendCommand) => (rule: ChoiceRule, change: ChoiceUseChange | ArmyPickFields, step?: PickStep) =>
  send({ kind: 'use-army-choice', ...rule, ...change, playerId: army.playerId }, step)

/**
 * An option pressed beside others replaces the oldest past the rule's limit, as one a round for Combat
 * Doctrines, and pressing a used one takes it back.
 */
export function ArmyChoiceUseChips({
  choice,
  uses,
  round,
  disabled,
  onPick,
  groupLabel,
  className,
}: {
  choice: BattleChoice
  uses: readonly ArmyChoiceUse[]
  round: number
  disabled: boolean
  onPick: (change: ChoiceUseChange) => void
  /** What the group of options is for, as "Combat Doctrines for the army". */
  groupLabel: string
  className?: string
}) {
  const short = battleChipLabels(choice.rule.name, choice.options)
  const used = uses.flatMap((use) => (use.round === round ? [use.option] : []))
  return (
    <fieldset aria-label={groupLabel} className={cn('m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0', className)}>
      {choice.options.map(({ label, name }) => {
        // A use saved under an older spelling is this option, so its chip reads pressed and a press takes it back.
        const rounds = uses.filter((use) => savedBattleChoice(choice, [use.option])[0] === label).map((use) => use.round)
        const now = rounds.includes(round)
        return (
          <Button
            key={label}
            variant="outline"
            size="sm"
            aria-pressed={now}
            aria-label={optionLabel(name ?? label, rounds)}
            disabled={disabled}
            className={cn(pressedClass, 'gap-1.5')}
            onClick={() => onPick(pressedChoiceChange(choice, used, label))}
          >
            <span className={now ? undefined : 'text-bone'}>{short.get(label)}</span>
            {rounds.length ? <span className="text-[0.6875rem] opacity-75">{rounds.map((at) => `R${at}`).join(' ')}</span> : null}
          </Button>
        )
      })}
    </fieldset>
  )
}

type RowProps = {
  army: Army
  token: string
  battle: ChoiceBattle
  /** Whether this device records the army's uses: it plays the army and the battle runs. */
  actionable: boolean
  pending: boolean
  send: SendCommand
  named?: boolean
}

export function ArmyChoiceUses({ army, token, battle, actionable, pending, send, named = false }: RowProps) {
  const { round } = battle
  const { choices, failed } = useArmyWideChoices(army, token)
  const record = recorder(army, send)
  if (failed)
    return (
      <Problem className="text-xs">
        {named ? `${army.playerName}: ` : ''}
        {LOAD_FAILED}
      </Problem>
    )
  if (!choices.length) return null
  // A unit's own pick is made on its datasheet, which shows it while it holds; the log keeps every unit's uses.
  return (
    <div data-army-choice-uses className="min-w-0 space-y-3">
      {choices.map((choice) => {
        const identity = combatChoiceRule(choice.rule)
        const rule = identity.rule
        const groupLabel = `${rule} for ${named ? `${army.playerName}'s army` : 'the army'}`
        return (
          <div key={choiceRuleKey(identity)} className="space-y-2">
            <h3 className={PANEL_BAND}>
              {rule}
              {named ? <span className="text-xs font-normal text-dim">{army.playerName}</span> : null}
              <span className="text-xs font-normal text-dim">Round {round}</span>
            </h3>
            <div className={PANEL_INSET}>
              <ArmyPickRow
                army={army}
                choice={choice}
                battle={battle}
                disabled={!actionable}
                pending={pending}
                groupLabel={groupLabel}
                onSend={(fields, step) => record(identity, fields, step)}
                unlimited={
                  <ArmyChoiceUseChips
                    choice={choice}
                    uses={choiceUsesOf(army.choiceUses, identity)}
                    round={round}
                    disabled={!actionable || pending}
                    groupLabel={groupLabel}
                    onPick={(change) => record(identity, change)}
                  />
                }
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function ReminderChoiceUses({
  army,
  token,
  battle,
  rule,
  ruleRecord,
  actionable,
  pending,
  send,
}: Omit<RowProps, 'named'> & ChoiceRule) {
  // A failed load says so on the side panel's row, not under every rule an alert lists, which may hold no such pick.
  const choice = useArmyWideChoices(army, token).choices.find((candidate) =>
    sameChoiceRule(combatChoiceRule(candidate.rule), { rule, ruleRecord }, exactChoiceName),
  )
  const record = recorder(army, send)
  if (!choice) return null
  const identity = combatChoiceRule(choice.rule)
  return (
    <ArmyPickRow
      army={army}
      choice={choice}
      battle={battle}
      disabled={!actionable}
      pending={pending}
      groupLabel={`${rule} for the army`}
      className="mt-3"
      onSend={(fields, step) => record(identity, fields, step)}
      unlimited={
        <ArmyChoiceUseChips
          choice={choice}
          uses={choiceUsesOf(army.choiceUses, identity)}
          round={battle.round}
          disabled={!actionable || pending}
          groupLabel={`${rule} for the army`}
          className="mt-3"
          onPick={(change) => record(identity, change)}
        />
      }
    />
  )
}
