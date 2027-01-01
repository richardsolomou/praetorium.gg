import type { Stratagem } from './battleStratagems'
import { PHASES, type Phase, TURN_SCOPES, type TurnScope } from './battlePhases'
import { groupBy, uniqueBy } from './collections'
import { combatChoiceRule, sameChoiceRule } from './choiceRule'
import {
  isPrintedState,
  phaseAbilityKey,
  type PhaseAbility,
  type PhaseLine,
  type PhaseUnit,
  type Placed,
  remindersIn,
  type Slot,
  timingSlots,
} from './phaseReminders'
import type { ReminderSuggestion } from './reminders'
import { routeSlug } from './slug'

export type SheetDetachmentRule = { name: string; detachment: string; vsDataId?: string; reminder?: ReminderSuggestion }
/** A Detachment's own rule is on no datasheet, so it is found by its record alone. */
export type SheetRule = Pick<PhaseAbility, 'name' | 'vsDataId' | 'abilityId' | 'grantLocalId' | 'words'> &
  Partial<Pick<PhaseAbility, 'sheetId' | 'pickIndex'>>
export type SheetEntry = {
  key: string
  name: string
  rule: SheetRule
  /** Empty where only its name can be shown. */
  effects: { role: Exclude<PhaseLine['role'], 'ability'>; text: string; note: string }[]
  /** The effects leave some of the rule out or hold only at times, so its summary is still to be read. */
  partial: boolean
  /** When in the battle it is limited to, beyond its phase. */
  limit: string | null
  /** One name several units share comes with its count; or the army or Detachment whose rule it is. */
  holders: string[]
}
type SheetGroup = { turn: TurnScope; entries: SheetEntry[]; stratagems: Stratagem[] }
export type SheetPhase = { phase: Phase | 'any'; groups: SheetGroup[] }
/** `untimed` are the abilities no phase is recorded for. */
export type PhaseSheet = { phases: SheetPhase[]; untimed: SheetEntry[] }

const SHEET_PHASES = ['any', ...PHASES] as const

const limitOf = ({ phase, round, firstRoundOnly }: Slot) =>
  [round ? `${phase === 'end' ? 'end' : 'start'} of the battle round` : '', firstRoundOnly ? 'first battle round' : '']
    .filter(Boolean)
    .join(', ') || null

/** A model's losses as it is damaged and its printed saves are figures the battle screen brings up when they count. */
const worthReading = ({ line }: Placed) => !isPrintedState(line.ability.name) && !line.woundsRemaining

const samePhaseRule = (left: SheetRule, right: SheetRule) =>
  left.grantLocalId || right.grantLocalId
    ? left.grantLocalId === right.grantLocalId
    : sameChoiceRule(combatChoiceRule(left), combatChoiceRule(right), routeSlug)
const phaseNameKey = ({ name, grantLocalId }: SheetRule) => grantLocalId ?? routeSlug(name)

type Held = Omit<SheetEntry, 'key' | 'holders'> & { holder: string; unitKey: string | null }

/** `ruleKey` tells apart rules that share a name. */
function merged(held: readonly Held[], ruleKey: (rule: SheetRule) => string): SheetEntry[] {
  const same = groupBy(held, ({ name, rule, effects, partial, limit }) =>
    JSON.stringify([routeSlug(name), rule.grantLocalId ?? ruleKey(rule), effects, partial, limit]),
  )
  return [...same].map(([key, entries]) => {
    const { holder: _holder, unitKey: _unitKey, ...entry } = entries[0]!
    const holders = [...groupBy(entries, ({ holder }) => holder)].map(([name, each]) => {
      const count = new Set(each.map(({ unitKey }) => unitKey)).size
      return count > 1 ? `${name} ×${count}` : name
    })
    return { ...entry, key, holders }
  })
}

const windowsOf = ({ windows, phases, turn }: Stratagem) =>
  windows ?? (phases?.length ? phases : (['any'] as const)).map((phase) => ({ phase, turn: turn ?? 'either' }))

