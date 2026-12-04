import { type CatalogueIndex, type Definition, resolve } from '../core/catalogue'
import { cachedIn, groupBy } from '../core/collections'
import { type CombatCarrier, weaponProfiles } from '../core/combatLoadout'
import { childrenOf } from '../core/definitions'
import { normalizedName, normalizedNameVariants } from '../core/name'
import { wargearKey } from '../core/wargearNames'
import type { LoadedCatalogue } from './catalogueIndex'
import { CARRIED, vsSpelledKey, vsWeaponKey } from './wargearSpellings'

type Weapon = CombatCarrier['weapons'][number]

/**
 * One piece of a datasheet's wargear: the weapon profiles one entry holds under one name, as the tree's carriers group
 * them (`combatCarriers`), the model entry it sits under, and how it prints, which two pieces printing alike share.
 */
type Piece = { names: string[]; model?: string; profileIds: string[]; printing: string }

const piecesCache = new WeakMap<CatalogueIndex, Map<string, { weapons: Piece[]; gear: string[] }>>()

/** A datasheet's weapon pieces, and the names of the wargear it holds that fires no weapon, as a vox-caster. */
const piecesOf = (index: CatalogueIndex, entryId: string) =>
  cachedIn(piecesCache, index, entryId, () => {
    const weapons: Piece[] = []
    const gear: string[] = []
    const seen = new Set<string>()
    const visit = (definition: Definition, model: string | undefined) => {
      const target = resolve(definition, index)
      const own = target.type === 'model' ? (target.name ?? model) : model
      if (seen.has(`${definition.id}/${own}`)) return
      seen.add(`${definition.id}/${own}`)
      const profiles = weaponProfiles(definition, index)
      const groups = groupBy(profiles, (profile) => wargearKey(profile.name ?? profile.id, true))
      for (const group of groups.values())
        weapons.push({
          names: [group[0]!.name ?? '', ...(groups.size === 1 && target.name ? [target.name] : [])],
          ...(own ? { model: own } : {}),
          profileIds: group.map((profile) => profile.id),
          // The sheet drops an empty characteristic, so two profiles differing only by one print alike.
          printing: JSON.stringify(
            group.map((profile) => [
              (profile.name ?? '').toLowerCase(),
              profile.typeName,
              (profile.characteristics ?? []).flatMap((value) => (value.$text?.trim() ? [[value.name, value.$text.trim()]] : [])),
            ]),
          ),
        })
      if (!profiles.length && target.type === 'upgrade' && target.name) gear.push(target.name)
      for (const child of childrenOf(definition, index)) visit(child.definition, own)
    }
    const root = index.definitions.get(entryId)
    if (root) visit(root, undefined)
    return { weapons, gear }
  })

/**
 * VS Data's carriers of a pick whose catalogue tree doesn't hold its loadout (`VsBuiltUnit.offTree`), each weapon firing
 * the profiles of one piece of the datasheet's wargear: the piece the tree's own carrier of its model fires under its
 * name; else the pieces of its name under that model's entry, where they print alike; else those anywhere on the
 * datasheet, where they print alike. A weapon with profiles already, as an Enhancement's, keeps them, and one the
 * datasheet holds only as wargear that fires nothing is left out. Null where any weapon is none of these, so the sheet
 * reads as its tree does rather than as a loadout missing a weapon.
 */
