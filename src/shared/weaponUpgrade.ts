import type { CombatCarrier } from '../core/combatLoadout'
import { adjustedCharacteristic } from '../core/combatRules'
import type { Datasheet } from '../core/datasheet'
import { datasheetCharacteristicKind } from '../core/datasheetStructure'
import { upgradedWeaponId, upgradedWeaponName } from '../core/upgradedWeapon'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsRecordFactsOf } from './vsDataLegality'
import { vsWeaponKey } from './wargearSpellings'

/**
 * Improves the one weapon copy an Enhancement reaches (`weaponUpgrade`), as Plasma Accelerator
 * Rifle does, on a profile of its own credited to the Enhancement; the copies are alike, so the
 * first model holding the weapon bears it, and the list's sheet and the simulator agree.
 */
export function withWeaponUpgrade<Carrier extends CombatCarrier>(
  loaded: Pick<LoadedCatalogue, 'vsRoster'>,
  enhancement: string | undefined,
  armed: { sheet: Datasheet; carriers: Carrier[] },
): { sheet: Datasheet; carriers: Carrier[] } {
  const upgrade = enhancement ? vsRecordFactsOf(loaded, `ability:${enhancement}`)?.weaponUpgrade : undefined
  if (!enhancement || !upgrade) return armed
  const names = (weapon: Carrier['weapons'][number]) =>
    Boolean(weapon.count && weapon.profileIds?.length) && vsWeaponKey(weapon.name) === vsWeaponKey(upgrade.weapon)
  const bearer = armed.carriers.findIndex((carrier) => !carrier.unitWide && carrier.models > 0 && carrier.weapons.some(names))
  const held = armed.carriers[bearer]?.weapons.find(names)
  if (!held) return armed
  const source = loaded.vsRoster?.abilities?.names[enhancement] ?? enhancement
  const fired = new Set(held.profileIds)
  const improved = { ...held, count: 1, profileIds: held.profileIds!.map((id) => upgradedWeaponId(id, enhancement)) }
  const carriers = armed.carriers.map((carrier, at) =>
    at === bearer
      ? {
          ...carrier,
          weapons: carrier.weapons.flatMap((weapon) =>
            weapon === held ? [improved, ...(held.count > 1 ? [{ ...held, count: held.count - 1 }] : [])] : [weapon],
          ),
        }
      : carrier,
  )
  const profiles = armed.sheet.profiles.flatMap((profile) => {
    if (!fired.has(profile.id)) return [profile]
    const upgraded = {
      ...profile,
      id: upgradedWeaponId(profile.id, enhancement),
      name: upgradedWeaponName(source, profile.name),
      count: 1,
      values: profile.values.map((value) => {
        const add = upgrade.add[datasheetCharacteristicKind(value.name) as keyof typeof upgrade.add]
        return add ? adjustedCharacteristic(value, add, [source]) : value
      }),
    }
    const left = (profile.count ?? held.count) - 1
    return left > 0 ? [upgraded, { ...profile, count: left }] : [upgraded]
  })
  return { sheet: { ...armed.sheet, profiles }, carriers }
}
