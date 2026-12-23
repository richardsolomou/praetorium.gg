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

/** Whether a pick shows as a custom unit, reading it as a save would send it. */
export const shownCustom = (pick: { custom?: CustomUnit } | undefined) => isCustomPick({ custom: savedCustom(pick?.custom) })

/** The abilities a player wrote, named as the card names Enhancements. */
export const customAbilityNames = (custom: CustomUnit | undefined) =>
  savedCustom(custom)?.abilities?.map((ability) => ability.name.trim()) ?? []
