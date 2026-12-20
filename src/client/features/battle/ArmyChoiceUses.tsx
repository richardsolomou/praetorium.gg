import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { type BattleChoice, battleChipLabels, battleChoices } from '../../../core/battleChoices'
import { choiceUsesOf, choiceUseUnits, recordsArmyUses } from '../../../core/armyChoiceUses'
import type { ArmyChoiceUse, UnitState } from '../../../core/battle'
import { uniqueBy } from '../../../core/collections'
import { storedBattleToken } from '../../../contracts/battles'
import { DropdownMenuItem } from '../../components/Menu'
import { pressedClass } from '../../components/pressedClass'
import { combatantDatasheetsQuery } from '../../queries'
import type { Army } from '../../sides'
import type { SendCommand } from './useCommand'

/**
 * The army-wide picks whose option the army uses round by round, as Combat Doctrines, read across every unit it fielded:
 * not every unit holds its army's rules, as a Rhino has no Tyrannical Motivation. `token` is the battle whose frozen copy
 * of the army is read.
 */
export function useArmyWideChoices(army: Army, token: string): BattleChoice[] {
  const built = army.roster?.built
  const picks = built?.picks ?? []
  const stored = storedBattleToken(token)
  const { data } = useQuery({
    ...combatantDatasheetsQuery({
      catalogueId: built?.catalogueId ?? '',
      detachmentIds: built?.detachmentIds ?? [],
      picks,
      pickIndices: picks.map((_, index) => index),
      inactivePicks: [],
      fielded: true,
      fieldedAt: army.roster?.fieldedAt,
      ...(stored && army.rosterSeq ? { battle: { token: stored, playerId: army.playerId, rosterSeq: army.rosterSeq } } : {}),
    }),
    enabled: picks.length > 0,
  })
  return useMemo(
    () =>
      uniqueBy(
        (data ?? []).flatMap((combatant) => (combatant ? battleChoices(combatant.rules).filter(recordsArmyUses) : [])),
        (choice) => choice.rule.name,
      ),
    [data],
  )
}

/** Records one use of a rule's option this round for the army, or with `unitKey` for one unit; null takes it back. */
const recorder = (army: Army, send: SendCommand) => (rule: string, option: string | null, unitKey?: string) =>
  send({ kind: 'use-army-choice', rule, option, ...(unitKey === undefined ? {} : { unitKey }), playerId: army.playerId })

/**
 * One rule's options, each marked with the rounds it was used in; the one used this round reads pressed. Pressing another
 * replaces this round's use and pressing it again takes it back, as the rule allows one a round.
 */
export function ArmyChoiceUseChips({
  choice,
  uses,
  round,
  disabled,
  onPick,
  className,
}: {
  choice: BattleChoice
  /** The rule's uses for the army, or for one unit. */
  uses: readonly ArmyChoiceUse[]
  round: number
  disabled: boolean
  onPick: (option: string | null) => void
  className?: string
}) {
  const short = battleChipLabels(choice.rule.name, choice.options)
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)}>
      {choice.options.map(({ label, name }) => {
        const rounds = uses.filter((use) => use.option === label).map((use) => use.round)
        const now = rounds.includes(round)
        return (
          <Button
            key={label}
            variant="outline"
            size="sm"
            aria-pressed={now}
            aria-label={name ?? label}
            disabled={disabled}
            className={cn(pressedClass, 'gap-1.5')}
            onClick={() => onPick(now ? null : label)}
          >
            <span className={now ? undefined : 'text-bone'}>{short.get(label)}</span>
            {rounds.length ? <span className="text-[0.6875rem] opacity-75">{rounds.map((at) => `R${at}`).join(' ')}</span> : null}
          </Button>
        )
      })}
    </div>
  )
}

type RowProps = {
  army: Army
  token: string
  round: number
  /** Whether this device records the army's uses: it plays the army and the battle runs. */
  actionable: boolean
  pending: boolean
  send: SendCommand
  /** Names the army over its rules, where a side fields two. */
  named?: boolean
}