export function vsCarriedWeapons(
  index: CatalogueIndex,
  entryId: string,
  carriers: readonly CombatCarrier[],
  catalogue: readonly CombatCarrier[],
): CombatCarrier[] | null {
  const { weapons: pieces, gear } = piecesOf(index, entryId)
  const vsKeys = new Set(carriers.flatMap((carrier) => carrier.weapons.map((weapon) => vsWeaponKey(weapon.name))))
  const keyOf = (name: string) => vsSpelledKey(name, vsKeys)
  const alike = (found: readonly Piece[]) => (new Set(found.map((piece) => piece.printing)).size === 1 ? found[0]!.profileIds : undefined)
  const fired = (models: readonly string[], weapon: Weapon, key: string) => {
    if (weapon.profileIds) return weapon.profileIds
    const own = catalogue
      .filter((carrier) => models.includes(normalizedName(carrier.name)))
      .flatMap((carrier) => carrier.weapons)
      .find((held) => held.profileIds && keyOf(held.name) === key)?.profileIds
    const named = pieces.filter((piece) => piece.names.some((name) => keyOf(name) === key))
    return own ?? alike(named.filter((piece) => piece.model && models.includes(normalizedName(piece.model)))) ?? alike(named)
  }
  let unread = false
  const read = carriers.map((carrier) => {
    const models = normalizedNameVariants(carrier.name)
    return {
      ...carrier,
      weapons: carrier.weapons.flatMap((weapon) => {
        const key = vsWeaponKey(weapon.name)
        // VS Data may file a drone's weapon under the drone alone, where BSData lists the weapon apart (`CARRIED`).
        const carried = Object.entries(CARRIED).find(([item, drone]) => drone === key && !vsKeys.has(item))?.[0]
        // A datasheet that prints the drone as a weapon of its own name places it there, before the weapon filed under it.
        const profileIds = fired(models, weapon, key) || (carried && fired(models, weapon, carried))
        if (profileIds) return [{ ...weapon, profileIds }]
        const unknown =
          carried || pieces.some((piece) => piece.names.some((name) => keyOf(name) === key)) || !gear.some((name) => keyOf(name) === key)
        if (unknown) unread = true
        return []
      }),
    }
  })
  return unread ? null : read
}

/**
 * VS Data's carriers armed with the weapons a VS pick's Enhancement gives, each held by the model the catalogue gives it
 * to. VS Data's Enhancement records carry no wargear, so its carriers never hold them; a bearer whose VS Data carrier
 * already holds the weapon, by name since VS Data fires its own line IDs, is not given it twice.
 */
export function vsCarriersWithEnhancement(
  loaded: Pick<LoadedCatalogue, 'index' | 'vsRoster'>,
  enhancement: string | undefined,
  catalogue: readonly CombatCarrier[],
  carriers: CombatCarrier[],
): { carriers: CombatCarrier[]; given: Weapon[] } {
  if (!enhancement) return { carriers, given: [] }
  // The map files an Enhancement under every rules version's option ID; only this catalogue's resolve to a definition.
  const granted = new Set(
    Object.entries(loaded.vsRoster?.enhancements ?? {}).flatMap(([key, id]) => {
      const definition = id === enhancement ? loaded.index.definitions.get(key.slice(key.indexOf('/') + 1)) : undefined
      return definition ? weaponProfiles(definition, loaded.index).map((profile) => profile.id) : []
    }),
  )
  // The bearer is VS Data's model of the catalogue carrier's name, else the unit's first model.
  const first = carriers.findIndex((carrier) => !carrier.unitWide)
  const bearerOf = (model: string) => {
    const named = carriers.findIndex((carrier) => !carrier.unitWide && normalizedNameVariants(carrier.name).includes(model))
    return named < 0 ? first : named
  }
  // VS Data may spell a weapon it arms the bearer with otherwise, as Thief of Secrets for BSData's The Thief of Secrets.
  const holds = (at: number, name: string) => {
    const held = new Set(carriers[at]?.weapons.map((weapon) => vsWeaponKey(weapon.name)))
    return held.has(vsSpelledKey(name, held))
  }
  const given = catalogue.flatMap((carrier) => {
    const at = bearerOf(normalizedName(carrier.name))
    return carrier.weapons
      .filter((weapon) => weapon.profileIds?.some((id) => granted.has(id)) && !holds(at, weapon.name))
      .map((weapon) => ({ at, weapon }))
  })
  if (!given.length) return { carriers, given: [] }
  return {
    carriers: carriers.map((carrier, at) => {
      const borne = given.filter((entry) => entry.at === at).map(({ weapon }) => weapon)
      return borne.length ? { ...carrier, weapons: [...carrier.weapons, ...borne] } : carrier
    }),
    given: given.map(({ weapon }) => weapon),
  }
}
