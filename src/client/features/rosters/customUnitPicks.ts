import { type CustomUnit, isCustomPick } from '../../../core/customUnits'

/**
 * The customisation as a save sends it, in exactly the form the stored list returns: trimmed text and the schema's key
 * order, without an ability still waiting for its name, which the stored schema refuses. The autosave compares the two,
 * so any other form would read as someone else's edit and reload the builder over what the player is typing; the
 * builder keeps the raw text and the unnamed ability for the player to finish.
 */
export function savedCustom(custom: CustomUnit | undefined): CustomUnit | undefined {
  if (!custom) return custom
  const { points, abilities, units, weapons } = custom
  const named = abilities
    ?.filter((ability) => ability.name.trim())
    .map(({ name, description, grants, attachedUnit }) => ({
      name: name.trim(),
      description: description.trim(),
      ...(grants === undefined ? {} : { grants }),
      ...(attachedUnit === undefined ? {} : { attachedUnit }),
    }))
  return {
    ...(points === undefined ? {} : { points }),
    ...(named === undefined ? {} : { abilities: named }),
    ...(units === undefined ? {} : { units }),
    ...(weapons === undefined ? {} : { weapons }),
  }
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
