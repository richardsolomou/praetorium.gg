import { type ChoiceRule, choiceOptionsFor, choiceRuleKey, combatChoiceRule } from '../../../../core/choiceRule'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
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
import type { ArmyChoiceUse } from '../../../../core/battle'
import { armyPickShown, choiceUsesOf, datasheetChoiceChange, recordsArmyUses } from '../../../../core/armyChoiceUses'
import { type ArmyChoicePress, datasheetArmyPress } from '../../../../core/armyChoicePress'
import { choiceLimitOf } from '../../../../core/armyChoiceLimits'
import {
  type PickArmy,
  type UnitPickChange,
  unitOptionAt,
  unitOptionLabels,
  recordsUnitUses,
  unitPickRecords,
  type UnitPickShown,
  readUnitPick,
  type UnitPickSource,
} from '../../../../core/unitChoicePicks'
import { UnitPick } from './UnitPick'

function useCombatantDatasheet({
  enabled,
  catalogueId,
  entryId,
  detachmentIds,
  picks,
  pickIndex,
  inactivePicks,
  fielded,
  frozenFrom,
}: {
  enabled: boolean
  catalogueId: string
  entryId: string | undefined
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  pickIndex: number | null
  inactivePicks: readonly number[]
  fielded: Fielded
  frozenFrom: FrozenFrom | undefined
}) {
  return useQuery({
    ...combatantDatasheetQuery(catalogueId, entryId ?? '', detachmentIds, picks, pickIndex ?? 0, inactivePicks, fielded, frozenFrom),
    enabled: enabled && Boolean(entryId) && pickIndex !== null && picks[pickIndex]?.entryId === entryId,
    // A wargear change refetches the same unit; keeping its last choices stops the rows above the wargear collapsing meanwhile.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === entryId && previousQuery?.queryKey[5] === pickIndex ? previous : undefined,
  }).data
}

export type FrozenFrom = { token: string; playerId: string; rosterSeq: number }

/**
 * Picks are kept with the list as it was fielded and the places of its destroyed units; army-wide uses the battle
 * recorded stand in place of any the list keeps, and `record` is given where the device plays the army while the battle
 * runs.
 */
export type ChoiceBattle = PicksBattle & {
  /** The unit's place among `fielded`, which gives a split unit's second half one of its own, and `fielded` as it stands. */
  kept?: { place: number; standing: readonly { attachedTo?: number }[] }
  fielded: readonly { attachedTo?: number }[]
  fallen: readonly number[]
  armyUses?: {
    uses: readonly ArmyChoiceUse[]
    round: number
    /** Records a use this round, `rolled` or chosen where the rule's limits say it has dice. */
    record?: (rule: ChoiceRule, change: ArmyChoicePress['change']) => void
    /** The battle unit the datasheet shows, whose own picks it reads and records beside the army's. */
    unit?: UnitChoiceRead
  }
}

export type UnitChoiceRead = Omit<UnitPickSource, 'army'> & {
  /**
   * False until every unit it stands for has been read, so a pick isn't read as missing while its holder loads; a failed
   * read settles too, so its own picks still show.
   */
  settled: boolean
  /** The army's other units and the picks its units give, as a pick given to this one is read across them. */
  army: Omit<PickArmy, 'stratagems'>
  record?: (rule: ChoiceRule, change: UnitPickChange, unitKey: string) => void
}

const menuKey = (rule: BattleChoice['rule']) => choiceRuleKey(combatChoiceRule(rule))

const NO_PLACE = { place: null, standing: [] }

