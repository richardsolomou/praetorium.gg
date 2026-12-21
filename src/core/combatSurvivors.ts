import type { Datasheet } from './datasheet'
import { weaponPhase } from './datasheetStructure'
import { carriedCount, type CombatCarrier } from './combatLoadout'
import { modelLineDrafts } from './modelLines'
import { wargearKey } from './wargearNames'
import { combatTarget } from './combatProfiles'
import type { CombatMember } from './combatUnit'

export function combatAtHealth<T extends CombatMember>(
  unit: T,
  health: { models: number; startingModels: number; damage: number },
  allocation?: readonly CombatCarrier[],
) {
  const original = unit.carriers ?? []
  const survivors =
    allocation === undefined
      ? combatSurvivors(original, health.models, unit.sheet)
      : validCombatSurvivors(original, allocation, health.models)
        ? [...allocation]
        : null
  return {
    ...unit,
    models: health.models,
    startingModels: health.startingModels,
    damage: health.damage,
    sheet: survivors ? combatSurvivorSheet(unit.sheet, original, survivors) : unit.sheet,
    carriers: survivors ?? [],
    allocationRequired: unit.allocationRequired || !survivors,
  }
}

/** Casualty totals identify loadouts only when weapons and evaluated defences are uniform. */
export function combatSurvivors(carriers: readonly CombatCarrier[], models: number, sheet?: Datasheet): CombatCarrier[] | null {
  const total = carriers.reduce((sum, carrier) => sum + carrier.models, 0)
  if (models === total) return [...carriers]
  if (models < 1 || models > total || !carriers.length) return null
  // Whether casualties took a unit-wide weapon is the player's call; wargear that is no weapon, as a Plasmacyte, stays.
  // Without a sheet nothing says which pieces are weapons, so any piece counts as one.
  const armed = (carrier: CombatCarrier) =>
    sheet
      ? sheet.profiles.some((profile) => weaponPhase(profile.type) && carriedCount(carrier, profile) > 0)
      : carrier.weapons.some((weapon) => weapon.count > 0)
  const unitWide = carriers.filter((carrier) => carrier.unitWide)
  if (unitWide.some(armed)) return null
  const fielded = carriers.filter((carrier) => !carrier.unitWide)
  const loadouts = fielded.map((carrier) =>
    carrier.weapons.map((weapon) => ({ ...weapon, count: weapon.count / carrier.models })).toSorted((a, b) => a.name.localeCompare(b.name)),
  )
  if (
    (fielded.some((carrier) => JSON.stringify(carrier.modelProfileIds) !== JSON.stringify(fielded[0]!.modelProfileIds)) &&
      (!sheet || combatTarget(sheet, total, total, fielded).target?.groups.length !== 1)) ||
    loadouts.some(
      (weapons) => weapons.some((weapon) => !Number.isInteger(weapon.count)) || JSON.stringify(weapons) !== JSON.stringify(loadouts[0]),
    )
  )
    return null
  return [{ ...fielded[0]!, models, weapons: loadouts[0]!.map((weapon) => ({ ...weapon, count: weapon.count * models })) }, ...unitWide]
}

/**
 * What still stands of these carriers by a battle's model lines, where the lines are the ones these carriers make;
 * otherwise nothing. A line spanning carriers loses models from any of them, since they carry the same.
 */
export function lineSurvivors(
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
  lines: readonly { name: string; models: number; alive: number }[],
): CombatCarrier[] | undefined {
  const matches = (drafts: ReturnType<typeof modelLineDrafts>) =>
    drafts.length === lines.length && drafts.every((draft, at) => draft.name === lines[at]!.name && draft.models === lines[at]!.models)
  // The battle saved its lines already split or not for wargear its card says the unit holds, so they say which reading built them.
  const drafts = [
    modelLineDrafts(carriers, wargear),
    modelLineDrafts(carriers, wargear, new Set(wargear.map((piece) => wargearKey(piece.name)))),
  ].find(matches)
  if (!drafts) return undefined
  const standing = carriers.map(() => 0)
  drafts.forEach((draft, at) => {
    let left = lines[at]!.alive
    for (const index of draft.carriers) {
      const taken = Math.min(left, carriers[index]!.models - standing[index]!)
      standing[index] = standing[index]! + taken
      left -= taken
    }
  })
  const bearers = bearersLeft(carriers, drafts, lines)
  if (!bearers) return undefined
  const alive = lines.reduce((total, line) => total + line.alive, 0)
  const survivors = carriers.map((carrier, at) => {
    if (carrier.unitWide) return alive ? carrier : { ...carrier, weapons: carrier.weapons.map((weapon) => ({ ...weapon, count: 0 })) }
    const models = standing[at]!
    const piece = bearers[at]
    return {
      ...carrier,
      models,
      weapons: carrier.weapons.map((weapon) => ({ ...weapon, count: (weapon.count / carrier.models) * models })),
      ...(carrier.abilities && piece
        ? {
            abilities: Object.fromEntries(
              Object.entries(carrier.abilities).map(([id, held]) => [
                id,
                held === piece.bearers && held < carrier.models ? Math.min(held, piece.left) : held,
              ]),
            ),
          }
        : {}),
    }
  })
  return validCombatSurvivors(carriers, survivors, alive) ? survivors : undefined
}

