import { targetWounds } from './combat'
import { type CombatCarrier, carrierModelProfiles } from './combatLoadout'
import type { CombatantSnapshot } from './combatMatchup'
import { combatRuleSelections } from './combatRules'
import { combatUnitTarget } from './combatUnit'
import type { Datasheet } from './datasheet'
import { datasheetProfilesByKind } from './datasheetStructure'
import { plainDashes } from './text'

type CombatRules = Parameters<typeof combatRuleSelections>[0]
type FieldedMember = { selected: Datasheet; models: number; carriers: CombatCarrier[]; rules: CombatRules }
/** A unit of a list as a combatant read answers it, with everything attached to it. */
export type FieldedCombatant = FieldedMember & { companions: readonly FieldedMember[] }

/** The unit at full strength with the selected rules active, as the simulator fields it. */
export function combatantSnapshot(projection: FieldedCombatant, selection: ReturnType<typeof combatRuleSelections>): CombatantSnapshot {
  return {
    sheet: projection.selected,
    bodyguard: true,
    models: projection.models,
    startingModels: projection.models,
    damage: 0,
    carriers: projection.carriers,
    rules: selection.active(projection.rules),
    ruleChoices: selection.choices,
    appliedDefenceSources: selection.appliedDefenceSources(projection.rules),
    companions: projection.companions.map((member) => ({
      sheet: member.selected,
      bodyguard: false,
      models: member.models,
      startingModels: member.models,
      damage: 0,
      carriers: member.carriers,
      rules: selection.active(member.rules),
      appliedDefenceSources: selection.appliedDefenceSources(member.rules),
    })),
  }
}

/** A unit as the simulator fields it, with its passive rules switched on. */
export function defaultSnapshot(projection: FieldedCombatant) {
  return combatantSnapshot(
    projection,
    combatRuleSelections([...projection.rules, ...projection.companions.flatMap((member) => member.rules)], {}),
  )
}

/**
 * A unit no battle holds as the simulator's screen fields it, at full strength, with the rule choices the player made. The
 * screen and the server build it here alike, so an answer the server worked out ahead matches (`matchupInputs`). A unit
 * with a member that could not be loaded can't be calculated.
 */
export function standaloneSnapshot(
  read: FieldedMember & {
    companions: readonly (FieldedMember & { pickIndex: number })[]
    attachmentErrors: readonly { message: string; unloaded?: true }[]
  },
  { picks, pickIndex, models }: { picks: readonly { attachedTo?: number }[]; pickIndex: number; models: number },
  { choices, active, appliedDefenceSources }: ReturnType<typeof combatRuleSelections>,
) {
  const joinsNothing = (index: number) => picks[index]?.attachedTo === undefined
  return {
    sheet: read.selected,
    bodyguard: joinsNothing(pickIndex),
    startingModels: models,
    models,
    damage: 0,
    carriers: read.carriers,
    allocationRequired: read.attachmentErrors.some((error) => error.unloaded),
    rules: active(read.rules),
    ruleChoices: choices,
    appliedDefenceSources: appliedDefenceSources(read.rules),
    companions: read.companions.map((member) => ({
      sheet: member.selected,
      bodyguard: joinsNothing(member.pickIndex),
      models: member.models,
      startingModels: member.models,
      damage: 0,
      carriers: member.carriers,
      allocationRequired: false,
      rules: active(member.rules),
      appliedDefenceSources: appliedDefenceSources(member.rules),
    })),
  } satisfies CombatantSnapshot
}

/** A printed characteristic as a number, where a dash is none of it, as an Aircraft's objective control. */
const printedValue = (value: string | undefined) => (plainDashes(value?.trim() ?? '') === '-' ? 0 : Number.parseInt(value ?? '', 10))

/**
 * Every model's characteristic, summed over the unit and everything attached to it: Wounds as the simulator fields them,
 * with any its wargear and rules add, as a shield bearer's, and objective control as its lines print it. A unit the
 * simulator cannot field, as one with an invulnerable save it cannot read, counts its Wounds as its lines print them.
 */
export function unitTotal(snapshot: CombatantSnapshot, kind: 'wounds' | 'objective-control'): number | null {
  if (kind === 'wounds') {
    const { target } = combatUnitTarget(snapshot, 'ranged')
    if (target) return targetWounds(target)
  }
  let total = 0
  for (const member of [snapshot, ...(snapshot.companions ?? [])]) {
    const profiles = datasheetProfilesByKind(member.sheet).unit
    const values = profiles.map((profile) => printedValue(profile.values.find((value) => value.kind === kind)?.value))
    if (!values.length || values.some((value) => !Number.isFinite(value))) return null
    if (values.every((value) => value === values[0])) {
      total += values[0]! * member.models
      continue
    }
    let counted = 0
    for (const carrier of member.carriers ?? []) {
      if (carrier.unitWide) continue
      const matches = carrierModelProfiles(carrier, profiles)
      if (matches.length !== 1) return null
      total += values[matches[0]!]! * carrier.models
      counted += carrier.models
    }
    if (counted !== member.models) return null
  }
  return total
}