/** An army-wide pick follows the player from unit to unit, while any other, as an Order, is the unit's own. */
export function useBattleChoices({
  scope,
  catalogueId,
  entryId,
  detachmentIds,
  picks,
  battle,
  pickIndex,
  fielded,
  frozenFrom,
}: {
  scope: string | undefined
  catalogueId: string
  entryId: string | undefined
  detachmentIds: readonly string[]
  /** The picks the datasheet is read with, so a rule from a unit no longer attached leaves the choices. */
  picks: readonly RosterPick[]
  /**
   * A unit's choices are read and kept against the list as fielded and its losses in the battle's order, so each part
   * cut from an attached unit starts from what the unit showed.
   */
  battle?: ChoiceBattle
  pickIndex: number | null
  fielded: Fielded
  frozenFrom?: FrozenFrom
}) {
  const enabled = scope !== undefined
  const stored = useBattleChoicePicks(scope)
  // A destroyed unit's rules, as a nearby unit's aura, offer no choice, but the unit's own place stays read, so it still shows its own.
  const inactivePicks = (battle?.fallen ?? []).filter((index) => index !== pickIndex)
  const data = useCombatantDatasheet({ enabled, catalogueId, entryId, detachmentIds, picks, pickIndex, inactivePicks, fielded, frozenFrom })
  const choices = useMemo(() => (enabled && data ? battleChoices(data.rules, data.battleChoiceAllowances) : []), [enabled, data])
  const lineUp = picks.map((pick) => pick.entryId).join(',')
  const units = stored.picks.lineUp === lineUp ? stored.picks.units : {}
  const { place, standing } = pickIndex === null ? NO_PLACE : (battle?.kept ?? { place: pickIndex, standing: picks })
  const unitPick = (choice: BattleChoice) =>
    place === null ? undefined : unitPicksOf(units, standing, place, combatChoiceRule(choice.rule), battle)
  const armyUses = battle?.armyUses
  const logged = (choice: BattleChoice) => Boolean(armyUses) && recordsArmyUses(choice)
  // The limits the list froze and the army's clock, which the panel reads its picks by too.
  const unit = armyUses?.unit
  const clock = unit?.clock ?? null
  const dependentSwitch = (choice: BattleChoice) => {
    const required = choice.rule.requiresOption
    if (!battle || !required || !isSwitch(choice)) return undefined
    const picked = unit && armyUses && clock ? unitOptionAt(armyUses.uses, required.ruleRecord, unit.keys, clock.now) : undefined
    // Keep an explicit off as well as an on, apart from older switches saved without a battle moment.
    const target = { rule: JSON.stringify(['requiresOption', menuKey(choice.rule)]) }
    const moment = JSON.stringify([battle.fielding, clock?.now, picked?.unitOptionId])
    const saved = place === null ? undefined : unitPicksOf(units, standing, place, target, battle)
    return {
      target,
      moment,
      on: saved?.[0] === moment ? saved.length > 1 : picked?.unitOptionId === required.optionId,
    }
  }
  const loggedUnit = (choice: BattleChoice) => Boolean(armyUses && unit && recordsUnitUses(choice))
  const pickedUnit = (choice: BattleChoice) =>
    armyUses && unit && clock ? unitOptionAt(armyUses.uses, combatChoiceRule(choice.rule).ruleRecord, unit.keys, clock.now) : undefined
  const press = (choice: BattleChoice, label: string) =>
    clock && armyUses ? datasheetArmyPress(unit?.limits, choice, armyUses.uses, clock, label) : null
  const pickOf = (choice: BattleChoice) => {
    // What is active as the panel shows it, picks that build up and ended ones alike (`armyPickShown`).
    if (logged(choice)) return armyPickShown(choice, armyUses!.uses, unit?.limits, clock)
    if (loggedUnit(choice)) return unitOptionLabels(choice, pickedUnit(choice)?.unitOptionId)
    const dependent = dependentSwitch(choice)
    if (dependent) return dependent.on ? [choice.options[0]!.label] : []
    // Only the units a player selected for a rule such as Noospheric Transference have the army's pick.
    const saved =
      choice.selected && !unitPick(choice)?.length
        ? undefined
        : choice.armyWide
          ? choiceOptionsFor(stored.picks.army, combatChoiceRule(choice.rule))
          : unitPick(choice)
    return saved && savedBattleChoice(choice, saved)
  }
  // Beside what is active, lights an option this device pressed this round that isn't active yet, as the player going
  // second presses before the army's own Command phase, but not one synced past the limits; the unit's effects read only
  // what is active.
  const litOf = (choice: BattleChoice) => {
    const shown = pickOf(choice)
    const rule = combatChoiceRule(choice.rule)
    if (!logged(choice) || !armyUses?.record || !choiceLimitOf(unit?.limits, rule)?.selection) return shown
    const pressed = choiceUsesOf(armyUses.uses, rule).flatMap((use) =>
      use.round === armyUses.round && use.completed === undefined && !use.overLimit ? [use.option] : [],
    )
    return [...new Set([...(shown ?? []), ...savedBattleChoice(choice, pressed)])]
  }
  const picked = useStableValue<Record<string, readonly string[]>>(
    Object.fromEntries(choices.flatMap((choice) => (pickOf(choice)?.length ? [[menuKey(choice.rule), pickOf(choice)!]] : []))),
  )
  const lit = useStableValue<Record<string, readonly string[]>>(
    Object.fromEntries(choices.flatMap((choice) => (litOf(choice)?.length ? [[menuKey(choice.rule), litOf(choice)!]] : []))),
  )
  // An option the panel refuses a press of is refused here too, for the same reason (`datasheetArmyPress`).
  const refused = useStableValue<Record<string, readonly string[]>>(
    Object.fromEntries(
      choices.flatMap((choice) => {
        if (!logged(choice) || !armyUses?.record) return []
        const blocked = choice.options.flatMap(({ label }) => (press(choice, label)?.blocked ? [label] : []))
        return blocked.length ? [[menuKey(choice.rule), blocked]] : []
      }),
    ),
  )
  // Some units are held to some options whatever the army picks, as the Death Company to Assault Doctrine.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const ownPicks = useStableValue<Record<string, UnitPickShown>>(
    Object.fromEntries(
      choices.flatMap((choice) => {
        if (!unit?.settled || !armyUses || !logged(choice)) return []
        const rule = menuKey(choice.rule)
        const source = {
          ...unit,
          keywords: [...new Set([...(data?.selected?.keywords ?? []), ...unit.keywords])],
          army: { ...unit.army, stratagems: data?.stratagemChoicePicks ?? [] },
        }
        const shown = readUnitPick(choice, armyUses.uses, source, opened.has(`${unit.key}:${rule}`))
        return [[rule, shown]]
      }),
    ),
  )
  const active = useMemo(
    (): ActiveCombatRule[] =>
      choices.flatMap((choice) => {
        const shown = ownPicks[menuKey(choice.rule)]
        // The army's pick and the unit's own beside it may be more options than the army holds at once.
        const labels = shown ? shown.active : (picked[menuKey(choice.rule)] ?? [])
        const effects = battleChoiceActive({ ...choice, limit: Math.max(choice.limit, labels.length) }, labels)
        return effects ? [{ name: choice.rule.name, appliedAs: choice.rule.appliedAs, effects }] : []
      }),
    [choices, picked, ownPicks],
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
    chosen: lit,
    unitPicks: ownPicks,
    /** Presses an option of one of the unit's own picks of a rule, its `index`th group. */
    pressUnit: (rule: string, index: number, label: string) => {
      const groups = ownPicks[rule]?.groups ?? []
      const shown = groups[index]
      const choice = choices.find((candidate) => menuKey(candidate.rule) === rule)
      if (!shown || !unit?.record || !armyUses?.record || !choice) return
      const identity = combatChoiceRule(choice.rule)
      for (const { change, unitKey } of unitPickRecords(groups, index, label)) unit.record(identity, change, unitKey)
    },
    /** Opens a pick for the unit alone of a rule VS Data records none for it, where this device records the unit's uses. */
    openUnitPick:
      unit?.record && armyUses?.record ? (rule: string) => setOpened((current) => new Set([...current, `${unit.key}:${rule}`])) : undefined,
    /** The army-wide picks the battle records that this device only reads, as an opponent's or a watcher's. */
    locked: choices
      .filter((choice) => (logged(choice) && !armyUses?.record) || (loggedUnit(choice) && !unit?.record))
      .map((choice) => menuKey(choice.rule)),
    refused,
    choose: (rule: string, options: readonly string[]) => {
      const choice = choices.find((candidate) => menuKey(candidate.rule) === rule)
      if (!choice) return
      const dependent = dependentSwitch(choice)
      if (dependent) {
        if (place !== null) {
          const unitPicks = withUnitPicks(units, standing, place, dependent.target, [dependent.moment, ...options], battle)
          stored.save({ army: stored.picks.army, lineUp, units: unitPicks })
        }
        return
      }
      const target = combatChoiceRule(choice.rule)
      if (loggedUnit(choice)) {
        const recorded = pickedUnit(choice)
        const key = unit?.keys[0]
        if (!key || !unit?.record || !clock) return
        const option = choice.options.find(({ label }) => options.includes(label))
        if (option?.optionId) unit.record(target, { option: option.label, unitOptionId: option.optionId }, key)
        else if (!options.length && recorded) unit.record(target, { option: null, unitOptionId: null }, key)
        return
      }
      if (logged(choice)) {
        // Pressed as on the side panel, which sends nothing its limits refuse.
        const shown = litOf(choice) ?? []
        const label = options.findLast((option) => !shown.includes(option)) ?? shown.find((option) => !options.includes(option))
        const limited = label === undefined ? null : press(choice, label)
        if (limited) {
          if (!limited.blocked) armyUses!.record?.(target, limited.change)
          return
        }
        // Without limits the press applies to this round's uses, whichever round's pick the datasheet shows.
        const now = choiceUsesOf(armyUses!.uses, target).flatMap((use) => (use.round === armyUses!.round ? [use.option] : []))
        const change = datasheetChoiceChange(choice, now, shown, options)
        if (change) armyUses!.record?.(target, change)
        return
      }
      const army = { ...stored.picks.army }
      let unitPicks = units
      const forUnit = (values: string[]) => {
        if (place !== null) unitPicks = withUnitPicks(unitPicks, standing, place, target, values, battle)
      }
      // Past the limit, the newest pick replaces the oldest, as a new Order replaces the last.
      const kept = options.slice(-choice.limit)
      // Picking an option selects the unit and sets the army's pick; clearing it leaves the pick to the other selected units.
      if (choice.selected) forUnit(kept.length ? [choice.selected] : [])
      if (kept.length || !choice.selected) {
        if (!choice.armyWide) forUnit(kept)
        else {
          delete army[target.rule]
          if (kept.length) army[rule] = kept
          else delete army[rule]
        }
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
  locked?: readonly string[]
  /** Each rule's options a press of is refused, as the side panel refuses it. */
  refused?: Readonly<Record<string, readonly string[]>>
  /** In a battle, the unit's own pick of each army-wide rule, beside the army's. */
  unitPicks?: Readonly<Record<string, UnitPickShown>>
  onUnitPress?: (rule: string, index: number, label: string) => void
  /** Opens a pick for the unit alone, For this unit. */
  onOpenUnitPick?: (rule: string) => void
  rules: Datasheet['keywordRules']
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
 * A touch, which has no hover, opens the rule's card as it toggles the switch and pins it, through the click, until the
 * player presses outside.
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
            value={menuKey(rule)}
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
  const on = switches.map(({ rule }) => menuKey(rule)).filter((key) => chosen[key]?.length)
  return (
    <ToggleGroup
      multiple
      value={on}
      onValueChange={(value) => {
        const pressed = new Set(value)
        for (const { rule, options } of switches) {
          const key = menuKey(rule)
          if (pressed.has(key) !== on.includes(key)) onChoose(key, pressed.has(key) ? [options[0]!.label] : [])
        }
      }}
      variant="outline"
      size="sm"
      spacing={1}
      className="flex-wrap"
      aria-label="Switches"
    >
      {switches.map((choice) => (
        <SwitchChip key={menuKey(choice.rule)} choice={choice} rules={rules} owners={owners} />
      ))}
    </ToggleGroup>
  )
}

/** The switches, then one line per rule with options, under the unit's characteristics, so a pick shows its change beside them. */
export function BattleChoices({
  choices,
  chosen,
  onChoose,
  locked,
  refused,
  unitPicks,
  onUnitPress,
  onOpenUnitPick,
  rules,
  owners,
}: Props) {
  if (!choices.length) return null
  const switches = choices.filter(isSwitch)
  return (
    <section aria-label="In battle" className="flex flex-col gap-y-1.5">
      {switches.length ? <Switches switches={switches} chosen={chosen} onChoose={onChoose} rules={rules} owners={owners} /> : null}
      {choices
        .filter((choice) => !isSwitch(choice))
        .map(({ rule, options, together, limit }) => {
          const key = menuKey(rule)
          const short = battleChipLabels(rule.name, options)
          // Another rule keeps some options active on top of the pick, as Adept of the Codex keeps Tactical Doctrine.
          const unitPick = unitPicks?.[key]
          // An option made of several together for one unit, as Both · Transcendent Cogitation, is that unit's pick, so
          // the army's row offers it only while the army holds it from before.
          const given = new Set(unitPick?.groups.flatMap(({ group }) => (group.from && group.source ? [group.source] : [])))
          const pickable = options.filter(
            ({ label, combines }) =>
              !together?.labels.includes(label) && !(combines && given.has(combines) && !chosen[key]?.includes(label)),
          )
          const row = (
            <div key={key} className="flex min-w-0 flex-wrap items-center gap-1">
              <RuleName rule={rule} rules={rules} owners={owners} className="eyebrow mr-0.5 text-left" />
              {together ? <span className="text-xs text-bone">{togetherLabel(together)}</span> : null}
              {pickable.length ? (
                <ToggleGroup
                  // The army may hold more options than one pick takes, as Harbingers of Dread's build up.
                  multiple={limit > 1 || (chosen[key]?.length ?? 0) > 1}
                  value={[...(chosen[key] ?? [])]}
                  onValueChange={(value) => onChoose(key, value)}
                  disabled={locked?.includes(key)}
                  variant="outline"
                  size="sm"
                  spacing={1}
                  className="flex-wrap"
                  aria-label={rule.name}
                >
                  {pickable.map(({ label, name, summary, effects }) => {
                    const off = refused?.[key]?.includes(label)
                    const chip = <ToggleGroupItem value={label} aria-label={name ?? label} disabled={off} className={smallChip} />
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
                      <ToggleGroupItem key={label} value={label} aria-label={name ?? label} disabled={off} className={smallChip}>
                        {short.get(label)}
                      </ToggleGroupItem>
                    )
                  })}
                </ToggleGroup>
              ) : null}
            </div>
          )
          if (!unitPick) return row
          const choice = choices.find((each) => each.rule === rule)!
          return (
            // The unit's own group sits a block apart from the army's row, as the datasheet's other blocks do.
            <div key={key} className="space-y-3">
              {row}
              <UnitPick
                choice={choice}
                shown={unitPick}
                onPress={onUnitPress && ((index, label) => onUnitPress(key, index, label))}
                onOpen={onOpenUnitPick && (() => onOpenUnitPick(key))}
              />
            </div>
          )
        })}
    </section>
  )
}
