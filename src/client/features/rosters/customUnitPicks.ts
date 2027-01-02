import { customUnitSchema } from '../../../core/pickSchemas'
import { type CustomUnit, isCustomPick } from '../../../core/customUnits'

/**
 * Exactly the form the stored list returns (trimmed text, key order, no ability still waiting for its name), since the
 * autosave compares the two and any other form would reload the builder over the player's edit; one the schema refuses
 * goes as written, for the save to refuse.
 */
export function savedCustom(custom: CustomUnit | undefined): CustomUnit | undefined {
  if (!custom) return custom
  const named = custom.abilities ? { ...custom, abilities: custom.abilities.filter((ability) => ability.name.trim()) } : custom
  const stored = customUnitSchema.safeParse(named)
  return stored.success ? stored.data : named
}

/** The most points a customisation adds or takes away, as the stored schema takes it (`customUnitSchema`). */
export const CUSTOM_POINTS_MAX = 1000

/**
 * Null while the entry is no total the stored schema takes, such as a minus sign, a decimal or more than 1000 points
 * from `printed`; a unit never costs less than 0.
 */
export function typedTotal(text: string, printed: number): number | null {
  const trimmed = text.trim()
  if (!/^\+?\d+$/.test(trimmed)) return null
  const total = Number(trimmed)
  return Math.abs(total - printed) > CUSTOM_POINTS_MAX ? null : total
}

export const shownCustom = (pick: { custom?: CustomUnit } | undefined) => isCustomPick({ custom: savedCustom(pick?.custom) })

export const customAbilityNames = (custom: CustomUnit | undefined) =>
  savedCustom(custom)?.abilities?.map((ability) => ability.name.trim()) ?? []
