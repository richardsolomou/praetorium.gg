import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  type BattleChoice,
  battleChoiceActive,
  battleChoices,
  battleChoiceSheet,
  savedBattleChoice,
  togetherLabel,
} from '../../../../core/battleChoices'
import { uniqueBy } from '../../../../core/collections'
import type { ActiveCombatRule } from '../../../../core/combatRules'
import type { RosterPick } from '../../../../core/roster'
import type { Datasheet } from '../../../../contracts/catalogue'
import { combatantDatasheetQuery, type Fielded } from '../../../queries'
import { CombatRuleSummary, type CombatRuleOwners } from '../../simulator/CombatRuleLabel'
import { HoverTooltip, TooltipCard, usePressTooltip } from '../../../components/HoverTooltip'
import { Tooltip, TooltipTrigger } from '@/components/ui/tooltip'
import { RuleSummaryText } from '../../../components/RuleSummaryText'
import { summaryBlocks } from '../../../../core/summaryMarkdown'
import { pressedClass } from '../../../components/pressedClass'
import { useStableValue } from '../../../useStableValue'
import { useBattleChoicePicks } from './battleChoicePicks'
import { unitPicksOf, withUnitPicks } from '../../../../core/battleChoicePicks'

function useCombatantDatasheet({
  enabled,
  catalogueId,
  entryId,
  detachmentIds,
  picks,
  pickIndex,
  fielded,
}: {
  enabled: boolean
  catalogueId: string
  entryId: string | undefined
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  pickIndex: number | null
  fielded: Fielded
}) {
  return useQuery({
    ...combatantDatasheetQuery(catalogueId, entryId ?? '', detachmentIds, picks, pickIndex ?? 0, [], fielded),
    enabled: enabled && Boolean(entryId) && pickIndex !== null && picks[pickIndex]?.entryId === entryId,
    // A wargear change refetches the same unit; keeping its last choices stops the rows above the wargear collapsing meanwhile.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === entryId && previousQuery?.queryKey[5] === pickIndex ? previous : undefined,
  }).data
}

/**
 * The rules whose option the player picks during the battle for the selected unit, and its datasheet as the picked
 * options leave it. An army-wide pick follows the player from unit to unit; any other, as an Order, is the unit's own.
 */
export function useBattleChoices({
  scope,
  catalogueId,
  entryId,
  detachmentIds,
  picks,
  pickIndex,
  fielded,
}: {
  /** Whose picks these are, as a list or an army in a battle; none turns the choices off. */
  scope: string | undefined
  catalogueId: string
  entryId: string | undefined
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  pickIndex: number | null
  fielded: Fielded
}) {
  const enabled = scope !== undefined
  const stored = useBattleChoicePicks(scope)
  const data = useCombatantDatasheet({ enabled, catalogueId, entryId, detachmentIds, picks, pickIndex, fielded })
  const choices = useMemo(() => (enabled && data ? battleChoices(data.rules, data.battleChoiceAllowances) : []), [enabled, data])
  const lineUp = picks.map((pick) => pick.entryId).join(',')
  const units = stored.picks.lineUp === lineUp ? stored.picks.units : {}
  const unitPick = (choice: BattleChoice) => (pickIndex === null ? undefined : unitPicksOf(units, picks, pickIndex, choice.rule.name))
  const pickOf = (choice: BattleChoice) => {
    // Only the units a player selected for a rule such as Noospheric Transference have the army's pick.
    const saved =
      choice.selected && !unitPick(choice)?.length ? undefined : choice.armyWide ? stored.picks.army[choice.rule.name] : unitPick(choice)
    return saved && savedBattleChoice(choice, saved)
  }
  const picked = useStableValue<Record<string, readonly string[]>>(
    Object.fromEntries(choices.flatMap((choice) => (pickOf(choice)?.length ? [[choice.rule.name, pickOf(choice)!]] : []))),
  )
  const active = useMemo(
    (): ActiveCombatRule[] =>
      choices.flatMap((choice) => {
        const effects = battleChoiceActive(choice, picked[choice.rule.name] ?? [])
        return effects ? [{ name: choice.rule.name, appliedAs: choice.rule.appliedAs, effects }] : []
      }),
    [choices, picked],
  )
  const weaponAbilityRules = data?.weaponAbilityRules
  const keywordRules = useCallback(
    (rules: Datasheet['keywordRules']) =>
      active.length && weaponAbilityRules ? uniqueBy([...rules, ...weaponAbilityRules], (rule) => rule.name.toLowerCase()) : rules,
    [active, weaponAbilityRules],
  )
  const sheet = useCallback(
    <T extends Datasheet | null | undefined>(shown: T): T => (shown && active.length ? (battleChoiceSheet(shown, active) as T) : shown),
    [active],
  )
  return {
    choices,
    chosen: picked,
    choose: (rule: string, options: readonly string[]) => {
      const choice = choices.find((candidate) => candidate.rule.name === rule)
      if (!choice) return
      const army = { ...stored.picks.army }
      let unitPicks = units
      const forUnit = (values: string[]) => {
        if (pickIndex !== null) unitPicks = withUnitPicks(unitPicks, picks, pickIndex, rule, values)
      }
      // Past the limit, the newest pick replaces the oldest, as a new Order replaces the last.
      const kept = options.slice(-choice.limit)
      // Picking an option selects the unit and sets the army's pick; clearing it leaves the pick to the other selected units.
      if (choice.selected) forUnit(kept.length ? [choice.selected] : [])
      if (kept.length || !choice.selected) {
        if (!choice.armyWide) forUnit(kept)
        else if (kept.length) army[rule] = kept
        else delete army[rule]
      }
      stored.save({ army, lineUp, units: unitPicks })
    },
    keywordRules,
    sheet,
  }
}

