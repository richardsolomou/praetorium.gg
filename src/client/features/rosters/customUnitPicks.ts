import { type CustomUnit, isCustomPick } from '../../../core/customUnits'

/**
 * The customisation as a save sends it: an ability still waiting for its name is left out, as the stored schema refuses
 * one, while the builder keeps it for the player to finish.
 */
export function savedCustom(custom: CustomUnit | undefined): CustomUnit | undefined {
  if (!custom?.abilities?.some((ability) => !ability.name.trim())) return custom
  const abilities = custom.abilities.filter((ability) => ability.name.trim())
  const { abilities: _typed, ...rest } = custom
  return abilities.length ? { ...rest, abilities } : rest
}

/** Whether a pick shows as a custom unit, reading it as a save would send it. */
export const shownCustom = (pick: { custom?: CustomUnit } | undefined) => isCustomPick({ custom: savedCustom(pick?.custom) })

/** The abilities a player wrote, named as the card names Enhancements. */
export const customAbilityNames = (custom: CustomUnit | undefined) =>
  savedCustom(custom)?.abilities?.map((ability) => ability.name.trim()) ?? []
