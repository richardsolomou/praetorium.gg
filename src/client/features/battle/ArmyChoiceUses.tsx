import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { type BattleChoice, battleChipLabels, savedBattleChoice } from '../../../core/battleChoices'
import {
  armyWideChoices,
  type ChoiceUseChange,
  choiceUsesAcross,
  choiceUsesOf,
  choiceUseUnits,
  pressedChoiceChange,
} from '../../../core/armyChoiceUses'
import type { ArmyChoiceUse } from '../../../core/battle'
import type { ChoiceBattle } from '../../../core/armyChoicePress'
import { combatTextKey } from '../../../core/combatRuleCompiler'
import { storedBattleToken } from '../../../contracts/battles'
import { DropdownMenuItem } from '../../components/Menu'
import { Problem } from '../../components/Problem'
import { pressedClass } from '../../components/pressedClass'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'
import { combatantDatasheetsQuery, setupPriceQuery } from '../../queries'
import { normalisePicks } from '../rosters/rosterPicks'
import type { Army } from '../../sides'
import type { SendCommand } from './useCommand'
import { fallenPicks } from './ArmyLoadout'
import { type ChoiceUnits, choiceUnitsOf, shownChoiceLines, unitName } from './choiceUnits'
import { PANEL_BAND, PANEL_INSET } from './panelBand'
import { type ArmyPickFields, ArmyPickRow, type PickStep } from './ArmyPickRow'

/**
 * The army-wide picks whose option the army uses round by round, as Combat Doctrines, read across every unit it fielded:
 * not every unit holds its army's rules, as a Rhino has no Tyrannical Motivation. `token` is the battle whose frozen copy
 * of the army is read. `failed` is a load that went wrong, never a retired rules version, whose datasheets are gone for good.
 * `units` gives each rule's lines the units hold on their own, read from each battle unit's priced pick, as its datasheet is.
 */
export function useArmyWideChoices(
  army: Army,
  token: string,
): { choices: BattleChoice[]; units: ReadonlyMap<string, ChoiceUnits>; failed: boolean } {
  const built = army.roster?.built
  const picks = built?.picks ?? []
  const stored = storedBattleToken(token)
  const read = {
    catalogueId: built?.catalogueId ?? '',
    detachmentIds: built?.detachmentIds ?? [],
    picks,
    fielded: true,
    fieldedAt: army.roster?.fieldedAt,
    ...(stored && army.rosterSeq ? { battle: { token: stored, playerId: army.playerId, rosterSeq: army.rosterSeq } } : {}),
  }
  const { data, error } = useQuery({
    ...combatantDatasheetsQuery({ ...read, pickIndices: picks.map((_, index) => index), inactivePicks: [] }),
    enabled: picks.length > 0,
  })
  const choices = useMemo(() => armyWideChoices(data ?? []), [data])
  // Priced as the datasheet prices it, so each battle unit reads the pick it was frozen from; only an army with a row
  // needs it, so an army without one leaves the price to its loadouts.
  const { data: priced, error: pricedError } = useQuery({
    ...setupPriceQuery(
      { ...(built ?? UNBUILT), detachmentIds: built?.detachmentIds ?? [], fielded: { at: army.roster?.fieldedAt } },
      normalisePicks(picks),
    ),
    enabled: choices.length > 0,
  })
  // A destroyed leader no longer lends the unit it led its rules, so the units left are read again without the fallen, as
  // their datasheets read them; the rows still come from every unit, so a rule only the fallen held keeps its uses shown.
  const fallen = fallenPicks(army.units, priced?.units ?? [])
  const left = picks.flatMap((_, index) => (fallen.includes(index) ? [] : [index]))
  const { data: standing, error: standingError } = useQuery({
    ...combatantDatasheetsQuery({ ...read, pickIndices: left, inactivePicks: fallen }),
    enabled: fallen.length > 0 && left.length > 0,
  })
  const units = useMemo(() => {
    const placed = priced?.units ?? []
    const gone = fallenPicks(army.units, placed)
    // Until the units left are read again, and for a fallen unit, whose line goes anyway, the full read stands.
    const combatants = (data ?? []).map((combatant, index) =>
      gone.length && standing && !gone.includes(index) ? (standing[index - gone.filter((at) => at < index).length] ?? null) : combatant,
    )
    return choiceUnitsOf(choices, army.units, placed, combatants)
  }, [choices, army.units, priced, data, standing])
  // Without the pricing or the units left, the lines would vanish or keep a fallen leader's options, so either says so too.
  // A read fails the row only while it holds nothing: a refetch that fails, as when the CP list mounts the reads again,
  // keeps what it last read, and the chips still work from it.
  const failure =
    unread(data, error) ?? unread(priced, pricedError) ?? (fallen.length && left.length ? unread(standing, standingError) : null)
  return { choices, units, failed: Boolean(failure) && !(failure instanceof RetiredRulesVersion) }
}

