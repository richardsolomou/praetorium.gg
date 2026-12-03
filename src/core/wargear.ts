/**
 * What a unit is carrying, as a datasheet would list it: leaf upgrades with how
 * many of each, in the order the data holds them.
 *
 * Only leaves count. An upgrade holding other upgrades is a container the data
 * uses for grouping, and naming it alongside its contents would say the same
 * thing twice — "1x Bolt rifle" under "Ranged weapons" reads as two pieces of
 * wargear when the model has one.
 */

import { type CatalogueIndex, type Definition, isAbilityProfile, resolve } from './catalogue'
import { fieldedCount, fieldedPerStored } from './collective'
import { childrenOf, isRosterToggle } from './definitions'
import type { Selection } from './evaluate'
import { sameWargear } from './wargearNames'

export type Wargear = { name: string; count: number }

/**
 * Whether the catalogue counts an entry as a piece of wargear its unit carries: a leaf upgrade, or one described as a
 * weapon or ability though it holds another choice, never a roster toggle. A heading, a model or a unit is no piece.
 */
export function isWargearEntry(definition: Definition | undefined, index: CatalogueIndex) {
  const target = definition && resolve(definition, index)
  if (!definition || !target || target.type !== 'upgrade') return false
  // Most upgrades with children are only headings, but a described weapon can
  // also hold another choice. The Overlord's weapon holds its resurrection-orb
  // option, for example; taking the orb must not turn the weapon into a heading.
  const described = Boolean(target.profiles?.length || target.infoLinks?.some((link) => link.type === 'profile'))
  const name = target.name ?? definition.name
  return (described || childrenOf(definition, index).length === 0) && Boolean(name) && !isRosterToggle(name!)
}

export function wargearOf(selection: Selection, index: CatalogueIndex, carriers = 1): Wargear[] {
  const found = new Map<string, number>()

  /** `carried` multiplies one model's share; `perStored` scales a total. */
  const walk = (node: Selection, carried: number, perStored: number) => {
    const parent = index.definitions.get(node.id)
    for (const child of node.selections ?? []) {
      const definition = index.definitions.get(child.id)
      const own = child.count ?? 1
      const count = fieldedCount(definition, parent, index, own, carried, perStored)
      const target = definition && resolve(definition, index)
      const name = target?.name ?? definition?.name
      const weaponChild =
        target?.profiles?.every(isAbilityProfile) &&
        child.selections?.some((held) => {
          const nested = index.definitions.get(held.id)
          const weapon = nested && resolve(nested, index)
          return weapon?.profiles?.some(
            (profile) =>
              (profile.typeName === 'Melee Weapons' || profile.typeName === 'Ranged Weapons') &&
              name &&
              sameWargear(name, weapon.name ?? ''),
          )
        })
      if (!weaponChild && isWargearEntry(definition, index) && count > 0) found.set(name!, (found.get(name!) ?? 0) + count)
      walk(child, count, fieldedPerStored(definition, index, own, count, perStored))
    }
  }

  // A total the selection itself holds stands as written, whatever `carriers` a caller asks for; one in a kit below it scales.
  walk(selection, carriers, 1)
  return [...found].map(([name, count]) => ({ name, count }))
}