/** The side panel's rows: each army-wide pick the army uses round by round, the rounds each option was used, and any unit's own. */
export function ArmyChoiceUses({ army, token, round, actionable, pending, send, named = false }: RowProps) {
  const choices = useArmyWideChoices(army, token)
  const record = recorder(army, send)
  // Lines for a unit with no use yet live only on this screen; once a use is recorded, the battle keeps the line.
  const [added, setAdded] = useState<Readonly<Record<string, readonly string[]>>>({})
  if (!choices.length) return null
  const standing = army.units.filter((unit) => !unit.destroyed)
  return (
    <div data-army-choice-uses className="min-w-0 space-y-3">
      {choices.map((choice) => {
        const rule = choice.rule.name
        const logged = choiceUseUnits(army.choiceUses, rule)
        const lines = uniqueBy([...logged, ...(added[rule] ?? [])], (key) => key).flatMap((key) => {
          const unit = army.units.find((candidate) => candidate.key === key)
          return unit ? [{ unit, removable: !logged.includes(key) }] : []
        })
        const addable = standing.filter((unit) => !lines.some((line) => line.unit.key === unit.key))
        const setLines = (keys: readonly string[]) => setAdded((current) => ({ ...current, [rule]: keys }))
        return (
          <div key={rule} className="space-y-2">
            <h3 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-bone">
              {rule}
              {named ? <span className="text-xs font-normal text-dim">{army.playerName}</span> : null}
              <span className="text-xs font-normal text-dim">Round {round}</span>
            </h3>
            <div className="space-y-1">
              {lines.length ? <p className="eyebrow text-dim">Army</p> : null}
              <ArmyChoiceUseChips
                choice={choice}
                uses={choiceUsesOf(army.choiceUses, rule)}
                round={round}
                disabled={!actionable || pending}
                onPick={(option) => record(rule, option)}
              />
            </div>
            {lines.map(({ unit, removable }) => (
              <div key={unit.key} className="space-y-1">
                <p className="flex items-center gap-1.5 text-xs text-bone">
                  <span className="min-w-0 truncate">{unitName(unit)}</span>
                  {actionable && removable ? (
                    <button
                      type="button"
                      aria-label={`Remove ${unitName(unit)}'s ${rule}`}
                      className="ml-auto text-faint hover:text-bone"
                      onClick={() => setLines((added[rule] ?? []).filter((key) => key !== unit.key))}
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  ) : null}
                </p>
                <ArmyChoiceUseChips
                  choice={choice}
                  uses={choiceUsesOf(army.choiceUses, rule, unit.key)}
                  round={round}
                  disabled={!actionable || pending}
                  onPick={(option) => record(rule, option, unit.key)}
                />
              </div>
            ))}
            {actionable ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-parchment" disabled={!addable.length} />}
                >
                  <Plus className="size-3.5" aria-hidden /> For a unit
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-60">
                  {addable.map((unit) => (
                    <DropdownMenuItem key={unit.key} onClick={() => setLines([...(added[rule] ?? []), unit.key])}>
                      {unitName(unit)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

const unitName = (unit: Pick<UnitState, 'name' | 'nickname'>) => (unit.nickname ? `${unit.nickname} (${unit.name})` : unit.name)

/** An ability alert's own rule's options, where it is one of the army's army-wide picks, to record this round's use there. */
export function ReminderChoiceUses({ army, token, round, rule, actionable, pending, send }: Omit<RowProps, 'named'> & { rule: string }) {
  const choice = useArmyWideChoices(army, token).find((candidate) => candidate.rule.name === rule)
  const record = recorder(army, send)
  if (!choice) return null
  return (
    <ArmyChoiceUseChips
      choice={choice}
      uses={choiceUsesOf(army.choiceUses, rule)}
      round={round}
      disabled={!actionable || pending}
      className="mt-3"
      onPick={(option) => record(rule, option)}
    />
  )
}
