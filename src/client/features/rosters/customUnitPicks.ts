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
 * The total a player typed for a unit costing `printed` before its customisation, or null while the entry is no total the
 * stored schema takes, such as nothing yet, a minus sign, a decimal or more than 1000 points from `printed`: such an entry
 * saves nothing, and leaving the field puts back the total saved. A unit never costs less than 0.
 */
export function typedTotal(text: string, printed: number): number | null {
  const trimmed = text.trim()
  if (!/^\+?\d+$/.test(trimmed)) return null
  const total = Number(trimmed)
  return Math.abs(total - printed) > CUSTOM_POINTS_MAX ? null : total
}

/** Whether a pick shows as a custom unit, reading it as a save would send it. */
export const shownCustom = (pick: { custom?: CustomUnit } | undefined) => isCustomPick({ custom: savedCustom(pick?.custom) })

/** The abilities a player wrote, named as the card names Enhancements. */
export const customAbilityNames = (custom: CustomUnit | undefined) =>
  savedCustom(custom)?.abilities?.map((ability) => ability.name.trim()) ?? []
