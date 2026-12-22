import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  type BattleChoice,
  battleChoiceActive,
  battleChoices,
  battleChoiceSheet,
  battleChipLabels,
  battleOptionAttacks,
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
import { type PicksBattle, unitPicksOf, withUnitPicks } from '../../../../core/battleChoicePicks'
import {
  armyWideChoices,
  type ChoiceUseChange,
  recordsArmyUses,
  unitChoicePicks,
  unitChoicePress,
  type UnitChoiceUses,
} from '../../../../core/armyChoiceUses'

function useCombatantDatasheet({
  enabled,
  catalogueId,
  entryId,
  detachmentIds,
  picks,
  pickIndex,
  inactivePicks,
  fielded,
}: {
  enabled: boolean
  catalogueId: string
  entryId: string | undefined
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  pickIndex: number | null
  inactivePicks: readonly number[]
  fielded: Fielded
}) {
  return useQuery({
    ...combatantDatasheetQuery(catalogueId, entryId ?? '', detachmentIds, picks, pickIndex ?? 0, inactivePicks, fielded),
    enabled: enabled && Boolean(entryId) && pickIndex !== null && picks[pickIndex]?.entryId === entryId,
    // A wargear change refetches the same unit; keeping its last choices stops the rows above the wargear collapsing meanwhile.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === entryId && previousQuery?.queryKey[5] === pickIndex ? previous : undefined,
  }).data
}

/**
 * A battle a list's picks are kept in, with the list as it was fielded, the places of its units destroyed now, and the
 * army's uses of its army-wide picks the battle recorded, which are its pick there in place of any the list keeps:
 * `unitKeys` the battle units the datasheet stands for, its own first; `record` records a use this round, for the army
 * or with `unitKey` for one unit, where the device plays the army while the battle runs.
 */
export type ChoiceBattle = PicksBattle & {
  fielded: readonly RosterPick[]
  fallen: readonly number[]
  armyUses?: UnitChoiceUses & { record?: (rule: string, change: ChoiceUseChange, unitKey?: string) => void }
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
  battle,
  pickIndex,
  fielded,
}: {
  /** Whose picks these are, as a list or an army in a battle; none turns the choices off. */
  scope: string | undefined
  catalogueId: string
  entryId: string | undefined
  detachmentIds: readonly string[]
  /** The picks the datasheet is read with, so a rule from a unit no longer attached leaves the choices. */
  picks: readonly RosterPick[]
  /**
   * The battle the list is fielded in, none outside one: a unit's choices are read and kept against the list as fielded
   * and its losses in the battle's order, so each part a loss cuts from an attached unit starts from what the unit
   * showed and picks for itself after.
   */
  battle?: ChoiceBattle
  pickIndex: number | null
  fielded: Fielded
}) {
  const enabled = scope !== undefined
  const stored = useBattleChoicePicks(scope)
  // A destroyed unit's rules, as a nearby unit's aura, no longer reach this one, so they offer no choice; the unit's own
  // place stays read, so a destroyed unit still shows its own.
  const inactivePicks = (battle?.fallen ?? []).filter((index) => index !== pickIndex)
  const data = useCombatantDatasheet({ enabled, catalogueId, entryId, detachmentIds, picks, pickIndex, inactivePicks, fielded })
  const choices = useMemo(() => (enabled && data ? battleChoices(data.rules, data.battleChoiceAllowances) : []), [enabled, data])
  const lineUp = (battle?.fielded ?? picks).map((pick) => pick.entryId).join(',')
  const units = stored.picks.lineUp === lineUp ? stored.picks.units : {}
  const unitPick = (choice: BattleChoice) =>
    pickIndex === null ? undefined : unitPicksOf(units, picks, pickIndex, choice.rule.name, battle)
  const armyUses = battle?.armyUses
  // The army's own row of each rule, without this unit's Stratagems, whose options only the unit they target uses.
  const armyRow = useMemo(() => (armyUses && data ? armyWideChoices([data]) : []), [armyUses, data])
  const armyChoice = (rule: string) => armyRow.find((candidate) => candidate.rule.name === rule)
  const logged = (choice: BattleChoice) => Boolean(armyUses) && recordsArmyUses(choice)
  const pickOf = (choice: BattleChoice) => {
    // A rule allowing more than one at once, as Blessings of Khorne, keeps up to its limit of the round's options.
    if (logged(choice)) return unitChoicePicks(choice, armyChoice(choice.rule.name), armyUses!)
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
    /** The army-wide picks the battle records that this device only reads, as an opponent's or a watcher's. */
    locked: armyUses?.record ? [] : choices.filter(logged).map((choice) => choice.rule.name),
    choose: (rule: string, options: readonly string[]) => {
      const choice = choices.find((candidate) => candidate.rule.name === rule)
      if (!choice) return
      if (logged(choice)) {
        // The battle records this round's uses, and the press applies to them as on the side panel, whichever round's
        // pick the datasheet shows.
        const press = unitChoicePress(choice, armyChoice(rule), armyUses!, pickOf(choice) ?? [], options)
        if (press) armyUses!.record?.(rule, press.change, press.unitKey)
        return
      }
      const army = { ...stored.picks.army }
      let unitPicks = units
      const forUnit = (values: string[]) => {
        if (pickIndex !== null) unitPicks = withUnitPicks(unitPicks, picks, pickIndex, rule, values, battle)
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
  /** The rules shown but not picked here. */
  locked?: readonly string[]
  rules: Datasheet['keywordRules']
  /** Whose records each rule's summary is read from, as the unit's datasheet reads them. */
  owners: CombatRuleOwners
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
export function BattleChoices({ choices, chosen, onChoose, locked, rules, owners }: Props) {
  if (!choices.length) return null
  const switches = choices.filter(isSwitch)
  return (
    <section aria-label="In battle" className="flex flex-col gap-y-1.5">
      {switches.length ? <Switches switches={switches} chosen={chosen} onChoose={onChoose} rules={rules} owners={owners} /> : null}
      {choices
        .filter((choice) => !isSwitch(choice))
        .map(({ rule, options, together, limit }) => {
          const short = battleChipLabels(rule.name, options)
          // Another rule keeps some options active on top of the pick, as Adept of the Codex keeps Tactical Doctrine.
          const pickable = together ? options.filter(({ label }) => !together.labels.includes(label)) : options
          return (
            <div key={rule.name} className="flex min-w-0 flex-wrap items-center gap-1">
              <RuleName rule={rule} rules={rules} owners={owners} className="eyebrow mr-0.5 text-left" />
              {together ? <span className="text-xs text-bone">{togetherLabel(together)}</span> : null}
              {pickable.length ? (
                <ToggleGroup
                  multiple={limit > 1}
                  value={[...(chosen[rule.name] ?? [])]}
                  onValueChange={(value) => onChoose(rule.name, value)}
                  disabled={locked?.includes(rule.name)}
                  variant="outline"
                  size="sm"
                  spacing={1}
                  className="flex-wrap"
                  aria-label={rule.name}
                >
                  {pickable.map(({ label, name, summary, effects }) => {
                    const chip = <ToggleGroupItem value={label} aria-label={name ?? label} className={smallChip} />
                    // Hover reads the option's own summary, where a press picks it; a touch screen reads the rule from its name.
                    return summary ? (
                      <Tooltip key={label}>
                        <TooltipTrigger render={chip}>{short.get(label)}</TooltipTrigger>
                        <TooltipCard
                          title={name ?? label}
                          note={name ? battleOptionAttacks(effects) : undefined}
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
              ) : null}
            </div>
          )
        })}
    </section>
  )
}