type Props = {
  choices: readonly BattleChoice[]
  chosen: Readonly<Record<string, readonly string[]>>
  onChoose: (rule: string, options: readonly string[]) => void
  rules: Datasheet['keywordRules']
  /** Whose records each rule's summary is read from, as the unit's datasheet reads them. */
  owners: CombatRuleOwners
}

/** A word as a rule's name says it, singular or plural, as "Doctrine" is in Combat Doctrines. */
const nameWord = (word: string) => word.toLowerCase().replace(/s$/, '')

/**
 * What each option's chip reads: what it does where its label only numbers it, and otherwise its label less the closing
 * words every option shares where the rule's name already says them, as each Doctrina Imperative's "Imperative" or each
 * At All Costs option's "At All Costs"; shared words the name doesn't say, as "re-roll", are the option's to keep.
 */
function chipLabels(rule: string, options: BattleChoice['options']) {
  const named = new Set(rule.split(' ').map(nameWord))
  const words = options.map(({ label }) => label.split(' '))
  let shared = 0
  while (
    options.length > 1 &&
    words.every((each) => each.length > shared + 1 && each.at(-1 - shared) === words[0]!.at(-1 - shared)) &&
    named.has(nameWord(words[0]!.at(-1 - shared)!))
  )
    shared++
  return new Map(options.map(({ label, name }, at) => [label, name ?? words[at]!.slice(0, words[at]!.length - shared).join(' ')]))
}

/** The attacks a named option holds for, where its chip leaves out that they are only melee or only ranged ones. */
function attacksNote(effects: BattleChoice['options'][number]['effects']) {
  const phases = new Set(effects.flatMap((effect) => effect.phases))
  return phases.size === 1 ? `${phases.has('melee') ? 'Melee' : 'Ranged'} attacks only` : undefined
}

function RuleName({
  rule,
  rules,
  owners,
  className,
}: {
  rule: BattleChoice['rule']
  rules: Props['rules']
  owners: CombatRuleOwners
  className: string
}) {
  return (
    <HoverTooltip
      label={`${rule.name} rules`}
      title={rule.name}
      className={className}
      body={<CombatRuleSummary rule={rule} owners={owners} rules={rules} className="mt-0 text-xs" />}
    >
      {rule.name}
    </HoverTooltip>
  )
}

const smallChip = `${pressedClass} min-h-6 px-1.5 py-0`

/** A rule with one option is a switch, as Synapse is: on until the player turns it off. */
const isSwitch = ({ options, together }: BattleChoice) => options.length === 1 && !together

/** What a switch's chip, named by its rule, leaves to its card: the condition, where named, and how far it reaches. */
function switchNote({ options, armyWide }: BattleChoice) {
  const { condition } = options[0]!
  return [condition ? `When: ${condition}` : '', armyWide ? 'Every unit with this rule' : ''].filter(Boolean).join(' · ') || undefined
}

/**
 * One switch's chip, with its rule's card on hover, which a click closes so the changed values show; a touch, which has
 * no hover, opens the card as it toggles the switch and pins it, through the click, until the player presses outside.
 */
