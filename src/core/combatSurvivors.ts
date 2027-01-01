import type { Datasheet } from './datasheet'
import { datasheetProfileKind, weaponPhase } from './datasheetStructure'
import { carriedCount, type CombatCarrier } from './combatLoadout'
import { legacyModelLineDrafts } from './modelLines'
import { wargearKey } from './wargearNames'
import { combatTarget } from './combatProfiles'
import type { CombatMember } from './combatUnit'
import { combatRuleProjected, type ActiveCombatRule } from './combatRules'
import type { ModelLine } from './battle'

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
    sheet: survivors ? survivorSheet(unit, original, survivors, allocation !== undefined) : unit.sheet,
    carriers: survivors ?? [],
    allocationRequired: unit.allocationRequired || !survivors,
  }
}

/** Only survivors a battle's lines name say which pieces fell; `combatSurvivors`' even split doesn't. */
const survivorSheet = (unit: CombatMember, original: readonly CombatCarrier[], survivors: readonly CombatCarrier[], named: boolean) => {
  const sheet = combatSurvivorSheet(unit.sheet, original, survivors)
  return named ? withoutFallenPieces(sheet, unit.rules ?? [], original, survivors) : sheet
}

/**
 * The catalogue writes a piece such as Shieldvanes into the profile the unit's models share, so once its carrier falls the rest save as
 * printed; a value something else changed too stays as it reads.
 */
function withoutFallenPieces(
  sheet: Datasheet,
  rules: readonly ActiveCombatRule[],
  original: readonly CombatCarrier[],
  survivors: readonly CombatCarrier[],
): Datasheet {
  const holds = (carriers: readonly CombatCarrier[], id: string) =>
    carriers.some((carrier) => carrier.models > 0 && (carrier.abilities?.[id] ?? 0) > 0)
  const fallen = rules.filter((rule) => rule.heldBy && holds(original, rule.heldBy) && !holds(survivors, rule.heldBy))
  if (!fallen.length) return sheet
  const onlyFallen = ({ modifiers = [], modifierRecords }: Datasheet['profiles'][number]['values'][number]) =>
    modifierRecords
      ? modifierRecords.length > 0 &&
        modifierRecords.every((record) => fallen.some((rule) => combatRuleProjected(rule, { modifierRecords: [record] })))
      : modifiers.length > 0 && modifiers.every((source) => fallen.some((rule) => combatRuleProjected(rule, { modifiers: [source] })))
  return {
    ...sheet,
    profiles: sheet.profiles.map((profile) =>
      datasheetProfileKind(profile.type) === 'unit'
        ? {
            ...profile,
            values: profile.values.map((value) =>
              value.baseValue !== undefined && onlyFallen(value) ? { name: value.name, value: value.baseValue } : value,
            ),
          }
        : profile,
    ),
  }
}

