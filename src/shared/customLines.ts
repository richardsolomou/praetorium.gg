import { remember } from '../core/collections'
import { type CustomUnit, isCustomPick } from '../core/customUnits'
import type { VsProfilesIndex, VsStatValues } from './vsDataProfiles'

type Lines = VsProfilesIndex['lines'][string]
type UnitStats = NonNullable<CustomUnit['units']>[string]
type WeaponStats = NonNullable<CustomUnit['weapons']>[string]

/** Each stat as a VS Data line prints it (`vsProfilesIndex`), so every reader takes a changed value as it takes VS Data's. */
const unitValues = (stats: UnitStats): VsStatValues => ({
  ...(stats.movement === undefined ? {} : { movement: `${stats.movement}"` }),
  ...(stats.toughness === undefined ? {} : { toughness: String(stats.toughness) }),
  ...(stats.save === undefined ? {} : { save: `${stats.save}+` }),
  ...(stats.wounds === undefined ? {} : { wounds: String(stats.wounds) }),
  ...(stats.leadership === undefined ? {} : { leadership: `${stats.leadership}+` }),
  ...(stats.objectiveControl === undefined ? {} : { 'objective-control': String(stats.objectiveControl) }),
})

// VS Data prints a weapon's skill under both kinds (`vsWeaponValues`), so a changed one replaces both.
const weaponValues = (stats: WeaponStats, melee: boolean): VsStatValues => ({
  ...(stats.range === undefined || melee ? {} : { range: `${stats.range}"` }),
  ...(stats.attacks === undefined ? {} : { attacks: stats.attacks }),
  ...(stats.skill === undefined ? {} : { 'ballistic-skill': `${stats.skill}+`, 'weapon-skill': `${stats.skill}+` }),
  ...(stats.strength === undefined ? {} : { strength: String(stats.strength) }),
  ...(stats.ap === undefined ? {} : { 'armour-penetration': String(stats.ap) }),
  ...(stats.damage === undefined ? {} : { damage: stats.damage }),
  ...(stats.keywords === undefined ? {} : { keywords: stats.keywords.join(', ') }),
})

function customised(lines: Lines, custom: CustomUnit): Lines | null {
  const units = custom.units ?? {}
  const weapons = custom.weapons ?? {}
  if (!lines.unit.some((line) => Object.hasOwn(units, line.id)) && !lines.weapons.some((line) => Object.hasOwn(weapons, line.id)))
    return null
  return {
    ...lines,
    unit: lines.unit.map((line) => {
      const stats = Object.hasOwn(units, line.id) ? units[line.id]! : undefined
      if (!stats) return line
      // The invulnerable save set is the line's only one, held against every attack; null takes away every save it prints.
      const saves = stats.invulnerable === undefined ? line.saves : stats.invulnerable === null ? [] : [{ roll: stats.invulnerable }]
      return { ...line, values: { ...line.values, ...unitValues(stats) }, saves }
    }),
    weapons: lines.weapons.map((line) =>
      Object.hasOwn(weapons, line.id) ? { ...line, values: { ...line.values, ...weaponValues(weapons[line.id]!, line.melee) } } : line,
    ),
  }
}

/** The lines of `lines`, by VS Data ID, whose invulnerable save `custom` sets or takes away (`Datasheet.customSaves`). */
export const customSaveLines = (custom: CustomUnit | undefined, lines: readonly { id: string }[]) =>
  lines.flatMap(({ id }) => (custom?.units && Object.hasOwn(custom.units, id) && custom.units[id]!.invulnerable !== undefined ? [id] : []))

const customIndexes = new WeakMap<VsProfilesIndex, WeakMap<CustomUnit, VsProfilesIndex>>()

/**
 * `index` with a custom unit's stat changes in place of the values VS Data prints on the lines they name, the one place
 * a card, a battle and the simulator take them from, so wargear and rules still change them on top. Each change names
 * its line by VS Data ID; one naming a line the index no longer holds changes nothing. The index itself where the pick
 * changes no stats.
 */
export function withCustomLines(index: VsProfilesIndex | undefined, custom: CustomUnit | undefined): VsProfilesIndex | undefined {
  if (!index || !custom || !isCustomPick({ custom: { units: custom.units, weapons: custom.weapons } })) return index
  return remember(
    remember(customIndexes, index, () => new WeakMap()),
    custom,
    () => {
      const changed = Object.entries(index.lines).flatMap(([unit, lines]) => {
        const own = customised(lines, custom)
        return own ? [[unit, own] as const] : []
      })
      return changed.length ? { ...index, lines: { ...index.lines, ...Object.fromEntries(changed) } } : index
    },
  )
}
