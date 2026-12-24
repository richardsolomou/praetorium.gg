import { customUnitSchema } from '../../../core/commands'
import { type CustomUnit, isCustomPick } from '../../../core/customUnits'

/**
 * The customisation as a save sends it, in exactly the form the stored list returns: what the stored schema parses it
 * to, its trimmed text and its key order at every level, the stats and grants a player set in any order included,
 * without an ability still waiting for its name, which the schema refuses. The autosave compares the two, so any other
 * form would read as someone else's edit and reload the builder over what the player is changing; the builder keeps the
 * raw text and the unnamed ability for the player to finish. One the schema refuses anyway goes as written, for the save
 * to refuse.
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
 * The points a player typed, or null while the entry is no whole number the stored schema takes, such as nothing yet, a
 * lone minus sign or a decimal: such an entry saves nothing, and leaving the field puts back the points saved.
 */
export function typedPoints(text: string): number | null {
  const trimmed = text.trim()
  if (!/^[+-]?\d+$/.test(trimmed)) return null
  const points = Number(trimmed)
  if (Math.abs(points) > CUSTOM_POINTS_MAX) return null
  // A typed "-0" is no points, as the stored list keeps it.
  return points === 0 ? 0 : points
}

/** Whether a pick shows as a custom unit, reading it as a save would send it. */
export const shownCustom = (pick: { custom?: CustomUnit } | undefined) => isCustomPick({ custom: savedCustom(pick?.custom) })

/** The abilities a player wrote, named as the card names Enhancements. */
export const customAbilityNames = (custom: CustomUnit | undefined) =>
  savedCustom(custom)?.abilities?.map((ability) => ability.name.trim()) ?? []

/** `custom` adding `points` to the unit's cost, or changing it no longer. */
export function withCustomPoints(custom: CustomUnit, points: number): CustomUnit {
  const { points: _previous, ...rest } = custom
  return points ? { ...rest, points } : rest
}