function SwitchChip({ choice, rules, owners }: { choice: BattleChoice } & Pick<Props, 'rules' | 'owners'>) {
  const { open, onOpenChange, show } = usePressTooltip()
  const { rule, options } = choice
  const { summary } = options[0]!
  return (
    <Tooltip open={open} onOpenChange={onOpenChange}>
      <TooltipTrigger
        render={
          <ToggleGroupItem
            value={rule.name}
            aria-label={rule.name}
            className={smallChip}
            onPointerUp={(event) => {
              if (event.pointerType === 'touch') show(true)
            }}
          />
        }
      >
        {rule.name}
      </TooltipTrigger>
      <TooltipCard
        title={rule.name}
        note={switchNote(choice)}
        body={
          summary ? (
            <RuleSummaryText summary={{ blocks: summaryBlocks(summary), questions: [] }} className="mt-0 text-xs" />
          ) : (
            <CombatRuleSummary rule={rule} owners={owners} rules={rules} className="mt-0 text-xs" />
          )
        }
      />
    </Tooltip>
  )
}

/** Every switch on one line, each chip named by its rule, so a unit with several stays one line tall. */
function Switches({ switches, chosen, onChoose, rules, owners }: Omit<Props, 'choices'> & { switches: readonly BattleChoice[] }) {
  const on = switches.filter(({ rule }) => chosen[rule.name]?.length).map(({ rule }) => rule.name)
  return (
    <ToggleGroup
      multiple
      value={on}
      onValueChange={(value) => {
        const pressed = new Set(value)
        for (const { rule, options } of switches)
          if (pressed.has(rule.name) !== on.includes(rule.name)) onChoose(rule.name, pressed.has(rule.name) ? [options[0]!.label] : [])
      }}
      variant="outline"
      size="sm"
      spacing={1}
      className="flex-wrap"
      aria-label="Switches"
    >
      {switches.map((choice) => (
        <SwitchChip key={choice.rule.name} choice={choice} rules={rules} owners={owners} />
      ))}
    </ToggleGroup>
  )
}

/** The switches, then one line per rule with options, under the unit's characteristics, so a pick shows its change beside them. */
export function BattleChoices({ choices, chosen, onChoose, rules, owners }: Props) {
  if (!choices.length) return null
  const switches = choices.filter(isSwitch)
  return (
    <section aria-label="In battle" className="flex flex-col gap-y-1.5">
      {switches.length ? <Switches switches={switches} chosen={chosen} onChoose={onChoose} rules={rules} owners={owners} /> : null}
      {choices
        .filter((choice) => !isSwitch(choice))
        .map(({ rule, options, together, limit }) => {
          const short = chipLabels(rule.name, options)
          return (
            <div key={rule.name} className="flex min-w-0 flex-wrap items-center gap-1">
              <RuleName rule={rule} rules={rules} owners={owners} className="eyebrow mr-0.5 text-left" />
              {together ? (
                <span className="text-xs text-bone">{togetherLabel(together)}</span>
              ) : (
                <ToggleGroup
                  multiple={limit > 1}
                  value={[...(chosen[rule.name] ?? [])]}
                  onValueChange={(value) => onChoose(rule.name, value)}
                  variant="outline"
                  size="sm"
                  spacing={1}
                  className="flex-wrap"
                  aria-label={rule.name}
                >
                  {options.map(({ label, name, summary, effects }) => {
                    const chip = <ToggleGroupItem value={label} aria-label={name ?? label} className={smallChip} />
                    // Hover reads the option's own summary, where a press picks it; a touch screen reads the rule from its name.
                    return summary ? (
                      <Tooltip key={label}>
                        <TooltipTrigger render={chip}>{short.get(label)}</TooltipTrigger>
                        <TooltipCard
                          title={name ?? label}
                          note={name ? attacksNote(effects) : undefined}
                          body={<RuleSummaryText summary={{ blocks: summaryBlocks(summary), questions: [] }} className="mt-0 text-xs" />}
                        />
                      </Tooltip>
                    ) : (
                      <ToggleGroupItem key={label} value={label} aria-label={name ?? label} className={smallChip}>
                        {short.get(label)}
                      </ToggleGroupItem>
                    )
                  })}
                </ToggleGroup>
              )}
            </div>
          )
        })}
    </section>
  )
}