/** `phaseUnits` alone decides when an ability acts; one it can't place goes in `untimed`, never guessed. */
export function phaseSheet({
  units,
  detachmentRules,
  stratagems,
  ruleKey,
}: {
  units: readonly PhaseUnit[]
  detachmentRules: readonly SheetDetachmentRule[]
  stratagems: readonly Stratagem[]
  /** Equal for two rules that say the same, as one piece of wargear's on two datasheets. */
  ruleKey: (rule: SheetRule) => string
}): PhaseSheet {
  const holderOf = (unit: PhaseUnit, ability: SheetRule) => {
    if (unit.key !== null) return unit.name
    if (ability.grantLocalId) return 'Army rule'
    const linked = ability.vsDataId && detachmentRules.findLast((rule) => rule.vsDataId === ability.vsDataId)
    const detachment = linked || detachmentRules.findLast((rule) => samePhaseRule(rule, ability))
    return detachment?.detachment ?? 'Army rule'
  }
  const known = units.flatMap(({ placed }) => placed.map(({ line }) => line.ability))
  // The units' sheets hold a Detachment's rule only where it changes a roll, so its reference gives the rest.
  const missing = detachmentRules.filter((rule) => !known.some((ability) => samePhaseRule(rule, ability)))
  const named = (rule: SheetRule, holder: string, limit: string | null, unitKey: string | null = null): Held => ({
    name: rule.name,
    rule,
    effects: [],
    partial: true,
    limit,
    holder,
    unitKey,
  })
  const missingRule = ({ name, vsDataId }: SheetDetachmentRule): SheetRule => ({ name, ...(vsDataId ? { vsDataId } : {}) })
  const missingSlots = missing.map((rule) => ({ rule, slots: (rule.reminder?.timings ?? []).flatMap(timingSlots) }))

  const entriesAt = (phase: Phase | 'any', turn: TurnScope) => {
    const at = (slot: Slot) => slot.phase === phase && slot.turn === turn
    const ofDetachments = missingSlots.flatMap(({ rule, slots }) =>
      slots.filter(at).map((slot) => named(missingRule(rule), rule.detachment, limitOf(slot))),
    )
    // A unit granted a rule the army already has at the same moment, as Strategic Commander, says nothing more of it.
    const armyHas = new Set(
      units.flatMap(({ key, placed }) =>
        key === null ? placed.flatMap(({ slot, line }) => (at(slot) ? [phaseNameKey(line.ability)] : [])) : [],
      ),
    )
    const ofUnits = units.flatMap((unit) => {
      const placed = unit.placed.filter(
        (each) => at(each.slot) && worthReading(each) && (unit.key === null || !armyHas.has(phaseNameKey(each.line.ability))),
      )
      const abilities = groupBy(placed, ({ slot, line }) => JSON.stringify([phaseAbilityKey(line.ability), limitOf(slot)]))
      return [...abilities.values()].map((same): Held => {
        const { slot, line } = same[0]!
        const reminders = remindersIn(same.map((each) => each.line))
        // A core ability's effect can be its own name, as Lone Operative's is, which its row already says.
        const nameOnly = ({ role, text }: PhaseLine) => role === 'ability' || routeSlug(text) === routeSlug(line.ability.name)
        const when = reminders.flatMap((each) => (nameOnly(each.line) ? each.conditions : [])).join(', or ')
        const effects = reminders.flatMap(({ line: { role, text, bearer }, conditions }) =>
          role === 'ability' || nameOnly({ role, text, ability: line.ability })
            ? []
            : [{ role, text, note: [bearer, conditions.join(', or ')].filter(Boolean).join(', ') }],
        )
        return {
          ...named(line.ability, holderOf(unit, line.ability), [limitOf(slot), when].filter(Boolean).join(', ') || null, unit.key),
          effects,
          partial: !effects.length || same.some(({ line: each }) => each.role === 'ability' || Boolean(each.conditional || each.condition)),
        }
      })
    })
    return merged([...ofUnits, ...ofDetachments], ruleKey)
  }

  const phases = SHEET_PHASES.flatMap((phase): SheetPhase[] => {
    const groups = TURN_SCOPES.flatMap((turn): SheetGroup[] => {
      const entries = entriesAt(phase, turn)
      const used = stratagems.filter((stratagem) => windowsOf(stratagem).some((window) => window.phase === phase && window.turn === turn))
      return entries.length || used.length ? [{ turn, entries, stratagems: used }] : []
    })
    return groups.length ? [{ phase, groups }] : []
  })
  const untimed = [
    ...missingSlots.flatMap(({ rule, slots }) => (slots.length ? [] : [named(missingRule(rule), rule.detachment, null)])),
    ...units.flatMap((unit) =>
      // Every unit prints its army's rules, which the army has once.
      (unit.key === null ? uniqueBy(unit.untimed, phaseNameKey) : unit.untimed).flatMap((ability) =>
        // One the unit holds twice, as printed and through a rule, can be placed by the other copy.
        unit.placed.some(({ line }) => phaseAbilityKey(line.ability) === phaseAbilityKey(ability))
          ? []
          : [named(ability, holderOf(unit, ability), null, unit.key)],
      ),
    ),
  ]
  return { phases, untimed: merged(untimed, ruleKey) }
}
