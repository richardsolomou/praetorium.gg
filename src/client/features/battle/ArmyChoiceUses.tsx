import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { type BattleChoice, type BattleChoicePick, battleChipLabels, battleChoices } from '../../../core/battleChoices'
import type { CombatRule } from '../../../core/combatRules'
import { choiceUsesOf, choiceUseUnits, recordsArmyUses } from '../../../core/armyChoiceUses'
import type { ArmyChoiceUse, UnitState } from '../../../core/battle'
import { uniqueBy } from '../../../core/collections'
import { storedBattleToken } from '../../../contracts/battles'
import { DropdownMenuItem } from '../../components/Menu'
import { Problem } from '../../components/Problem'
import { pressedClass } from '../../components/pressedClass'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'
import { combatantDatasheetsQuery, setupPriceQuery } from '../../queries'
import { attachedUnitList } from '../../../core/attachedUnits'
import { combatTextKey } from '../../../core/combatRuleCompiler'
import { normalisePicks } from '../rosters/rosterPicks'
import type { Army } from '../../sides'
import type { SendCommand } from './useCommand'

/**
 * A line the army's units get for a rule on their own, as their datasheets' facts give it: an attached unit's is one line,
 * for the member that picks. `picks` where a member picks an option for itself, as a Captain's Strategic Acumen; `always`
 * the options another of its rules keeps active, as Adept of the Codex keeps Tactical Doctrine, which it never picks.
 */
export type ChoiceUnitLine = { key: string; name: string; sources: string[]; picks: boolean; always: string[] }