const unread = (data: unknown, error: Error | null) => (data === undefined ? error : null)

const UNBUILT = { catalogueId: '', disposition: null, limit: 0 }

const NO_OPTIONS: readonly string[] = []

const LOAD_FAILED = 'The army-wide picks could not be loaded. Try again shortly.'

/** How a screen reader hears an option: its name and the rounds the army or unit used it in, as the chip shows them. */
const optionLabel = (name: string, rounds: readonly number[]) =>
  rounds.length ? `${name}, used in round${rounds.length > 1 ? 's' : ''} ${rounds.join(', ')}` : name

/** Records a change to a rule's uses for the army, or with `unitKey` for one unit this round. */
const recorder =
  (army: Army, send: SendCommand) => (rule: string, change: ChoiceUseChange | ArmyPickFields, unitKey?: string, step?: PickStep) =>
    send({ kind: 'use-army-choice', rule, ...change, ...(unitKey === undefined ? {} : { unitKey }), playerId: army.playerId }, step)

/**
 * One rule's options, each marked with the rounds it was used in; those used this round read pressed. Pressing another
 * uses it beside them, replacing the oldest past the rule's limit, as one a round for Combat Doctrines, and pressing a
 * used one takes it back.
 */
export function ArmyChoiceUseChips({
  choice,
  uses,
  round,
  disabled,
  onPick,
  groupLabel,
  className,
  always = NO_OPTIONS,
  pickable = true,
}: {
  choice: BattleChoice
  /** The rule's uses for the army, or for one unit. */
  uses: readonly ArmyChoiceUse[]
  round: number
  disabled: boolean
  /** The change pressing `label` makes against every use this round shown, and the option pressed. */
  onPick: (change: ChoiceUseChange, label: string) => void
  /** What the group of options is for, as "Combat Doctrines for the army". */
  groupLabel: string
  className?: string
  /** The options another rule keeps active for the unit, shown fixed and never recorded. */
  always?: readonly string[]
  /** Whether the unit picks the other options itself; one that only keeps some active shows those alone. */
  pickable?: boolean
}) {
  const short = battleChipLabels(choice.rule.name, choice.options)
  const fixed = (label: string) => always.some((kept) => combatTextKey(kept) === combatTextKey(label))
  const used = uses.flatMap((use) => (use.round === round ? [use.option] : []))
  return (
    <fieldset aria-label={groupLabel} className={cn('m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0', className)}>
      {choice.options.map(({ label, name }) => {
        if (fixed(label))
          return (
            <span
              key={label}
              aria-label={`${name ?? label}, always active`}
              className={cn(pressedClass, 'inline-flex items-center gap-1.5 rounded-md border hover:text-dim')}
            >
              <span className="text-bone">{short.get(label)}</span>
              <span className="text-[0.6875rem] opacity-75">Always</span>
            </span>
          )
        if (!pickable) return null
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
            onClick={() => onPick(pressedChoiceChange(choice, used, label), label)}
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
  /** The battle's moment and seats, which the army's picks are read against. */
  battle: ChoiceBattle
  /** Whether this device records the army's uses: it plays the army and the battle runs. */
  actionable: boolean
  pending: boolean
  send: SendCommand
  /** Names the army over its rules, where a side fields two. */
  named?: boolean
}

/** The side panel's rows: each army-wide pick the army uses round by round, the rounds each option was used, and any unit's own. */
export function ArmyChoiceUses({ army, token, battle, actionable, pending, send, named = false }: RowProps) {
  const { round } = battle
  const { choices, units, failed } = useArmyWideChoices(army, token)
  const record = recorder(army, send)
  // Lines for a unit with no use yet live only on this screen; once a use is recorded, the battle keeps the line.
  const [added, setAdded] = useState<Readonly<Record<string, readonly string[]>>>({})
  if (failed)
    return (
      <Problem className="text-xs">
        {named ? `${army.playerName}: ` : ''}
        {LOAD_FAILED}
      </Problem>
    )
  if (!choices.length) return null
  return (
    <div data-army-choice-uses className="min-w-0 space-y-3">
      {choices.map((choice) => {
        const rule = choice.rule.name
        const own = units.get(rule) ?? { lines: [], selecting: [] }
        const logged = choiceUseUnits(army.choiceUses, rule)
        const { lines, addable } = shownChoiceLines(own.lines, logged, added[rule] ?? [], army.units)
        const setLines = (keys: readonly string[]) => setAdded((current) => ({ ...current, [rule]: keys }))
        const addLine = (label: string) => (
          <DropdownMenu key={label}>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-parchment" disabled={!addable.length} />}
            >
              <Plus className="size-3.5" aria-hidden /> {label}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              {addable.map((unit) => (
                <DropdownMenuItem key={unit.key} onClick={() => setLines([...(added[rule] ?? []), unit.key])}>
                  {unitName(unit)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )
        return (
          <div key={rule} className="space-y-2">
            <h3 className={PANEL_BAND}>
              {rule}
              {named ? <span className="text-xs font-normal text-dim">{army.playerName}</span> : null}
              <span className="text-xs font-normal text-dim">Round {round}</span>
            </h3>
            <div className={cn('space-y-2', PANEL_INSET)}>
              <div className="space-y-1">
                {lines.length ? <p className="eyebrow text-dim">Army</p> : null}
                <ArmyPickRow
                  army={army}
                  choice={choice}
                  battle={battle}
                  disabled={!actionable || pending}
                  groupLabel={`${rule} for ${named ? `${army.playerName}'s army` : 'the army'}`}
                  onSend={(fields, step) => record(rule, fields, undefined, step)}
                  unlimited={
                    <ArmyChoiceUseChips
                      choice={choice}
                      uses={choiceUsesOf(army.choiceUses, rule)}
                      round={round}
                      disabled={!actionable || pending}
                      groupLabel={`${rule} for ${named ? `${army.playerName}'s army` : 'the army'}`}
                      onPick={(change) => record(rule, change)}
                    />
                  }
                />
              </div>
              {lines.map((line) => (
                <div key={line.key} className="space-y-1">
                  {/* The sources wrap under the name on a narrow side, so "Intercessor Squad + Captain" never loses its leader. */}
                  <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-bone">
                    <span className="min-w-0 truncate">{line.name}</span>
                    {line.sources.length ? <span className="min-w-0 truncate text-dim">{line.sources.join(', ')}</span> : null}
                    {actionable && line.removable ? (
                      <button
                        type="button"
                        aria-label={`Remove ${line.name}'s ${rule}`}
                        className="ml-auto text-faint hover:text-bone"
                        onClick={() => setLines((added[rule] ?? []).filter((key) => key !== line.key))}
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    ) : null}
                  </p>
                  <ArmyChoiceUseChips
                    choice={choice}
                    uses={choiceUsesAcross(army.choiceUses, rule, line.keys)}
                    round={round}
                    disabled={!actionable || pending}
                    groupLabel={`${rule} for ${line.name}`}
                    always={line.always}
                    pickable={line.picks}
                    // A datasheet press names its source and the fold matches it exactly, so the line shows every source's
                    // use this round but a press changes one: the pressed option's, else the newest, under the unit and
                    // source it was recorded with, against that source's uses alone.
                    onPick={(_, label) => {
                      const now = choiceUsesAcross(army.choiceUses, rule, line.keys).filter((use) => use.round === round)
                      const under = now.find((use) => savedBattleChoice(choice, [use.option])[0] === label) ?? now.at(-1)
                      const sourced = now.flatMap((use) => (use.source === under?.source ? [use.option] : []))
                      const change = pressedChoiceChange(choice, sourced, label)
                      record(rule, under?.source === undefined ? change : { ...change, source: under.source }, under?.unitKey ?? line.key)
                    }}
                  />
                </div>
              ))}
              {/* An ability that selects a unit to pick for, as Master Tactician, adds its line as For a unit does. */}
              {actionable ? <div className="flex flex-wrap gap-x-1">{[...own.selecting, 'For a unit'].map(addLine)}</div> : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** An ability alert's own rule's options, where it is one of the army's army-wide picks, to record this round's use there. */
export function ReminderChoiceUses({ army, token, battle, rule, actionable, pending, send }: Omit<RowProps, 'named'> & { rule: string }) {
  // A failed load says so on the side panel's row, not under every rule an alert lists, which may hold no such pick.
  const choice = useArmyWideChoices(army, token).choices.find((candidate) => candidate.rule.name === rule)
  const record = recorder(army, send)
  if (!choice) return null
  return (
    <ArmyPickRow
      army={army}
      choice={choice}
      battle={battle}
      disabled={!actionable || pending}
      groupLabel={`${rule} for the army`}
      className="mt-3"
      onSend={(fields, step) => record(rule, fields, undefined, step)}
      unlimited={
        <ArmyChoiceUseChips
          choice={choice}
          uses={choiceUsesOf(army.choiceUses, rule)}
          round={battle.round}
          disabled={!actionable || pending}
          groupLabel={`${rule} for the army`}
          className="mt-3"
          onPick={(change) => record(rule, change)}
        />
      }
    />
  )
}
