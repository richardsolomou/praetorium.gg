import { enhancementModelAdmits, type VsRosterUnit } from '../core/vsDataRoster'
import type { CombatCarrier } from '../core/combatLoadout'
import { adjustedCharacteristic } from '../core/combatRules'
import type { Datasheet } from '../core/datasheet'
import { datasheetCharacteristicKind } from '../core/datasheetStructure'
import { upgradedWeaponId, upgradedWeaponName } from '../core/upgradedWeapon'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDefinitionsOf } from './vsDataBuild'
import { vsRecordFactsOf } from './vsDataLegality'
import { vsWeaponKey } from './wargearSpellings'

/**
 * A weapon belongs to an eligible model, as Imperium's Sword does to the Ravenwing Champion.
 * Older projections without model IDs use their first matching carrier.
 */
export function weaponEnhancementBearer(
  loaded: Pick<LoadedCatalogue, 'vsRoster'>,
  enhancement: string,
  carriers: readonly CombatCarrier[],
  picked: VsRosterUnit | undefined,
  carries: (carrier: CombatCarrier) => boolean = () => true,
): number {
  const candidates = carriers.flatMap((carrier, index) =>
    !carrier.unitWide && carrier.models > 0 && carries(carrier) ? [{ carrier, index }] : [],
  )
  if (!picked || !candidates.length) return candidates[0]?.index ?? -1
  const definitions = vsDefinitionsOf(loaded)
  const rule = definitions?.get('enhancement', enhancement)
  const unit = definitions?.get('unit', picked.unit)
  if (!definitions || !rule || !unit) return candidates[0]!.index
  const keywords = [...(unit.data.keywords ?? []), ...(unit.data.factionKeywords ?? [])]
  const models = candidates.map(({ carrier }) => (carrier.model ? definitions.get('model', carrier.model) : undefined))
  if (models.some((model) => !model)) return candidates[0]!.index
  return candidates.find((_, at) => enhancementModelAdmits(definitions, rule, picked, keywords, models[at]))?.index ?? -1
}

/**
 * Improves one weapon copy the Enhancement reaches, as Plasma Accelerator Rifle does. The list's
 * sheet and the simulator use the same carrier and weapon profiles.
 */
export function withWeaponUpgrade<Carrier extends CombatCarrier>(
  loaded: Pick<LoadedCatalogue, 'vsRoster'>,
  enhancement: string | undefined,
  armed: { sheet: Datasheet; carriers: Carrier[] },
  picked?: VsRosterUnit,
): { sheet: Datasheet; carriers: Carrier[] } {
  const upgrade = enhancement ? vsRecordFactsOf(loaded, `ability:${enhancement}`)?.weaponUpgrade : undefined
  if (!enhancement || !upgrade) return armed
  const names = (weapon: Carrier['weapons'][number]) =>
    Boolean(weapon.count && weapon.profileIds?.length) && vsWeaponKey(weapon.name) === vsWeaponKey(upgrade.weapon)
  const bearer = weaponEnhancementBearer(loaded, enhancement, armed.carriers, picked, (carrier) => carrier.weapons.some(names))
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
