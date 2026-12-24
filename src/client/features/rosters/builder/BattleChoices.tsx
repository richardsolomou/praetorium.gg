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
import { armyChoicePicks, choiceUsesAcross, choiceUsesOf, datasheetChoiceChange, recordsArmyUses } from '../../../../core/armyChoiceUses'
import { armyChoiceActive, type ChoiceClock, choiceLimitOf, type FrozenChoiceLimit } from '../../../../core/armyChoiceLimits'
import { type ArmyChoicePress, datasheetArmyPress } from '../../../../core/armyChoicePress'
import {
  type HeldChoicePick,
  type PickArmy,
  type ShownUnitPick,
  unitChoiceRestriction,
  type UnitPickChange,
  unitPickRecords,
  unitPicksActive,
  unitPicksShown,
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

/** The battle whose frozen copy of the army a datasheet's choices are read from, where its rules version has left the snapshot. */
export type FrozenFrom = { token: string; playerId: string; rosterSeq: number }

/**
 * A battle a list's picks are kept in, with the list as it was fielded, the places of its units destroyed now, and the
 * army's uses of its army-wide picks the battle recorded, which are its pick there in place of any the list keeps:
 * `record` records a use this round, where the device plays the army while the battle runs.
 */
export type ChoiceBattle = PicksBattle & {
  fielded: readonly RosterPick[]
  fallen: readonly number[]
  armyUses?: {
    uses: readonly ArmyChoiceUse[]
    round: number
    /** Records a use this round, `rolled` or chosen where the rule's limits say it has dice. */
    record?: (rule: string, change: ArmyChoicePress['change']) => void
    /** The battle unit the datasheet shows, whose own picks it reads and records beside the army's. */
    unit?: UnitChoiceRead
  }
}

/**
 * What a datasheet in a battle reads of its unit's own picks: the battle unit, the units it stands for as the battle
 * stands (`unitChoiceKeys`), the picks their abilities give it, the limits its list froze, which hold some units to some
 * options and say how long a pick lasts, and the army's clock. `record` records the unit's own use, where this device
 * plays the army while the battle runs.
 */
export type UnitChoiceRead = {
  key: string
  keys: readonly string[]
  picks: readonly HeldChoicePick[]
  /** The keywords of every unit it stands for, as a rule holding units with a keyword to some options reads them. */
  keywords: readonly string[]
  /**
   * Whether every unit it stands for has been read, so a pick isn't read as missing while its holder loads, and the army's
   * other units, or their read failed, so its own picks still show.
   */
  settled: boolean
  /** The army's other units and the picks its units give, as a pick given to this one is read across them. */
  army: Omit<PickArmy, 'stratagems'>
  limits?: readonly FrozenChoiceLimit[]
  clock: ChoiceClock | null
  /** The battle round its picks are read in where there is no clock. */
  round: number
  record?: (rule: string, change: UnitPickChange, unitKey: string) => void
}

/**
 * A unit's own picks of an army-wide rule as its datasheet shows them: a group for each source giving one, its own, another
 * unit's or a Stratagem's (`ShownUnitPick`), with what it holds now, the army's pick they replace or add to, the options
 * the unit is held to, and what the unit has of the rule.
 */
export type UnitPickShown = {
  groups: ShownUnitPick[]
  armyPick: readonly string[]
  restriction?: { source: string; only: string[] }
  active: string[]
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
  frozenFrom,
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
  frozenFrom?: FrozenFrom
}) {
  const enabled = scope !== undefined
  const stored = useBattleChoicePicks(scope)
  // A destroyed unit's rules, as a nearby unit's aura, no longer reach this one, so they offer no choice; the unit's own
  // place stays read, so a destroyed unit still shows its own.
  const inactivePicks = (battle?.fallen ?? []).filter((index) => index !== pickIndex)
  const data = useCombatantDatasheet({ enabled, catalogueId, entryId, detachmentIds, picks, pickIndex, inactivePicks, fielded, frozenFrom })
  const choices = useMemo(() => (enabled && data ? battleChoices(data.rules, data.battleChoiceAllowances) : []), [enabled, data])
  const lineUp = (battle?.fielded ?? picks).map((pick) => pick.entryId).join(',')
  const units = stored.picks.lineUp === lineUp ? stored.picks.units : {}
  const unitPick = (choice: BattleChoice) =>
    pickIndex === null ? undefined : unitPicksOf(units, picks, pickIndex, choice.rule.name, battle)
  const armyUses = battle?.armyUses
  const logged = (choice: BattleChoice) => Boolean(armyUses) && recordsArmyUses(choice)
  // The limits the list froze and the army's clock, which the panel reads its picks by too.
  const unit = armyUses?.unit
  const clock = unit?.clock ?? null
  const press = (choice: BattleChoice, label: string) =>
    clock && armyUses ? datasheetArmyPress(unit?.limits, choice, armyUses.uses, clock, label) : null
  const pickOf = (choice: BattleChoice) => {
    if (logged(choice)) {
      // What is active as the panel shows it, picks that build up and ended ones alike (`armyChoiceActive`). A rule its
      // list froze no limits for keeps the options of its latest round, up to its limit, as Blessings of Khorne's two.
      const rule = choice.rule.name
      const labels = choice.options.map(({ label }) => label)
      const active = clock && armyChoiceActive(unit?.limits, rule, armyUses!.uses, clock, labels)
      return savedBattleChoice(choice, active ?? armyChoicePicks(armyUses!.uses, rule).slice(-choice.limit))
    }
    // Only the units a player selected for a rule such as Noospheric Transference have the army's pick.
    const saved =
      choice.selected && !unitPick(choice)?.length ? undefined : choice.armyWide ? stored.picks.army[choice.rule.name] : unitPick(choice)
    return saved && savedBattleChoice(choice, saved)
  }
  const picked = useStableValue<Record<string, readonly string[]>>(
    Object.fromEntries(choices.flatMap((choice) => (pickOf(choice)?.length ? [[choice.rule.name, pickOf(choice)!]] : []))),
  )
  // An option the panel refuses a press of is refused here too, for the same reason (`datasheetArmyPress`).
  const refused = useStableValue<Record<string, readonly string[]>>(
    Object.fromEntries(
      choices.flatMap((choice) => {
        if (!logged(choice) || !armyUses?.record) return []
        const blocked = choice.options.flatMap(({ label }) => (press(choice, label)?.blocked ? [label] : []))
        return blocked.length ? [[choice.rule.name, blocked]] : []
      }),
    ),
  )
  // In a battle the unit's own pick sits beside the army's, in its place or added to it, and some units are held to some
  // options whatever the army picks, as the Death Company to Assault Doctrine.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const ownPicks = useStableValue<Record<string, UnitPickShown>>(
    Object.fromEntries(
      choices.flatMap((choice) => {
        if (!unit?.settled || !armyUses || !logged(choice)) return []
        const rule = choice.rule.name
        const selectionLasts = choiceLimitOf(unit.limits, rule)?.selection?.lasts
        const keywords = [...new Set([...(data?.selected?.keywords ?? []), ...unit.keywords])]
        const restriction = unitChoiceRestriction(unit.limits, rule, keywords)
        const only = restriction && savedBattleChoice(choice, restriction.only)
        const armyPick = picked[rule] ?? []
        // A unit no recorded pick reaches gets one once For this unit opens it, or once a use is recorded for it.
        const used = choiceUsesAcross(armyUses.uses, rule, unit.keys).length > 0
        const army = { ...unit.army, stratagems: data?.stratagemChoicePicks ?? [] }
        const each = unitPicksShown(choice, { key: unit.key, keys: unit.keys, picks: unit.picks, keywords }, army, {
          armyPick,
          selectionLasts,
          only: (held) => {
            const other = unitChoiceRestriction(unit.limits, rule, held)
            return other && savedBattleChoice(choice, other.only)
          },
          uses: armyUses.uses,
          clock: unit.clock,
          round: unit.round,
          manual: used || opened.has(`${unit.key}:${rule}`),
        })
        const shown: UnitPickShown = {
          groups: each,
          armyPick,
          ...(restriction && only ? { restriction: { source: restriction.source, only } } : {}),
          active: unitPicksActive(armyPick, each, only),
        }
        return [[rule, shown]]
      }),
    ),
  )
  const active = useMemo(
    (): ActiveCombatRule[] =>
      choices.flatMap((choice) => {
        const shown = ownPicks[choice.rule.name]
        // The army's pick and the unit's own beside it may be more options than the army holds at once.
        const labels = shown ? shown.active : (picked[choice.rule.name] ?? [])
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
    chosen: picked,
    unitPicks: ownPicks,
    /** Presses an option of one of the unit's own picks of a rule, its `index`th group. */
    pressUnit: (rule: string, index: number, label: string) => {
      const groups = ownPicks[rule]?.groups ?? []
      const shown = groups[index]
      if (!shown || !unit?.record) return
      for (const { change, unitKey } of unitPickRecords(groups, index, label)) unit.record(rule, change, unitKey)
    },
    /** Opens a pick for the unit alone of a rule VS Data records none for it, where this device records the unit's uses. */
    openUnitPick: unit?.record ? (rule: string) => setOpened((current) => new Set([...current, `${unit.key}:${rule}`])) : undefined,
    /** The army-wide picks the battle records that this device only reads, as an opponent's or a watcher's. */
    locked: armyUses?.record ? [] : choices.filter(logged).map((choice) => choice.rule.name),
    refused,
    choose: (rule: string, options: readonly string[]) => {
      const choice = choices.find((candidate) => candidate.rule.name === rule)
      if (!choice) return
      if (logged(choice)) {
        // The one option the press added, or else took off, pressed as on the side panel, which sends nothing its
        // limits refuse.
        const shown = pickOf(choice) ?? []
        const label = options.findLast((option) => !shown.includes(option)) ?? shown.find((option) => !options.includes(option))
        const limited = label === undefined ? null : press(choice, label)
        if (limited) {
          if (!limited.blocked) armyUses!.record?.(rule, limited.change)
          return
        }
        // Without limits the press applies to this round's uses, whichever round's pick the datasheet shows.
        const now = choiceUsesOf(armyUses!.uses, rule).flatMap((use) => (use.round === armyUses!.round ? [use.option] : []))
        const change = datasheetChoiceChange(choice, now, shown, options)
        if (change) armyUses!.record?.(rule, change)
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
  /** Each rule's options a press of is refused, as the side panel refuses it. */
  refused?: Readonly<Record<string, readonly string[]>>
  /** In a battle, the unit's own pick of each army-wide rule, beside the army's. */
  unitPicks?: Readonly<Record<string, UnitPickShown>>
  /** Presses an option of the unit's own pick; none where this device only reads it. */
  onUnitPress?: (rule: string, index: number, label: string) => void
  /** Opens a pick for the unit alone, For this unit. */
  onOpenUnitPick?: (rule: string) => void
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
          const short = battleChipLabels(rule.name, options)
          // Another rule keeps some options active on top of the pick, as Adept of the Codex keeps Tactical Doctrine.
          const unitPick = unitPicks?.[rule.name]
          // An option a Stratagem or another unit makes of several together for one unit, as Both · Transcendent
          // Cogitation, is that unit's pick, so the army's row offers it only while the army holds it from before.
          const given = new Set(unitPick?.groups.flatMap(({ group }) => (group.from && group.source ? [group.source] : [])))
          const pickable = options.filter(
            ({ label, combines }) =>
              !together?.labels.includes(label) && !(combines && given.has(combines) && !chosen[rule.name]?.includes(label)),
          )
          const row = (
            <div key={rule.name} className="flex min-w-0 flex-wrap items-center gap-1">
              <RuleName rule={rule} rules={rules} owners={owners} className="eyebrow mr-0.5 text-left" />
              {together ? <span className="text-xs text-bone">{togetherLabel(together)}</span> : null}
              {pickable.length ? (
                <ToggleGroup
                  // The army may hold more options than one pick takes, as Harbingers of Dread's build up.
                  multiple={limit > 1 || (chosen[rule.name]?.length ?? 0) > 1}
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
                    const off = refused?.[rule.name]?.includes(label)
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
            <div key={rule.name} className="space-y-3">
              {row}
              <UnitPick
                choice={choice}
                shown={unitPick}
                onPress={onUnitPress && ((index, label) => onUnitPress(rule.name, index, label))}
                onOpen={onOpenUnitPick && (() => onOpenUnitPick(rule.name))}
              />
            </div>
          )
        })}
    </section>
  )
}