/** Casualty totals identify loadouts only when weapons and evaluated defences are uniform. */
export function combatSurvivors(carriers: readonly CombatCarrier[], models: number, sheet?: Datasheet): CombatCarrier[] | null {
  const total = carriers.reduce((sum, carrier) => sum + carrier.models, 0)
  if (models === total) return [...carriers]
  if (models < 1 || models > total || !carriers.length) return null
  // Whether casualties took a unit-wide weapon is the player's call, and without a sheet nothing says which pieces are weapons, so any
  // piece counts as one.
  const armed = (carrier: CombatCarrier) =>
    sheet
      ? sheet.profiles.some((profile) => weaponPhase(profile.type) && carriedCount(carrier, profile) > 0)
      : carrier.weapons.some((weapon) => weapon.count > 0)
  const unitWide = carriers.filter((carrier) => carrier.unitWide)
  if (unitWide.some(armed)) return null
  const fielded = carriers.filter((carrier) => !carrier.unitWide)
  const loadouts = fielded.map((carrier) =>
    carrier.weapons
      .map((weapon) => ({ ...weapon, count: weapon.count / carrier.models }))
      .toSorted((a, b) => (a.wargear?.[0] ?? a.name).localeCompare(b.wargear?.[0] ?? b.name)),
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
 * Undefined unless the battle's lines are the ones these carriers make; a line spanning carriers loses models from any of them, unless
 * their models hold different abilities (`legacyBearersOn`).
 */
export function lineSurvivors(
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
  lines: readonly StandingLine[],
): CombatCarrier[] | undefined {
  // A sealed army can pair older lines with carriers rebuilt from another release.
  const from = recordedStandingOn(carriers, lines) ?? legacyStandingOn(carriers, wargear, lines)
  if (!from) return undefined
  const standing = carriers.map(() => 0)
  lines.forEach((_, at) => {
    let left = lines[at]!.alive
    for (const index of from[at]!) {
      const taken = Math.min(left, carriers[index]!.models - standing[index]!)
      standing[index] = standing[index]! + taken
      left -= taken
    }
  })
  const alive = lines.reduce((total, line) => total + line.alive, 0)
  const survivors = carriers.map((carrier, at) => {
    if (carrier.unitWide) return alive ? carrier : { ...carrier, weapons: carrier.weapons.map((weapon) => ({ ...weapon, count: 0 })) }
    const models = standing[at]!
    return {
      ...carrier,
      models,
      weapons: carrier.weapons.map((weapon) => ({ ...weapon, count: (weapon.count / carrier.models) * models })),
    }
  })
  return validCombatSurvivors(carriers, survivors, alive) ? survivors : undefined
}

type StandingLine = Pick<ModelLine, 'name' | 'models' | 'loadout'> & { alive: number }

function recordedStandingOn(carriers: readonly CombatCarrier[], lines: readonly StandingLine[]) {
  if (lines.some((line) => !line.loadout)) return undefined
  const byLoadout = new Map<string, number[]>()
  for (const [at, carrier] of carriers.entries()) {
    if (carrier.unitWide || carrier.models <= 0) continue
    if (!carrier.loadout) return undefined
    const group = byLoadout.get(carrier.loadout)
    if (group) group.push(at)
    else byLoadout.set(carrier.loadout, [at])
  }
  const groups = lines.map((line) => {
    const group = byLoadout.get(line.loadout!)
    if (!group || group.reduce((sum, at) => sum + carriers[at]!.models, 0) !== line.models) return undefined
    byLoadout.delete(line.loadout!)
    return group
  })
  return byLoadout.size === 0 && groups.every((group) => group !== undefined) ? groups : undefined
}

function legacyStandingOn(
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
  lines: readonly StandingLine[],
) {
  const matches = (drafts: ReturnType<typeof legacyModelLineDrafts>) =>
    drafts.length === lines.length && drafts.every((draft, at) => draft.name === lines[at]!.name && draft.models === lines[at]!.models)
  // Saved lines without loadout IDs may have split a bearer off from one namesake line.
  const drafts = [
    legacyModelLineDrafts(carriers, wargear),
    legacyModelLineDrafts(carriers, wargear, new Set(wargear.map((piece) => wargearKey(piece.name)))),
  ].find(matches)
  return drafts && legacyBearersOn(carriers, drafts, lines)
}

/**
 * A piece's bearers (`bearersApart`) stand on the carriers holding an ability the others on their line lack, as a Tomb Blade taking
 * Shieldvanes is a selection of its own; undefined where nothing says whose bearers fell.
 */
function legacyBearersOn(
  carriers: readonly CombatCarrier[],
  drafts: ReturnType<typeof legacyModelLineDrafts>,
  lines: readonly { models: number; alive: number }[],
): (readonly number[])[] | undefined {
  const from: (readonly number[])[] = drafts.map((draft) => draft.carriers)
  for (const [at, draft] of drafts.entries()) {
    const line = draft.carriers.map((index) => carriers[index]!)
    const weapons = new Set(line.flatMap((carrier) => carrier.weapons.map((weapon) => wargearKey(weapon.name))))
    if (line.length < 2 || draft.wargear.every((piece) => weapons.has(wargearKey(piece.name))) || abilitiesAlike(line)) continue
    const bearers = draft.carriers.filter((index) => holdsMore(carriers[index]!, line))
    const rest = drafts.findIndex((other, k) => k !== at && other.carriers.join() === draft.carriers.join())
    const { models, alive } = lines[at]!
    if (rest >= 0 && bearers.reduce((total, index) => total + carriers[index]!.models, 0) === models) {
      from[at] = bearers
      from[rest] = draft.carriers.filter((index) => !bearers.includes(index))
    } else if (alive < models) return undefined
  }
  return from
}

/** Whichever of them falls, the same abilities are then left. */
function abilitiesAlike(carriers: readonly CombatCarrier[]) {
  const ids = new Set(carriers.flatMap((carrier) => Object.keys(carrier.abilities ?? {})))
  return [...ids].every((id) => carriers.every((carrier) => (carrier.abilities?.[id] ?? 0) >= carrier.models))
}

/** Every model of this carrier holds an ability some model of the others on its line lacks. */
const holdsMore = (carrier: CombatCarrier, line: readonly CombatCarrier[]) =>
  Object.entries(carrier.abilities ?? {}).some(
    ([id, held]) => held >= carrier.models && line.some((other) => (other.abilities?.[id] ?? 0) < other.models),
  )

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
        carrier.loadout === source.loadout &&
        JSON.stringify(carrier.modelProfileIds) === JSON.stringify(source.modelProfileIds) &&
        carrier.weapons.length === source.weapons.length &&
        carrier.weapons.every((weapon, at) => {
          const equipped = source.weapons[at]!
          const { minimum, maximum } = combatSurvivorWeaponBounds(source, at, carrier.models, models)
          return (
            (equipped.wargear ? JSON.stringify(weapon.wargear) === JSON.stringify(equipped.wargear) : weapon.name === equipped.name) &&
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
