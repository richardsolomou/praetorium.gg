import { vsDataReleaseAtLeast, type VsDataDefinitions } from '../core/vsDataConstruction'
import { beforeEnhancement, enhancementModelAdmits, keywordsOf, type VsRoster, type VsRosterUnit } from '../core/vsDataRoster'
import type { CombatCarrier } from '../core/combatLoadout'
import { adjustedCharacteristic } from '../core/combatRules'
import type { Datasheet } from '../core/datasheet'
import { datasheetCharacteristicKind } from '../core/datasheetStructure'
import { upgradedWeaponId, upgradedWeaponName } from '../core/upgradedWeapon'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsRecordFactsOf } from './vsDataLegality'
import { vsWeaponKey } from './wargearSpellings'

export type WeaponBearerContext = { definitions: VsDataDefinitions | null; roster: VsRoster; unit: VsRosterUnit }

/** Evaluate each carrier with the same unit keywords the roster uses to admit the Enhancement. */
export function weaponEnhancementBearer(
  enhancement: string,
  carriers: readonly CombatCarrier[],
  context: WeaponBearerContext | undefined,
  carries: (carrier: CombatCarrier) => boolean = () => true,
): number {
  const definitions = context?.definitions
  const rule = definitions?.get('enhancement', enhancement)
  const required = rule?.data.eligibility.requiredWargearIds
  const candidates = carriers.flatMap((carrier, index) =>
    !carrier.unitWide &&
    carrier.models > 0 &&
    carries(carrier) &&
    (!required || carrier.weapons.some((weapon) => weapon.count > 0 && weapon.wargear?.some((id) => required.includes(id))))
      ? [{ carrier, index }]
      : [],
  )
  // For older definitions, a stale purchase with no identifiable bearer keeps the first matching carrier.
  const legacyBearer = required ? -1 : (candidates[0]?.index ?? -1)
  if (!context || !definitions || !rule || !candidates.length) return legacyBearer
  const { unit, roster } = context
  const models = candidates.map(({ carrier }) => (carrier.model ? definitions.get('model', carrier.model) : undefined))
  if (models.some((model) => !model || model.data.unit !== unit.unit)) return legacyBearer
  const keywords = keywordsOf(definitions, roster, beforeEnhancement(unit))
  return candidates.find((_, at) => enhancementModelAdmits(definitions, rule, unit, keywords, models[at]))?.index ?? legacyBearer
}

/**
 * Improves one weapon copy the Enhancement reaches, as Plasma Accelerator Rifle does. The list's
 * sheet and the simulator use the same carrier and weapon profiles.
 */
export function withWeaponUpgrade<Carrier extends CombatCarrier>(
  loaded: Pick<LoadedCatalogue, 'vsRoster'>,
  enhancement: string | undefined,
  armed: { sheet: Datasheet; carriers: Carrier[] },
  context?: WeaponBearerContext,
): { sheet: Datasheet; carriers: Carrier[] } {
  const upgrade = enhancement ? vsRecordFactsOf(loaded, `ability:${enhancement}`)?.weaponUpgrade : undefined
  if (!enhancement || !upgrade) return armed
  const { wargear } = upgrade
  const legacy = !vsDataReleaseAtLeast(loaded.vsRoster?.construction.release, 17)
  const matches = (weapon: Carrier['weapons'][number]) =>
    Boolean(weapon.count && weapon.profileIds?.length) &&
    (wargear ? weapon.wargear?.some((id) => wargear.includes(id)) : legacy && legacyWeaponUpgradeMatch(weapon.name, upgrade.weapon))
  const bearer = weaponEnhancementBearer(enhancement, armed.carriers, context, (carrier) => carrier.weapons.some(matches))
  const held = armed.carriers[bearer]?.weapons.find(matches)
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

const legacyWeaponUpgradeMatch = (name: string, target: string) => vsWeaponKey(name) === vsWeaponKey(target)