/**
 * How many models carry, and still stand with, the piece no weapon is on each carrier whose bearers of it have a line of
 * their own (`bearersApart`), as a shield one trooper carries; undefined for any other carrier. An ability as many of the
 * carrier's models hold as carry that piece, and fewer than all, is the piece's, so survivors keep it only on the bearers
 * left. Undefined for all where a line of bearers that lost models spans carriers whose models hold different abilities,
 * since nothing says whose bearers fell.
 */
function bearersLeft(
  carriers: readonly CombatCarrier[],
  drafts: ReturnType<typeof modelLineDrafts>,
  lines: readonly { models: number; alive: number }[],
): ({ bearers: number; left: number } | undefined)[] | undefined {
  const pieces: ({ bearers: number; left: number } | undefined)[] = carriers.map(() => undefined)
  for (const [at, draft] of drafts.entries()) {
    const weapons = new Set(draft.carriers.flatMap((index) => carriers[index]!.weapons.map((weapon) => wargearKey(weapon.name))))
    if (draft.wargear.every((piece) => weapons.has(wargearKey(piece.name)))) continue
    const { models, alive } = lines[at]!
    if (draft.carriers.length === 1) pieces[draft.carriers[0]!] = { bearers: models, left: alive }
    else if (alive < models && !abilitiesAlike(draft.carriers.map((index) => carriers[index]!))) return undefined
  }
  return pieces
}

/** Whether every model of these carriers holds the same abilities, so whichever of them falls, the same ones are left. */
function abilitiesAlike(carriers: readonly CombatCarrier[]) {
  const ids = new Set(carriers.flatMap((carrier) => Object.keys(carrier.abilities ?? {})))
  return [...ids].every((id) => carriers.every((carrier) => (carrier.abilities?.[id] ?? 0) >= carrier.models))
}

export function validCombatSurvivors(original: readonly CombatCarrier[], survivors: readonly CombatCarrier[], models: number) {
  return (
    survivors.length === original.length &&
    survivors.reduce((sum, carrier) => sum + carrier.models, 0) === models &&
    survivors.every((carrier, index) => {
      const source = original[index]!
      return (
        Number.isInteger(carrier.models) &&
        carrier.models >= 0 &&
        carrier.models <= source.models &&
        carrier.unitWide === source.unitWide &&
        JSON.stringify(carrier.modelProfileIds) === JSON.stringify(source.modelProfileIds) &&
        carrier.weapons.length === source.weapons.length &&
        carrier.weapons.every((weapon, at) => {
          const equipped = source.weapons[at]!
          const { minimum, maximum } = combatSurvivorWeaponBounds(source, at, carrier.models, models)
          return (
            weapon.name === equipped.name &&
            JSON.stringify(weapon.profileIds) === JSON.stringify(equipped.profileIds) &&
            Number.isInteger(weapon.count) &&
            weapon.count >= minimum &&
            weapon.count <= maximum
          )
        })
      )
    })
  )
}

export function combatSurvivorWeaponBounds(source: CombatCarrier, weaponIndex: number, remaining: number, models: number) {
  const equipped = source.weapons[weaponIndex]!
  if (source.unitWide) return { minimum: 0, maximum: models > 0 ? equipped.count : 0 }
  const perModel = Math.ceil(equipped.count / source.models)
  return {
    minimum: Math.max(0, equipped.count - (source.models - remaining) * perModel),
    maximum: Math.min(equipped.count, remaining * perModel),
  }
}

export function combatSurvivorSheet(sheet: Datasheet, original: readonly CombatCarrier[], survivors: readonly CombatCarrier[]): Datasheet {
  const count = (carriers: readonly CombatCarrier[], profile: Datasheet['profiles'][number]) =>
    carriers.reduce((sum, carrier) => sum + carriedCount(carrier, profile), 0)
  return {
    ...sheet,
    profiles: sheet.profiles.flatMap((profile) => {
      if (!weaponPhase(profile.type)) return [profile]
      if (count(original, profile) !== profile.count) return [profile]
      const remaining = count(survivors, profile)
      return remaining ? [{ ...profile, count: remaining }] : []
    }),
  }
}