/** Per rule: the units' own lines, and the abilities that select one friendly unit to pick for, as Master Tactician. */
type ChoiceUnits = { lines: ChoiceUnitLine[]; selecting: string[] }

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
  const { data, error } = useQuery({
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
  // Priced as the datasheet prices it, so each battle unit reads the pick it was frozen from.
  const { data: priced } = useQuery({
    ...setupPriceQuery(
      { ...(built ?? UNBUILT), detachmentIds: built?.detachmentIds ?? [], fielded: { at: army.roster?.fieldedAt } },
      normalisePicks(picks),
    ),
    enabled: picks.length > 0,
  })
  const choices = useMemo(
    () =>
      uniqueBy(
        (data ?? []).flatMap((combatant) => (combatant ? battleChoices(combatant.rules).filter(recordsArmyUses) : [])),
        (choice) => choice.rule.name,
      ),
    [data],
  )
  const units = useMemo(() => choiceUnitsOf(choices, army.units, priced?.units ?? [], data ?? []), [choices, army.units, priced, data])
  return { choices, units, failed: Boolean(error) && !(error instanceof RetiredRulesVersion) }
}

const UNBUILT = { catalogueId: '', disposition: null, limit: 0 }

/** What a unit's lines read of its combatant: its rules, and the picks of their options its abilities give. */
type Combatant = { rules: CombatRule[]; battleChoicePicks?: readonly BattleChoicePick[] }

/**
 * Each rule's lines its units hold on their own, and the abilities that select a unit to pick for. A battle unit reads the
 * combatant of the pick priced at its place, as `standingLoadoutPicks` matches them, and none where they differ.
 */
export function choiceUnitsOf(
  choices: readonly BattleChoice[],
  units: readonly UnitState[],
  priced: readonly { key: number; entryId: string }[],
  combatants: readonly (Combatant | null)[],
): Map<string, ChoiceUnits> {
  const combatantOf = (key: string) => {
    const at = units.findIndex((unit) => unit.key === key)
    const pick = priced[at]
    return pick && pick.entryId === units[at]!.entryId ? combatants[pick.key] : undefined
  }
  const same = (left: string, right: string) => combatTextKey(left) === combatTextKey(right)
  return new Map(
    choices.map((choice) => {
      const rule = choice.rule.name
      const lines = attachedUnitList(units).flatMap(({ host, joined }) => {
        const members = [host, ...joined]
        if (members.every((member) => member.destroyed)) return []
        const read = members.map((member) => {
          const combatant = combatantOf(member.key)
          const own = (combatant?.battleChoicePicks ?? []).filter((pick) => pick.to === 'unit' && same(pick.rule, rule))
          const together = combatant ? battleChoices(combatant.rules).find((each) => each.rule.name === rule)?.together : undefined
          return { member, own, together }
        })
        const picker = read.find(({ own }) => own.length)
        const always = uniqueBy(
          read.flatMap(({ together }) => together?.labels ?? []),
          (label) => label,
        )
        if (!picker && !always.length) return []
        const sources = uniqueBy(
          read.flatMap(({ own, together }) => [...own.map((pick) => pick.source), ...(together ? [together.source] : [])]),
          (source) => source,
        )
        return [
          {
            key: (picker ?? read[0]!).member.key,
            name: members.map(unitName).join(' + '),
            sources,
            picks: Boolean(picker),
            always,
          },
        ]
      })
      const selecting = uniqueBy(
        combatants.flatMap((combatant) =>
          (combatant?.battleChoicePicks ?? []).flatMap((pick) =>
            pick.to === 'selected-friendly' && same(pick.rule, rule) ? [pick.source] : [],
          ),
        ),
        (source) => source,
      )
      return [rule, { lines, selecting }]
    }),
  )
}

const NO_OPTIONS: readonly string[] = []

const LOAD_FAILED = 'The army-wide picks could not be loaded. Try again shortly.'

/** How a screen reader hears an option: its name and the rounds the army or unit used it in, as the chip shows them. */
const optionLabel = (name: string, rounds: readonly number[]) =>
  rounds.length ? `${name}, used in round${rounds.length > 1 ? 's' : ''} ${rounds.join(', ')}` : name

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
  onPick: (option: string | null) => void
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
        const rounds = uses.filter((use) => use.option === label).map((use) => use.round)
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
            onClick={() => onPick(now ? null : label)}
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
  const standing = army.units.filter((unit) => !unit.destroyed)
  return (
    <div data-army-choice-uses className="min-w-0 space-y-3">
      {choices.map((choice) => {
        const rule = choice.rule.name
        const own = units.get(rule) ?? { lines: [], selecting: [] }
        const logged = choiceUseUnits(army.choiceUses, rule)
        // A unit's own line comes first, then those the battle or the player added, each unit once.
        const lines = uniqueBy(
          [
            ...own.lines.map((line) => ({ ...line, removable: false })),
            ...[...logged, ...(added[rule] ?? [])].flatMap((key) => {
              const unit = army.units.find((candidate) => candidate.key === key)
              return unit ? [{ key, name: unitName(unit), sources: [], picks: true, always: [], removable: !logged.includes(key) }] : []
            }),
          ],
          (line) => line.key,
        )
        const addable = standing.filter((unit) => !lines.some((line) => line.key === unit.key))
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
                groupLabel={`${rule} for ${named ? `${army.playerName}'s army` : 'the army'}`}
                onPick={(option) => record(rule, option)}
              />
            </div>
            {lines.map((line) => (
              <div key={line.key} className="space-y-1">
                <p className="flex items-center gap-1.5 text-xs text-bone">
                  <span className="min-w-0 truncate">{line.name}</span>
                  {line.sources.length ? <span className="shrink-0 text-dim">{line.sources.join(', ')}</span> : null}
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
                  uses={choiceUsesOf(army.choiceUses, rule, line.key)}
                  round={round}
                  disabled={!actionable || pending}
                  groupLabel={`${rule} for ${line.name}`}
                  always={line.always}
                  pickable={line.picks}
                  onPick={(option) => record(rule, option, line.key)}
                />
              </div>
            ))}
            {/* An ability that selects a unit to pick for, as Master Tactician, adds its line as For a unit does. */}
            {actionable ? <div className="flex flex-wrap gap-x-1">{[...own.selecting, 'For a unit'].map(addLine)}</div> : null}
          </div>
        )
      })}
    </div>
  )
}

const unitName = (unit: Pick<UnitState, 'name' | 'nickname'>) => (unit.nickname ? `${unit.nickname} (${unit.name})` : unit.name)

/** An ability alert's own rule's options, where it is one of the army's army-wide picks, to record this round's use there. */
export function ReminderChoiceUses({ army, token, round, rule, actionable, pending, send }: Omit<RowProps, 'named'> & { rule: string }) {
  // A failed load says so on the side panel's row, not under every rule an alert lists, which may hold no such pick.
  const choice = useArmyWideChoices(army, token).choices.find((candidate) => candidate.rule.name === rule)
  const record = recorder(army, send)
  if (!choice) return null
  return (
    <ArmyChoiceUseChips
      choice={choice}
      uses={choiceUsesOf(army.choiceUses, rule)}
      round={round}
      disabled={!actionable || pending}
      groupLabel={`${rule} for the army`}
      className="mt-3"
      onPick={(option) => record(rule, option)}
    />
  )
}
