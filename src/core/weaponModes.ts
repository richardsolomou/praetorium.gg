import { groupBy } from './collections'

type WeaponMode = { id: string; baseProfile?: string; withAbilities?: readonly string[] }

/** Select firing modes for a fielded unit. An edited base keeps its stats and receives its rules in combat. */
export function weaponModesOf(profiles: readonly WeaponMode[], held: ReadonlySet<string>, edited?: Readonly<Record<string, unknown>>) {
  const variants = profiles.flatMap(({ id, baseProfile, withAbilities }) =>
    baseProfile && withAbilities ? [{ id, baseProfile, withAbilities }] : [],
  )
  const replacements = groupBy(variants, (profile) => profile.baseProfile)
  const variantIds = new Set(variants.map(({ id }) => id))
  return (ids: readonly string[], legacyAvailable: (id: string) => boolean = () => true): string[] =>
    ids.flatMap((id) => {
      if (variantIds.has(id)) return []
      const offered = replacements.get(id)
      if (!offered) return legacyAvailable(id) ? [id] : []
      if (edited && Object.hasOwn(edited, id)) return [id]

      const eligible = offered.filter(
        ({ id: variantId, withAbilities }) => ids.includes(variantId) && withAbilities.every((ability) => held.has(ability)),
      )
      const complete = eligible.filter(({ withAbilities }) =>
        eligible.every((other) => other.withAbilities.every((ability) => withAbilities.includes(ability))),
      )
      return [complete.length === 1 ? complete[0]!.id : id]
    })
}

export const heldWeaponAbilities = (abilities: readonly { vsDataId?: string }[]) =>
  new Set(abilities.flatMap(({ vsDataId }) => (vsDataId ? [vsDataId] : [])))
